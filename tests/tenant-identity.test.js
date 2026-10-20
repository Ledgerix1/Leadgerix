import assert from "node:assert/strict";
import { test } from "node:test";
import {
  authEmailForLogin,
  isActiveTenantIdentity,
  normalizeOrganisationSlug,
  tenantRolePermissions,
  tenantSchemaName,
} from "../supabase/functions/_shared/tenantIdentity.js";

test("organisation codes normalize and enforce the supported grammar", () => {
  assert.equal(normalizeOrganisationSlug("  Sharma-Auto  "), "sharma-auto");
  assert.equal(normalizeOrganisationSlug("national-1"), "national-1");
  assert.equal(normalizeOrganisationSlug(""), null);
  assert.equal(normalizeOrganisationSlug("a name"), null);
  assert.equal(normalizeOrganisationSlug("safe; DROP SCHEMA public"), null);
  assert.equal(normalizeOrganisationSlug("नमस्ते"), null);
  assert.equal(normalizeOrganisationSlug("a".repeat(49)), null);
});

test("schema names are deterministic and stay in the tenant namespace", () => {
  assert.equal(tenantSchemaName("sharma-auto-spares"), "tenant_sharma_auto_spares");
  assert.match(tenantSchemaName("a".repeat(48)), /^tenant_[a-z0-9_]+$/);
  assert.throws(() => tenantSchemaName("bad code"), /Invalid organisation code/);
});

test("Auth identities preserve ledgerix addresses and scope other login IDs by organisation", () => {
  assert.equal(authEmailForLogin("Admin", "ledgerix"), "admin@ledgerix.invalid");
  assert.equal(authEmailForLogin("manager", "sharma-auto"), "manager+sharma-auto@ledgerix.invalid");
  assert.notEqual(authEmailForLogin("manager", "sharma-auto"), authEmailForLogin("manager", "national-parts"));
  assert.throws(() => authEmailForLogin("bad login", "sharma-auto"), /Invalid login identity/);
  assert.throws(() => authEmailForLogin("manager", "bad code"), /Invalid login identity/);
});

test("tenant API permissions preserve administrator, manager, user, and viewer access", () => {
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
  assert.deepEqual(tenantRolePermissions("VIEWER"), {
    manageCatalog: false,
    manageAccounts: false,
    createOrEditCounts: false,
  });
  assert.equal(tenantRolePermissions("PLATFORM_ADMIN").manageAccounts, false);
});

test("tenant access requires an active user and active, provisioned organisation", () => {
  const identity = {
    actor: { status: "ACTIVE" },
    organisation: { status: "ACTIVE", provisioning_status: "ACTIVE" },
  };
  assert.equal(isActiveTenantIdentity(identity), true);
  assert.equal(isActiveTenantIdentity({ ...identity, actor: { status: "INACTIVE" } }), false);
  assert.equal(isActiveTenantIdentity({ ...identity, organisation: { ...identity.organisation, status: "INACTIVE" } }), false);
  assert.equal(isActiveTenantIdentity({ ...identity, organisation: { ...identity.organisation, status: "SUSPENDED" } }), false);
  assert.equal(isActiveTenantIdentity({ ...identity, organisation: { ...identity.organisation, provisioning_status: "FAILED" } }), false);
});
