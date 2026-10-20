import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { localPort, validateLocalDatabaseUrl } from "../backend/scripts/localDbConfig.js";

function localUrl({ database = "ledgerix_test", host = "127.0.0.1", role = "ledgerix_local_owner", port = localPort() } = {}) {
  const url = new URL(`postgresql://${role}@${host}:${port}/${database}`);
  url.password = randomBytes(16).toString("hex");
  return url.toString();
}

test("local database URL validation accepts only the expected loopback test database", () => {
  assert.equal(validateLocalDatabaseUrl(localUrl(), "ledgerix_test", "ledgerix_local_owner").pathname, "/ledgerix_test");
  assert.throws(
    () => validateLocalDatabaseUrl(localUrl({ host: "database.example.net" }), "ledgerix_test", "ledgerix_local_owner"),
    /non-loopback database host/,
  );
  assert.throws(
    () => validateLocalDatabaseUrl(localUrl({ database: "ledgerix_dev" }), "ledgerix_test", "ledgerix_local_owner"),
    /isolated ledgerix_test database/,
  );
  assert.throws(
    () => validateLocalDatabaseUrl(localUrl({ role: "ledgerix_runtime" }), "ledgerix_test", "ledgerix_local_owner"),
    /must use the ledgerix_local_owner role/,
  );
  assert.throws(
    () => validateLocalDatabaseUrl(localUrl({ port: localPort() === 65535 ? 1 : localPort() + 1 }), "ledgerix_test", "ledgerix_local_owner"),
    /port must match/,
  );
});
