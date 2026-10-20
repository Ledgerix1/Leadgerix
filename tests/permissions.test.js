import assert from "node:assert/strict";
import { hasPermission, PERMISSIONS } from "../src/data/permissions.js";

assert.equal(hasPermission("PLATFORM_ADMIN", PERMISSIONS.PUBLIC_REQUESTS_MANAGE), true);
for (const tenantRole of ["ADMIN", "MANAGER", "USER", "VIEWER"]) {
  assert.equal(hasPermission(tenantRole, PERMISSIONS.PUBLIC_REQUESTS_MANAGE), false, `${tenantRole} must not access platform requests`);
}

console.log("Platform request permission tests passed.");
