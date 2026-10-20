import { spawnSync } from "node:child_process";
import pg from "pg";
import { loadLocalDbEnvironment, validateLocalDatabaseUrl } from "./localDbConfig.js";

loadLocalDbEnvironment();

const databaseName = "ledgerix_test";
if (process.env.LEDGERIX_CONFIRM_TEST_DB_RESET !== databaseName) {
  console.error("Refusing to reset the database. For the disposable local test database only, run with LEDGERIX_CONFIRM_TEST_DB_RESET=ledgerix_test.");
  process.exit(1);
}

let testUrl;
try {
  testUrl = validateLocalDatabaseUrl(process.env.LEDGERIX_TEST_DATABASE_URL, databaseName);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const maintenanceUrl = new URL(testUrl);
maintenanceUrl.pathname = "/postgres";
const { Client } = pg;
const client = new Client({ connectionString: maintenanceUrl.toString(), connectionTimeoutMillis: 5000 });

try {
  await client.connect();
  const { rows } = await client.query(`
    SELECT current_database() AS database_name, current_user AS role_name,
      (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser
  `);
  if (rows[0].database_name !== "postgres" || rows[0].role_name !== "ledgerix_local_owner" || !rows[0].is_superuser) {
    throw new Error("Reset requires the local owner role connected to the maintenance database.");
  }
  await client.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()", [databaseName]);
  await client.query("DROP DATABASE IF EXISTS ledgerix_test");
  await client.query("CREATE DATABASE ledgerix_test OWNER ledgerix_local_owner");
  console.log("Recreated only the explicitly confirmed ledgerix_test database.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Local test database reset failed.");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}

if (!process.exitCode) {
  const setup = spawnSync(process.execPath, ["backend/scripts/setup-local-db.js", "--target", "test"], { stdio: "inherit" });
  if (setup.error) {
    console.error("The test database was recreated, but migration setup did not start.");
    process.exitCode = 1;
  } else if (setup.status !== 0) {
    process.exitCode = setup.status ?? 1;
  }
}
