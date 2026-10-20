import { readdir, readFile } from "node:fs/promises";
import pg from "pg";
import dotenv from "dotenv";
import { loadLocalDbEnvironment, validateLocalDatabaseUrl } from "./localDbConfig.js";

const localMode = process.argv.includes("--local");
if (localMode) loadLocalDbEnvironment();
else dotenv.config({ path: new URL("../../.env", import.meta.url) });

const connectionString = localMode
  ? process.env.LEDGERIX_LOCAL_MIGRATION_DATABASE_URL
  : process.env.LEDGERIX_MIGRATION_DATABASE_URL;
if (!connectionString) {
  console.error(localMode
    ? "LEDGERIX_LOCAL_MIGRATION_DATABASE_URL must be set in database/local/.env.local."
    : "LEDGERIX_MIGRATION_DATABASE_URL must be set in the operator environment.");
  process.exit(1);
}
if (localMode) {
  try {
    validateLocalDatabaseUrl(connectionString, "ledgerix_dev");
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

const migrationsDirectory = new URL("../../database/tenant_migrations/", import.meta.url);
const migrationFiles = (await readdir(migrationsDirectory))
  .filter((name) => /^\d{3}_[a-z0-9_-]+\.sql$/i.test(name))
  .map((name) => ({ name, version: Number(name.slice(0, 3)) }))
  .sort((a, b) => a.version - b.version);

const { Pool } = pg;
const pool = new Pool({ connectionString, max: 1 });
const allowedSchemas = /^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/;

try {
  const { rows: roleRows } = await pool.query("SELECT current_user AS role");
  if (roleRows[0]?.role === "ledgerix_runtime") {
    throw new Error("Use a privileged migration connection, not LEDGERIX_DATABASE_URL.");
  }

  const { rows: organisations } = await pool.query(`
    SELECT id, slug, schema_name, schema_version
    FROM platform.organisations
    WHERE provisioning_status = 'ACTIVE'
    ORDER BY created_at, id
  `);

  let appliedCount = 0;
  for (const organisation of organisations) {
    const schemaName = String(organisation.schema_name);
    if (!allowedSchemas.test(schemaName)) throw new Error(`Invalid tenant schema registered for ${organisation.slug}.`);
    let currentVersion = Number(organisation.schema_version);

    for (const migration of migrationFiles.filter((item) => item.version > currentVersion)) {
      if (migration.version !== currentVersion + 1) {
        throw new Error(`Tenant migration sequence has a gap before version ${migration.version}.`);
      }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [schemaName]);
        await client.query("SELECT set_config('search_path', $1, true)", [`pg_catalog, ${schemaName}, public`]);

        const { rows: applied } = await client.query(
          "SELECT 1 FROM platform.tenant_migrations WHERE schema_name=$1 AND version=$2",
          [schemaName, migration.version],
        );
        if (applied.length) {
          await client.query("UPDATE platform.organisations SET schema_version=GREATEST(schema_version,$1) WHERE id=$2", [migration.version, organisation.id]);
          await client.query("COMMIT");
          currentVersion = migration.version;
          continue;
        }

        const sql = await readFile(new URL(migration.name, migrationsDirectory), "utf8");
        await client.query(sql);
        await client.query(
          "INSERT INTO platform.tenant_migrations(schema_name,version) VALUES($1,$2)",
          [schemaName, migration.version],
        );
        await client.query(
          "UPDATE platform.organisations SET schema_version=$1, updated_at=now() WHERE id=$2",
          [migration.version, organisation.id],
        );
        await client.query(
          `INSERT INTO platform.audit_logs (organisation_id,action,entity_type,entity_id,description,metadata)
           VALUES ($1,'TENANT_MIGRATION_COMPLETED','ORGANISATION',$1,'Applied tenant database migration.',jsonb_build_object('version',$2::integer))`,
          [organisation.id, migration.version],
        );
        await client.query("COMMIT");
        currentVersion = migration.version;
        appliedCount += 1;
        console.log(`Applied tenant migration ${String(migration.version).padStart(3, "0")} to ${schemaName}.`);
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        console.error(`Tenant migration ${migration.version} failed for ${schemaName} (${error instanceof Error ? error.name : "unknown error"}).`);
        throw error;
      } finally {
        client.release();
      }
    }
  }
  console.log(`Tenant migration run complete. Applied ${appliedCount} migration(s) across ${organisations.length} active schema(s).`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Tenant migration run failed.");
  process.exitCode = 1;
} finally {
  await pool.end();
}
