import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { loadLocalDbEnvironment, validateLocalDatabaseUrl } from "../scripts/localDbConfig.js";

loadLocalDbEnvironment();

const enabled = process.env.LEDGERIX_ALLOW_TEST_DB === "true";
let databaseUrl;
let configurationError = null;
try {
  if (!enabled) throw new Error("Set LEDGERIX_ALLOW_TEST_DB=true in database/local/.env.local to opt into disposable integration fixtures.");
  databaseUrl = validateLocalDatabaseUrl(process.env.LEDGERIX_TEST_DATABASE_URL, "ledgerix_test", "ledgerix_local_owner").toString();
} catch (error) {
  configurationError = error instanceof Error ? error.message : "Local integration-test configuration is invalid.";
}

async function submitRequest(client, { authUserId, type, subject }) {
  const ipHash = randomUUID().replaceAll("-", "").padStart(64, "0");
  const { rows } = await client.query(`
    SELECT * FROM public.submit_public_request_with_identity(
      $1::text, $2::text, $3::text, $4::text, $5::text,
      $6::text, $7::text, $8::text, $9::text, $10::text,
      $11::smallint, $12::uuid, $13::uuid, $14::integer
    )
  `, [ipHash, type, type === "complaint" ? "Product or service" : "General enquiry", "History Test", "history-test@example.invalid", null, null, subject, "Request history integration test", null, null, null, authUserId, 5]);
  assert.equal(rows[0]?.rate_limited, false);
  assert.ok(rows[0]?.reference_code);
  return rows[0].reference_code;
}

test("public request history migration preserves ownership, guest flow, and real admin transitions", { timeout: 30_000 }, async () => {
  if (configurationError) {
    throw new Error(`${configurationError}\nRun: npm run db:local:configure && npm run db:local:up && npm run test:public-request-history:db`);
  }

  const { Pool } = pg;
  const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 5000 });
  const client = await pool.connect();
  const ownerAuthId = randomUUID();
  const anotherAuthId = randomUUID();
  try {
    await client.query("BEGIN");
    const { rows: identity } = await client.query(`
      SELECT current_database() AS database_name, current_user AS role_name,
        (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AS is_superuser
    `);
    assert.equal(identity[0].database_name, "ledgerix_test");
    assert.equal(identity[0].role_name, "ledgerix_local_owner");
    assert.equal(identity[0].is_superuser, true);

    await client.query("INSERT INTO auth.users(id,email) VALUES ($1,$2),($3,$4)", [
      ownerAuthId, `${ownerAuthId}@example.invalid`, anotherAuthId, `${anotherAuthId}@example.invalid`,
    ]);
    await client.query("INSERT INTO platform.platform_admins(auth_user_id,name) VALUES ($1,'History Test Leadgerix Admin')", [ownerAuthId]);
    const { rows: functionGrants } = await client.query(`
      SELECT has_function_privilege('service_role', 'public.submit_public_request_with_identity(text,text,text,text,text,text,text,text,text,text,smallint,uuid,uuid,integer)', 'EXECUTE') AS can_submit,
        has_function_privilege('service_role', 'public.update_public_request_status(uuid,text,uuid)', 'EXECUTE') AS can_update_status
    `);
    assert.equal(functionGrants[0].can_submit, true);
    assert.equal(functionGrants[0].can_update_status, true);

    const enquiryReference = await submitRequest(client, { authUserId: ownerAuthId, type: "contact", subject: "Owner enquiry" });
    const complaintReference = await submitRequest(client, { authUserId: anotherAuthId, type: "complaint", subject: "Other user's complaint" });
    const guestReference = await submitRequest(client, { authUserId: null, type: "contact", subject: "Guest enquiry" });

    const { rows: linkedRequest } = await client.query("SELECT submitter_auth_user_id FROM public.public_requests WHERE reference_code=$1", [enquiryReference]);
    assert.equal(linkedRequest[0]?.submitter_auth_user_id, ownerAuthId, "verified Auth identity is attached to a signed-in submission");
    const { rows: ownerHistory } = await client.query(`
      SELECT id, request_type FROM public.public_requests
      WHERE submitter_auth_user_id=$1 AND request_type IN ('contact','support')
      ORDER BY created_at DESC
    `, [ownerAuthId]);
    assert.equal(ownerHistory.length, 1);
    const { rows: foreignDetail } = await client.query(`
      SELECT id FROM public.public_requests WHERE reference_code=$1 AND submitter_auth_user_id=$2
    `, [complaintReference, ownerAuthId]);
    assert.equal(foreignDetail.length, 0, "changing the request reference cannot reveal another user's record");
    const { rows: guestRecord } = await client.query("SELECT submitter_auth_user_id FROM public.public_requests WHERE reference_code=$1", [guestReference]);
    assert.equal(guestRecord[0].submitter_auth_user_id, null, "guest requests remain stored without a public lookup identity");

    await client.query("SELECT public.update_public_request_status((SELECT id FROM public.public_requests WHERE reference_code=$1),'IN_PROGRESS',$2)", [enquiryReference, ownerAuthId]);
    await client.query("SELECT public.update_public_request_status((SELECT id FROM public.public_requests WHERE reference_code=$1),'IN_PROGRESS',$2)", [enquiryReference, ownerAuthId]);
    await client.query("SELECT public.update_public_request_status((SELECT id FROM public.public_requests WHERE reference_code=$1),'RESOLVED',$2)", [enquiryReference, ownerAuthId]);
    const { rows: status } = await client.query("SELECT status FROM public.public_requests WHERE reference_code=$1", [enquiryReference]);
    assert.equal(status[0].status, "RESOLVED");
    const { rows: events } = await client.query(`
      SELECT previous_status,new_status,changed_by_auth_user_id FROM public.public_request_status_history
      WHERE public_request_id=(SELECT id FROM public.public_requests WHERE reference_code=$1)
      ORDER BY changed_at,id
    `, [enquiryReference]);
    assert.deepEqual(events.map(({ previous_status, new_status }) => [previous_status, new_status]), [
      ["OPEN", "IN_PROGRESS"], ["IN_PROGRESS", "RESOLVED"],
    ]);
    assert.ok(events.every((event) => event.changed_by_auth_user_id === ownerAuthId));

    await client.query("SAVEPOINT reject_non_admin");
    await assert.rejects(
      client.query("SELECT public.update_public_request_status((SELECT id FROM public.public_requests WHERE reference_code=$1),'CLOSED',$2)", [complaintReference, anotherAuthId]),
      /Leadgerix Admin access is required/,
    );
    await client.query("ROLLBACK TO SAVEPOINT reject_non_admin");

    await client.query("SAVEPOINT deny_direct_user_history");
    await client.query("SET LOCAL ROLE authenticated");
    await assert.rejects(client.query("SELECT * FROM public.public_request_status_history"), /permission denied/);
    await client.query("ROLLBACK TO SAVEPOINT deny_direct_user_history");

    assert.ok(complaintReference);
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
    await pool.end();
  }
});
