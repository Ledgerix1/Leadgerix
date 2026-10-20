import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { loadLocalDbEnvironment, validateLocalDatabaseUrl } from "../scripts/localDbConfig.js";
import {
  isActiveTenantIdentity,
  tenantRolePermissions,
  tenantSchemaName,
} from "../../supabase/functions/_shared/tenantIdentity.js";

loadLocalDbEnvironment();

const enabled = process.env.LEDGERIX_ALLOW_TEST_DB === "true";
let adminUrl;
let runtimeUrl;
let configurationError = null;
try {
  if (!enabled) throw new Error("Set LEDGERIX_ALLOW_TEST_DB=true in database/local/.env.local to opt into disposable integration fixtures.");
  adminUrl = validateLocalDatabaseUrl(process.env.LEDGERIX_TEST_DATABASE_URL, "ledgerix_test", "ledgerix_local_owner").toString();
  runtimeUrl = validateLocalDatabaseUrl(process.env.LEDGERIX_TEST_RUNTIME_DATABASE_URL, "ledgerix_test", "ledgerix_runtime").toString();
} catch (error) {
  configurationError = error instanceof Error ? error.message : "Local integration-test configuration is invalid.";
}

function quoteTenantSchema(value) {
  if (!/^tenant_[a-z0-9_]{1,48}$/.test(value)) throw new Error("Refusing to remove an unexpected tenant schema.");
  return `"${value}"`;
}

