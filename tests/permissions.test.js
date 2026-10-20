import assert from "node:assert/strict";
import { hasPermission, PERMISSIONS } from "../src/data/permissions.js";

assert.equal(hasPermission("ADMIN", PERMISSIONS.PUBLIC_REQUESTS_MANAGE), true);
assert.equal(hasPermission("ADMIN", PERMISSIONS.ORGANISATIONS_MANAGE), true);
assert.equal(hasPermission("ADMIN", PERMISSIONS.PARTS_MANAGE), false);
for (const tenantRole of ["MANAGER", "USER", "VIEWER"]) {
  assert.equal(hasPermission(tenantRole, PERMISSIONS.PUBLIC_REQUESTS_MANAGE), false, `${tenantRole} must not access platform requests`);
  assert.equal(hasPermission(tenantRole, PERMISSIONS.ORGANISATIONS_MANAGE), false, `${tenantRole} must not manage other organisations`);
}

console.log("Leadgerix Admin and customer organisation permission tests passed.");
