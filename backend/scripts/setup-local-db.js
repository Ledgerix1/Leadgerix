import { readdir, readFile } from "node:fs/promises";
import pg from "pg";
import { loadLocalDbEnvironment, localDatabaseUrlFor, validateLocalDatabaseUrl } from "./localDbConfig.js";

loadLocalDbEnvironment();

const targetArg = process.argv.indexOf("--target");
const target = targetArg >= 0 ? process.argv[targetArg + 1] : "";
const databaseName = target === "test" ? "ledgerix_test" : target === "dev" ? "ledgerix_dev" : null;
if (!databaseName) {
  console.error("Usage: node backend/scripts/setup-local-db.js --target dev|test");
  process.exit(1);
}

let connectionString;
try {
  connectionString = localDatabaseUrlFor(target);
  validateLocalDatabaseUrl(connectionString, databaseName);
} catch (error) {
  console.error(`${error.message} Run npm run db:local:configure, then start the local database.`);
  process.exit(1);
}

const migrationDirectory = new URL("../../database/migrations/", import.meta.url);
const authCompatPath = new URL("../../database/local/init/auth-compat.sql", import.meta.url);
const migrationFiles = (await readdir(migrationDirectory))
  .filter((name) => /^\d{3}_[a-z0-9_-]+\.sql$/i.test(name))
  .map((name) => ({ name, version: Number(name.slice(0, 3)) }))
  .sort((a, b) => a.version - b.version);

if (!migrationFiles.length || migrationFiles.some((migration, index) => migration.version !== index + 1)) {
  console.error("Database migration files must form a continuous sequence starting at 001.");
  process.exit(1);
}

const { Pool } = pg;
const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });

function localMigrationSql(name, sql) {
  if (!name.startsWith("005_")) return sql;
  const beginIndex = sql.indexOf("BEGIN;");
  const commitIndex = sql.indexOf("COMMIT;", beginIndex + 6);
  if (beginIndex < 0 || commitIndex < 0) throw new Error("Migration 005 transaction wrapper was not found.");
  return `${sql.slice(0, beginIndex)}${sql.slice(beginIndex + 6, commitIndex)}${sql.slice(commitIndex + 7)}`;
}

try {
  const { rows: identityRows } = await pool.query(`
    SELECT current_database() AS database_name, current_user AS role_name,
      (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser
  `);
  const identity = identityRows[0];
  if (identity.database_name !== databaseName || identity.role_name !== "ledgerix_local_owner" || !identity.is_superuser) {
    throw new Error(`Expected the local ${databaseName} database as ledgerix_local_owner with migration privileges.`);
  }

  const authCompat = await readFile(authCompatPath, "utf8");
  await pool.query(authCompat);

  const { rows: markerRows } = await pool.query("SELECT to_regclass('public.ledgerix_local_schema_migrations') AS marker");
  if (!markerRows[0].marker) {
    const { rows: existingRows } = await pool.query(`
      SELECT to_regclass('public.users') IS NOT NULL
          OR to_regclass('ledgerix.users') IS NOT NULL
          OR to_regclass('platform.organisations') IS NOT NULL AS has_ledgerix_objects
    `);
    if (existingRows[0].has_ledgerix_objects) {
      throw new Error("Found Ledgerix objects without the local migration marker. Inspect the database or reset only ledgerix_test explicitly.");
    }
    await pool.query(`
      CREATE TABLE public.ledgerix_local_schema_migrations (
        version INTEGER PRIMARY KEY,
        migration_name TEXT NOT NULL UNIQUE,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
  }

  const { rows: appliedRows } = await pool.query("SELECT version, migration_name FROM public.ledgerix_local_schema_migrations ORDER BY version");
  const applied = new Map(appliedRows.map((row) => [Number(row.version), row.migration_name]));
  for (const migration of migrationFiles) {
    const knownName = applied.get(migration.version);
    if (knownName) {
      if (knownName !== migration.name) throw new Error(`Migration ${migration.version} was previously recorded under a different name.`);
      continue;
    }
    if (migration.version !== applied.size + 1) throw new Error(`Local migration state has a gap before version ${migration.version}.`);

    const sql = localMigrationSql(migration.name, await readFile(new URL(migration.name, migrationDirectory), "utf8"));
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL search_path = public, pg_catalog");
      await client.query(sql);
      await client.query(
        "INSERT INTO public.ledgerix_local_schema_migrations (version, migration_name) VALUES ($1, $2)",
        [migration.version, migration.name],
      );
      await client.query("COMMIT");
      applied.set(migration.version, migration.name);
      console.log(`Applied local migration ${String(migration.version).padStart(3, "0")}.`);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  const { rows: finalRows } = await pool.query(`
    SELECT to_regclass('ledgerix.users') IS NOT NULL AS tenant_users,
      to_regclass('ledgerix.parts') IS NOT NULL AS tenant_parts,
      to_regclass('ledgerix.locations') IS NOT NULL AS tenant_locations,
      to_regclass('ledgerix.counting_records') IS NOT NULL AS tenant_records,
      to_regclass('ledgerix.activity_logs') IS NOT NULL AS tenant_activity,
      to_regclass('public.users') IS NULL AS public_users_moved,
      (SELECT schema_name FROM platform.organisations WHERE slug='ledgerix') AS initial_schema,
      (SELECT schema_version FROM platform.organisations WHERE slug='ledgerix') AS schema_version
  `);
  const state = finalRows[0];
  if (![state.tenant_users, state.tenant_parts, state.tenant_locations, state.tenant_records, state.tenant_activity, state.public_users_moved].every(Boolean)
    || state.initial_schema !== "ledgerix" || Number(state.schema_version) !== 1) {
    throw new Error("Local migrations completed, but the expected initial tenant schema did not verify.");
  }
  console.log(`Local ${databaseName} schema is ready through migration ${migrationFiles.at(-1).version}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Local database setup failed.");
  process.exitCode = 1;
} finally {
  await pool.end();
}