test("isolated PostgreSQL tenant provisioning and isolation", { timeout: 120_000 }, async (t) => {
  if (configurationError) {
    throw new Error(`${configurationError}\nRun: npm run db:local:configure && npm run db:local:up && npm run db:test:setup && npm run test:tenant-isolation`);
  }

  const { Pool } = pg;
  const adminPool = new Pool({ connectionString: adminUrl, max: 1, connectionTimeoutMillis: 5000 });
  const runtimePool = new Pool({ connectionString: runtimeUrl, max: 1, connectionTimeoutMillis: 5000 });
  const suffix = randomUUID().replaceAll("-", "");
  const organisationA = randomUUID();
  const organisationB = randomUUID();
  const authA = randomUUID();
  const authB = randomUUID();
  const schemaA = tenantSchemaName(`t-${suffix}-a`);
  const schemaB = tenantSchemaName(`t-${suffix}-b`);
  const schemas = [schemaA, schemaB];

  async function withTenant(schemaName, organisationId, action) {
    if (!schemas.includes(schemaName)) throw new Error("Test attempted to select a schema it did not create.");
    const client = await runtimePool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT set_config('app.organisation_id', $1, true), set_config('search_path', $2, true)",
        [organisationId, `pg_catalog, ${schemaName}, public`],
      );
      const result = await action(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async function resolveTenantIdentity(authUserId) {
    const client = await runtimePool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.auth_user_id', $1, true)", [authUserId]);
      const { rows: memberships } = await client.query(
        "SELECT organisation_id, user_id, login_id, is_primary_manager FROM platform.organisation_memberships WHERE auth_user_id=$1 LIMIT 1",
        [authUserId],
      );
      if (!memberships.length) {
        await client.query("COMMIT");
        return null;
      }
      const membership = memberships[0];
      await client.query("SELECT set_config('app.organisation_id', $1, true)", [membership.organisation_id]);
      const { rows: organisations } = await client.query(
        "SELECT id, slug, schema_name, status, provisioning_status FROM platform.organisations WHERE id=$1 LIMIT 1",
        [membership.organisation_id],
      );
      if (!organisations.length || !/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(organisations[0].schema_name)) {
        await client.query("COMMIT");
        return null;
      }
      const organisation = organisations[0];
      await client.query("SELECT set_config('search_path', $1, true)", [`pg_catalog, ${organisation.schema_name}, public`]);
      const { rows: users } = await client.query(
        "SELECT id, auth_user_id, login_id, role, status FROM users WHERE id=$1 AND auth_user_id=$2 LIMIT 1",
        [membership.user_id, authUserId],
      );
      await client.query("COMMIT");
      return users.length ? { organisation, membership, actor: users[0] } : null;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  t.after(async () => {
    const cleanupErrors = [];
    const cleanupClient = await adminPool.connect();
    try {
      await cleanupClient.query("BEGIN");
      await cleanupClient.query("SELECT set_config('app.platform_admin', 'true', true)");
      await cleanupClient.query("UPDATE platform.organisation_memberships SET is_primary_manager=false WHERE organisation_id=ANY($1::uuid[])", [[organisationA, organisationB]]);
      await cleanupClient.query("COMMIT");
    } catch {
      await cleanupClient.query("ROLLBACK").catch(() => undefined);
      cleanupErrors.push("primary manager test fixtures");
    } finally {
      cleanupClient.release();
    }
    for (const schema of schemas) {
      try {
        await adminPool.query(`DROP SCHEMA IF EXISTS ${quoteTenantSchema(schema)} CASCADE`);
      } catch {
        cleanupErrors.push(`schema ${schema}`);
      }
    }
    for (const [label, query, parameters] of [
      ["tenant migration records", "DELETE FROM platform.tenant_migrations WHERE schema_name = ANY($1::text[])", [schemas]],
      ["tenant memberships", "DELETE FROM platform.organisation_memberships WHERE organisation_id = ANY($1::uuid[])", [[organisationA, organisationB]]],
      ["tenant registry rows", "DELETE FROM platform.organisations WHERE id = ANY($1::uuid[])", [[organisationA, organisationB]]],
      ["Auth compatibility fixtures", "DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [[authA, authB]]],
    ]) {
      try {
        await adminPool.query(query, parameters);
      } catch {
        cleanupErrors.push(label);
      }
    }
    try {
      const { rows: remainingSchemas } = await adminPool.query(
        "SELECT nspname FROM pg_namespace WHERE nspname=ANY($1::text[]) ORDER BY nspname",
        [schemas],
      );
      if (remainingSchemas.length) cleanupErrors.push(`remaining schemas: ${remainingSchemas.map((row) => row.nspname).join(", ")}`);
      const { rows: remainingOrganisations } = await adminPool.query(
        "SELECT id FROM platform.organisations WHERE id=ANY($1::uuid[]) ORDER BY id",
        [[organisationA, organisationB]],
      );
      if (remainingOrganisations.length) cleanupErrors.push(`remaining organisation rows: ${remainingOrganisations.map((row) => row.id).join(", ")}`);
      const { rows: remainingAuthUsers } = await adminPool.query(
        "SELECT id FROM auth.users WHERE id=ANY($1::uuid[]) ORDER BY id",
        [[authA, authB]],
      );
      if (remainingAuthUsers.length) cleanupErrors.push(`remaining Auth compatibility fixtures: ${remainingAuthUsers.map((row) => row.id).join(", ")}`);
    } catch {
      cleanupErrors.push("unable to verify test fixture cleanup");
    }
    await Promise.all([adminPool.end(), runtimePool.end()]);
    if (cleanupErrors.length) throw new Error(`Tenant test cleanup incomplete; inspect ${cleanupErrors.join("; ")}.`);
  });

  const { rows: databaseRows } = await adminPool.query(`
    SELECT current_database() AS name, current_user AS role,
      (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser
  `);
  assert.equal(databaseRows[0].name, "ledgerix_test", "tests must only use the exact disposable test database");
  assert.equal(databaseRows[0].role, "ledgerix_local_owner");
  assert.equal(databaseRows[0].is_superuser, true, "the migration role is privileged only inside this local disposable database instance");

  const { rows: runtimeRows } = await runtimePool.query(`
    SELECT current_database() AS name, current_user AS role,
      (SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls FROM pg_roles WHERE rolname=current_user) AS elevated
  `);
  assert.equal(runtimeRows[0].name, "ledgerix_test");
  assert.equal(runtimeRows[0].role, "ledgerix_runtime");
  assert.equal(runtimeRows[0].elevated, false, "runtime role must not have superuser, database, role, or RLS bypass privileges");

  await t.test("local migrations produce the expected initial tenant and platform catalog", async () => {
    const { rows } = await adminPool.query(`
      SELECT to_regclass('ledgerix.users') IS NOT NULL AS users,
        to_regclass('ledgerix.parts') IS NOT NULL AS parts,
        to_regclass('ledgerix.locations') IS NOT NULL AS locations,
        to_regclass('ledgerix.counting_records') IS NOT NULL AS records,
        to_regclass('ledgerix.activity_logs') IS NOT NULL AS activity,
        to_regclass('public.users') IS NULL AS old_public_users,
        to_regclass('public.public_requests') IS NOT NULL AS public_requests,
        to_regclass('platform.organisations') IS NOT NULL AS organisations,
        (SELECT schema_name FROM platform.organisations WHERE slug='ledgerix') AS initial_schema,
        (SELECT schema_version FROM platform.organisations WHERE slug='ledgerix') AS schema_version,
        (SELECT count(*) FROM public.ledgerix_local_schema_migrations) AS migration_count
    `);
    assert.deepEqual(
      [rows[0].users, rows[0].parts, rows[0].locations, rows[0].records, rows[0].activity, rows[0].old_public_users, rows[0].public_requests, rows[0].organisations],
      [true, true, true, true, true, true, true, true],
    );
    assert.equal(rows[0].initial_schema, "ledgerix");
    assert.equal(Number(rows[0].schema_version), 1);
    assert.equal(Number(rows[0].migration_count), 11);

    const { rows: administrationSchema } = await adminPool.query(`
      SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='platform' AND table_name='organisations' AND column_name='gst_number') AS has_gst,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='platform' AND table_name='organisations' AND column_name='contract_status') AS has_contract,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='platform' AND table_name='organisation_memberships' AND column_name='is_primary_manager') AS has_primary_manager,
        EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='platform' AND indexname='organisation_memberships_one_primary_manager_idx') AS has_unique_primary,
        to_regprocedure('platform.guard_primary_manager_membership()') IS NOT NULL AS guard_function,
        to_regprocedure('platform.guard_organisation_profile_update()') IS NOT NULL AS profile_guard,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='platform' AND table_name='organisations' AND column_name='subscription_plan_id') AS has_subscription_plan,
        to_regclass('platform.notifications') IS NOT NULL AS has_notifications,
        COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('platform.notifications')), false) AS notifications_rls,
        EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='platform' AND tablename='notifications' AND policyname='runtime_read_own_notifications') AS notifications_read_policy,
        EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='platform' AND tablename='notifications' AND policyname='runtime_insert_creator_profile_notification') AS notifications_insert_policy,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='platform' AND table_name='organisations' AND column_name='welcome_email_status') AS welcome_email_status,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='platform' AND table_name='organisations' AND column_name='deactivated_at') AS deactivated_at,
        EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='enforce_primary_manager_username_on_organisation' AND NOT tgisinternal) AS organisation_username_guard,
        EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='enforce_primary_manager_username_on_membership' AND NOT tgisinternal) AS membership_username_guard,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='ledgerix' AND table_name='users' AND column_name='profile_picture_object_path') AS tenant_profile_picture_field,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='platform' AND table_name='platform_admins' AND column_name='phone_number') AS platform_profile_fields,
        to_regclass('platform.username_availability_limits') IS NOT NULL AS username_check_limits,
        COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('platform.username_availability_limits')), false) AS username_limits_rls
    `);
    assert.deepEqual(Object.values(administrationSchema[0]), [true, true, true, true, true, true, true, true, true, true, true, true, true, false, false, true, true, true, true]);

    const { rows: tables } = await adminPool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema='ledgerix' AND table_type='BASE TABLE'
      ORDER BY table_name
    `);
    assert.deepEqual(tables.map((row) => row.table_name), ["activity_logs", "counting_records", "locations", "parts", "users"]);

    const { rows: types } = await adminPool.query(`
      SELECT t.typname, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels
      FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
      JOIN pg_enum e ON e.enumtypid=t.oid
      WHERE n.nspname='ledgerix' AND t.typname IN ('user_role','record_status')
      GROUP BY t.typname ORDER BY t.typname
    `);
    assert.deepEqual(types.map((row) => [row.typname, row.labels]), [
      ["record_status", ["ACTIVE", "INACTIVE"]],
      ["user_role", ["ADMIN", "MANAGER", "USER", "VIEWER"]],
    ]);

    const { rows: securedTables } = await adminPool.query(`
      SELECT c.relname, c.relrowsecurity
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='ledgerix' AND c.relkind='r' ORDER BY c.relname
    `);
    assert.equal(securedTables.length, 5);
    assert.ok(securedTables.every((row) => row.relrowsecurity), "all tenant tables must have row-level security enabled");

    const { rows: constraints } = await adminPool.query(`
      SELECT count(*)::integer AS foreign_keys FROM pg_constraint c
      JOIN pg_namespace n ON n.oid=c.connamespace
      WHERE n.nspname='ledgerix' AND c.contype='f'
    `);
    assert.ok(constraints[0].foreign_keys >= 6, "tenant foreign keys should survive the schema move");

    const { rows: expectedIndexes } = await adminPool.query(`
      SELECT count(*)::integer AS index_count FROM pg_indexes
      WHERE schemaname='ledgerix' AND indexname IN (
        'parts_description_search_idx','locations_name_search_idx','counting_records_part_idx',
        'counting_records_location_idx','counting_records_counted_by_idx','counting_records_created_at_idx',
        'activity_logs_created_at_idx','activity_logs_user_idx'
      )
    `);
    assert.equal(expectedIndexes[0].index_count, 8);
  });

  const usernameA = `manager-a-${suffix}`;
  const usernameB = `manager-b-${suffix}`;
  const uniqueSlug = usernameA;
  const duplicateSchema = tenantSchemaName(`duplicate-${suffix}`);
  await adminPool.query(`
    INSERT INTO platform.organisations (id,name,slug,schema_name,status,provisioning_status)
    VALUES ($1,$2,$3,$4,'PENDING','PROVISIONING'), ($5,$6,$7,$8,'PENDING','PROVISIONING')
  `, [organisationA, "Tenant isolation test A", usernameA, schemaA, organisationB, "Tenant isolation test B", usernameB, schemaB]);

  await t.test("provisioning creates two tenant schemas, rejects invalid input, and retries safely", async () => {
    await adminPool.query("SELECT platform.provision_tenant_schema($1,$2)", [schemaA, organisationA]);
    await adminPool.query("SELECT platform.provision_tenant_schema($1,$2)", [schemaB, organisationB]);
    await adminPool.query("SELECT platform.provision_tenant_schema($1,$2)", [schemaA, organisationA]);
    for (const schemaName of schemas) {
      const client = await adminPool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT set_config('app.platform_admin','true',true)");
        await client.query("SELECT platform.add_tenant_profile_columns($1)", [schemaName]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    }
    await adminPool.query("UPDATE platform.organisations SET status='ACTIVE', provisioning_status='ACTIVE', schema_version=1 WHERE id=ANY($1::uuid[])", [[organisationA, organisationB]]);

    const { rows: schemasPresent } = await adminPool.query(
      "SELECT nspname FROM pg_namespace WHERE nspname=ANY($1::text[]) ORDER BY nspname",
      [schemas],
    );
    assert.deepEqual(schemasPresent.map((row) => row.nspname), [...schemas].sort());
    for (const schema of schemas) {
      const { rows: profileColumns } = await adminPool.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name='users' AND column_name=ANY($2::text[]) ORDER BY column_name",
        [schema, ["phone_number", "address", "designation", "profile_picture_object_path"]],
      );
      assert.deepEqual(profileColumns.map((row) => row.column_name), ["address", "designation", "phone_number", "profile_picture_object_path"]);
    }
    const { rows: versions } = await adminPool.query(
      "SELECT schema_name, version FROM platform.tenant_migrations WHERE schema_name=ANY($1::text[]) ORDER BY schema_name,version",
      [schemas],
    );
    assert.deepEqual(versions.map((row) => [row.schema_name, Number(row.version)]), [[schemaA, 1], [schemaB, 1]]);

    await assert.rejects(
      adminPool.query("SELECT platform.provision_tenant_schema($1,$2)", ["tenant_safe;drop_schema", organisationA]),
      /Invalid tenant schema name/,
    );
    await assert.rejects(
      adminPool.query("SELECT platform.provision_tenant_schema($1,$2)", [schemaA, organisationB]),
      /Tenant registry entry does not match schema/,
    );
    await assert.rejects(
      adminPool.query(`
        INSERT INTO platform.organisations (id,name,slug,schema_name,status,provisioning_status)
        VALUES ($1,'Duplicate slug', $2, $3, 'PENDING','PROVISIONING')
      `, [randomUUID(), uniqueSlug, duplicateSchema]),
      (error) => error.code === "23505",
    );
  });

  const partIds = {};
  const locationIds = {};
  const recordIds = {};
  const userIds = {};
  const activityIds = {};
  await adminPool.query("INSERT INTO auth.users (id,email) VALUES ($1,$2),($3,$4)", [authA, `${usernameA}@ledgerix.invalid`, authB, `${usernameB}@ledgerix.invalid`]);

  for (const [key, schema, organisationId, authUserId] of [
    ["a", schemaA, organisationA, authA],
    ["b", schemaB, organisationB, authB],
  ]) {
    const fixture = await withTenant(schema, organisationId, async (client) => {
      const { rows: users } = await client.query(`
        INSERT INTO users (auth_user_id,name,login_id,role,status)
        VALUES ($1,$2,$3,'MANAGER','ACTIVE') RETURNING id
      `, [authUserId, `Manager ${key.toUpperCase()}`, key === "a" ? usernameA : usernameB]);
      const userId = users[0].id;
      const { rows: parts } = await client.query(`
        INSERT INTO parts (part_number,description,unit_price,created_by)
        VALUES ($1,$2,12.50,$3) RETURNING id
      `, [`${key.toUpperCase()}-${suffix}`, `Part ${key.toUpperCase()}`, userId]);
      const { rows: locations } = await client.query(
        "INSERT INTO locations (code,name) VALUES ($1,$2) RETURNING id",
        [`${key.toUpperCase()}-${suffix}`, `Location ${key.toUpperCase()}`],
      );
      const { rows: records } = await client.query(`
        INSERT INTO counting_records (
          part_id,location_id,quantity,unit_price,part_number,part_description,counted_by,counted_by_name
        ) VALUES ($1,$2,3,12.50,$3,$4,$5,$6) RETURNING id
      `, [parts[0].id, locations[0].id, `${key.toUpperCase()}-${suffix}`, `Part ${key.toUpperCase()}`, userId, `Manager ${key.toUpperCase()}`]);
      const { rows: logs } = await client.query(`
        INSERT INTO activity_logs (user_id,action,entity_type,entity_id,description)
        VALUES ($1,'CREATE','COUNTING_RECORD',$2,$3) RETURNING id
      `, [userId, records[0].id, `Created tenant ${key.toUpperCase()} fixture`]);
      return { userId, partId: parts[0].id, locationId: locations[0].id, recordId: records[0].id, activityId: logs[0].id };
    });
    userIds[key] = fixture.userId;
    partIds[key] = fixture.partId;
    locationIds[key] = fixture.locationId;
    recordIds[key] = fixture.recordId;
    activityIds[key] = fixture.activityId;
  }

  await adminPool.query(`
    INSERT INTO platform.organisation_memberships (auth_user_id,organisation_id,user_id,login_id)
    VALUES ($1,$2,$3,$4),($5,$6,$7,$8)
  `, [authA, organisationA, userIds.a, usernameA, authB, organisationB, userIds.b, usernameB]);
  const primaryClient = await adminPool.connect();
  try {
    await primaryClient.query("BEGIN");
    await primaryClient.query("SELECT set_config('app.platform_admin', 'true', true)");
    await primaryClient.query("UPDATE platform.organisation_memberships SET is_primary_manager=true WHERE auth_user_id=$1", [authA]);
    await primaryClient.query("COMMIT");
  } catch (error) {
    await primaryClient.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { primaryClient.release(); }

  await t.test("the organisation code changes independently from its manager login and tenant schema", async () => {
    const changedCode = `renamed-${suffix}-a`;
    await adminPool.query("UPDATE platform.organisations SET slug=$1 WHERE id=$2", [changedCode, organisationA]);
    const { rows } = await adminPool.query("SELECT slug, schema_name FROM platform.organisations WHERE id=$1", [organisationA]);
    assert.equal(rows[0].slug, changedCode);
    assert.equal(rows[0].schema_name, schemaA, "changing the public code must not rename the tenant schema");
    const managerLogin = await withTenant(schemaA, organisationA, async (client) => client.query(
      "SELECT login_id FROM users WHERE id=$1", [userIds.a],
    ));
    assert.equal(managerLogin.rows[0].login_id, usernameA, "changing the organisation code must not rename the account login ID");
    await adminPool.query("UPDATE platform.organisations SET slug=$1 WHERE id=$2", [usernameA, organisationA]);
    const competingCode = `shared-${suffix}`;
    const claims = await Promise.allSettled([
      adminPool.query("UPDATE platform.organisations SET slug=$1 WHERE id=$2", [competingCode, organisationA]),
      adminPool.query("UPDATE platform.organisations SET slug=$1 WHERE id=$2", [competingCode, organisationB]),
    ]);
    assert.equal(claims.filter((result) => result.status === "fulfilled").length, 1, "only one concurrent organisation code claim may succeed");
    const failedClaim = claims.find((result) => result.status === "rejected");
    assert.equal(failedClaim.reason.code, "23505", "the registry unique constraint must reject the competing code claim");
    await adminPool.query("UPDATE platform.organisations SET slug=$1 WHERE id=$2", [usernameA, organisationA]);
    await adminPool.query("UPDATE platform.organisations SET slug=$1 WHERE id=$2", [usernameB, organisationB]);
  });

  await t.test("the application identity mapping selects only the authenticated member's tenant", async () => {
    const identityA = await resolveTenantIdentity(authA);
    const identityB = await resolveTenantIdentity(authB);
    assert.equal(identityA?.organisation.id, organisationA);
    assert.equal(identityA?.organisation.schema_name, schemaA);
    assert.equal(identityA?.actor.auth_user_id, authA);
    assert.equal(identityA?.actor.role, "MANAGER");
    assert.equal(identityA?.membership.is_primary_manager, true);
    assert.equal(identityB?.organisation.id, organisationB);
    assert.equal(identityB?.organisation.schema_name, schemaB);
    assert.equal(identityB?.actor.auth_user_id, authB);

    const guessedUser = await withTenant(schemaA, organisationA, async (client) => {
      const { rows } = await client.query("SELECT id FROM users WHERE id=$1 AND auth_user_id=$2", [userIds.b, authA]);
      return rows;
    });
    assert.deepEqual(guessedUser, [], "guessing another tenant user's UUID must not return that user under this tenant context");
  });

  await t.test("shared Edge Function guards enforce roles, user deactivation, suspension, and organisation deactivation", async () => {
    assert.deepEqual(tenantRolePermissions("ADMIN"), {
      manageCatalog: true,
      manageAccounts: true,
      createOrEditCounts: true,
    });
    assert.deepEqual(tenantRolePermissions("MANAGER"), {
      manageCatalog: false,
      manageAccounts: false,
      createOrEditCounts: true,
    });
    assert.equal(tenantRolePermissions("USER").createOrEditCounts, true);
    assert.equal(tenantRolePermissions("VIEWER").createOrEditCounts, false);

    const active = await resolveTenantIdentity(authA);
    assert.equal(isActiveTenantIdentity(active), true);

    await adminPool.query(`UPDATE ${quoteTenantSchema(schemaA)}.users SET status='INACTIVE' WHERE id=$1`, [userIds.a]);
    const deactivated = await resolveTenantIdentity(authA);
    assert.equal(isActiveTenantIdentity(deactivated), false, "the shared Edge Function guard must reject a deactivated tenant account");
    await adminPool.query(`UPDATE ${quoteTenantSchema(schemaA)}.users SET status='ACTIVE' WHERE id=$1`, [userIds.a]);

    await adminPool.query("UPDATE platform.organisations SET status='SUSPENDED' WHERE id=$1", [organisationA]);
    const suspended = await resolveTenantIdentity(authA);
    assert.equal(isActiveTenantIdentity(suspended), false, "the shared Edge Function guard must reject a suspended organisation");
    await adminPool.query("UPDATE platform.organisations SET status='ACTIVE' WHERE id=$1", [organisationA]);

    await adminPool.query("UPDATE platform.organisations SET status='INACTIVE', deactivated_at=now() WHERE id=$1", [organisationA]);
    const inactive = await resolveTenantIdentity(authA);
    assert.equal(isActiveTenantIdentity(inactive), false, "the shared Edge Function guard must reject a deactivated organisation");
    const preservedData = await withTenant(schemaA, organisationA, async (client) => client.query(
      "SELECT id FROM parts WHERE id=$1", [partIds.a],
    ));
    assert.equal(preservedData.rows.length, 1, "deactivation must preserve tenant data for authorised administrator review");
    const inactiveMetadata = await adminPool.query("SELECT deactivated_at, deleted_at FROM platform.organisations WHERE id=$1", [organisationA]);
    assert.ok(inactiveMetadata.rows[0].deactivated_at, "deactivation should record its own lifecycle timestamp");
    assert.equal(inactiveMetadata.rows[0].deleted_at, null, "deactivation must not be recorded as permanent deletion");
    await adminPool.query("UPDATE platform.organisations SET status='ACTIVE', deactivated_at=null WHERE id=$1", [organisationA]);

    await adminPool.query("UPDATE platform.organisations SET provisioning_status='FAILED' WHERE id=$1", [organisationA]);
    const failedProvision = await resolveTenantIdentity(authA);
    assert.equal(isActiveTenantIdentity(failedProvision), false, "the shared Edge Function guard must reject an incomplete tenant");
    await adminPool.query("UPDATE platform.organisations SET provisioning_status='ACTIVE' WHERE id=$1", [organisationA]);
  });

  await t.test("primary manager designation cannot be removed from tenant context", async () => {
    await assert.rejects(
      withTenant(schemaA, organisationA, async (client) => client.query(
        "UPDATE platform.organisation_memberships SET is_primary_manager=false WHERE auth_user_id=$1",
        [authA],
      )),
      /Primary manager designation requires platform administration/,
    );
    const { rows } = await adminPool.query("SELECT is_primary_manager FROM platform.organisation_memberships WHERE auth_user_id=$1", [authA]);
    assert.equal(rows[0]?.is_primary_manager, true);

    const tenantMemberships = await withTenant(schemaA, organisationA, async (client) => client.query(
      "SELECT auth_user_id FROM platform.organisation_memberships WHERE organisation_id=$1",
      [organisationB],
    ));
    assert.deepEqual(tenantMemberships.rows, [], "a tenant manager cannot read another organisation's membership rows");

    await withTenant(schemaA, organisationA, async (client) => {
      await client.query("UPDATE platform.organisations SET description='Editable tenant profile' WHERE id=$1", [organisationA]);
    });
    await assert.rejects(
      withTenant(schemaA, organisationA, async (client) => client.query(
        "UPDATE platform.organisations SET status='SUSPENDED' WHERE id=$1",
        [organisationA],
      )),
      /Only permitted organisation profile fields can be changed/,
    );
  });

  await t.test("parts, locations, counts, and activity logs stay isolated across tenant contexts", async () => {
    const rowsA = await withTenant(schemaA, organisationA, async (client) => {
      const parts = await client.query("SELECT id FROM parts WHERE id=ANY($1::uuid[])", [[partIds.a, partIds.b]]);
      const locations = await client.query("SELECT id FROM locations WHERE id=ANY($1::uuid[])", [[locationIds.a, locationIds.b]]);
      const records = await client.query("SELECT id FROM counting_records WHERE id=ANY($1::uuid[])", [[recordIds.a, recordIds.b]]);
      const logs = await client.query("SELECT id FROM activity_logs WHERE id=ANY($1::uuid[])", [[activityIds.a, activityIds.b]]);
      return [parts.rows, locations.rows, records.rows, logs.rows];
    });
    const rowsB = await withTenant(schemaB, organisationB, async (client) => {
      const parts = await client.query("SELECT id FROM parts WHERE id=ANY($1::uuid[])", [[partIds.a, partIds.b]]);
      const locations = await client.query("SELECT id FROM locations WHERE id=ANY($1::uuid[])", [[locationIds.a, locationIds.b]]);
      const records = await client.query("SELECT id FROM counting_records WHERE id=ANY($1::uuid[])", [[recordIds.a, recordIds.b]]);
      const logs = await client.query("SELECT id FROM activity_logs WHERE id=ANY($1::uuid[])", [[activityIds.a, activityIds.b]]);
      return [parts.rows, locations.rows, records.rows, logs.rows];
    });
    assert.deepEqual(rowsA.map((rows) => rows.map((row) => row.id)), [[partIds.a], [locationIds.a], [recordIds.a], [activityIds.a]]);
    assert.deepEqual(rowsB.map((rows) => rows.map((row) => row.id)), [[partIds.b], [locationIds.b], [recordIds.b], [activityIds.b]]);

    const mismatchedTenantReads = await withTenant(schemaB, organisationA, async (client) => {
      const parts = await client.query("SELECT id FROM parts WHERE id=$1", [partIds.b]);
      const locations = await client.query("SELECT id FROM locations WHERE id=$1", [locationIds.b]);
      const records = await client.query("SELECT id FROM counting_records WHERE id=$1", [recordIds.b]);
      const logs = await client.query("SELECT id FROM activity_logs WHERE id=$1", [activityIds.b]);
      return [parts.rows, locations.rows, records.rows, logs.rows];
    });
    assert.deepEqual(mismatchedTenantReads, [[], [], [], []], "a tenant identity cannot read records from a schema assigned to a different organisation");
  });

  await t.test("cross-tenant writes, platform writes, and arbitrary schema access are denied", async () => {
    await assert.rejects(
      withTenant(schemaB, organisationA, (client) => client.query(
        "INSERT INTO parts (part_number,description,unit_price) VALUES ($1,'forbidden',1)",
        [`X-${suffix}`],
      )),
      (error) => error.code === "42501",
    );

    const platformClient = await runtimePool.connect();
    try {
      await platformClient.query("BEGIN");
      await platformClient.query("SELECT set_config('app.auth_user_id',$1,true)", [randomUUID()]);
      const { rows: admins } = await platformClient.query("SELECT count(*)::integer AS count FROM platform.platform_admins");
      const { rows: organisations } = await platformClient.query("SELECT count(*)::integer AS count FROM platform.organisations");
      assert.equal(admins[0].count, 0);
      assert.equal(organisations[0].count, 0);
      await platformClient.query("COMMIT");
    } catch (error) {
      await platformClient.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      platformClient.release();
    }

    await assert.rejects(
      runtimePool.query("INSERT INTO platform.platform_admins (auth_user_id,name) VALUES ($1,'forbidden')", [randomUUID()]),
      (error) => error.code === "42501",
    );
    await assert.rejects(runtimePool.query("CREATE SCHEMA tenant_runtime_must_not_create"), (error) => error.code === "42501");
    await assert.rejects(
      adminPool.query("SELECT platform.provision_tenant_schema($1,$2)", ["tenant_a;drop schema public", organisationA]),
      /Invalid tenant schema name/,
    );
  });

  await t.test("transaction-local tenant routing remains safe when one pooled connection changes tenants", async () => {
    const clientA = await runtimePool.connect();
    let backendPid;
    try {
      await clientA.query("BEGIN");
      await clientA.query(
        "SELECT set_config('app.organisation_id',$1,true), set_config('search_path',$2,true)",
        [organisationA, `pg_catalog, ${schemaA}, public`],
      );
      const { rows } = await clientA.query("SELECT pg_backend_pid() AS pid, current_schemas(false)::text[] AS schemas, id FROM parts WHERE id=$1", [partIds.a]);
      backendPid = rows[0].pid;
      assert.ok(rows[0].schemas.includes(schemaA));
      assert.ok(rows[0].schemas.indexOf(schemaA) < rows[0].schemas.indexOf("public"));
      assert.equal(rows[0].id, partIds.a);
      await clientA.query("COMMIT");

      const { rows: resetRows } = await clientA.query("SELECT current_setting('app.organisation_id',true) AS org, current_setting('search_path') AS path");
      assert.notEqual(resetRows[0].org, organisationA, "committing must clear transaction-local organisation context");
      assert.ok(!resetRows[0].path.includes(schemaA), "committing must clear transaction-local schema routing");

      await clientA.query("BEGIN");
      await clientA.query(
        "SELECT set_config('app.organisation_id',$1,true), set_config('search_path',$2,true)",
        [organisationB, `pg_catalog, ${schemaB}, public`],
      );
      const { rows: secondTenantRows } = await clientA.query("SELECT pg_backend_pid() AS pid, current_schemas(false)::text[] AS schemas, id FROM parts WHERE id=$1", [partIds.b]);
      assert.equal(secondTenantRows[0].pid, backendPid, "the pool should reuse the same physical connection for this safety check");
      assert.ok(secondTenantRows[0].schemas.includes(schemaB));
      assert.ok(secondTenantRows[0].schemas.indexOf(schemaB) < secondTenantRows[0].schemas.indexOf("public"));
      assert.equal(secondTenantRows[0].id, partIds.b);
      await clientA.query("COMMIT");
    } catch (error) {
      await clientA.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      clientA.release();
    }
  });

  await t.test("a provisioning retry leaves its manager profile unique", async () => {
    await adminPool.query("SELECT platform.provision_tenant_schema($1,$2)", [schemaA, organisationA]);
    const { rows } = await adminPool.query(`
      SELECT count(*)::integer AS count FROM ${quoteTenantSchema(schemaA)}.users WHERE role='MANAGER'
    `);
    assert.equal(rows[0].count, 1);
  });
});
