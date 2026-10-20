import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeOrganisationUsername, normalizeTenantLoginId, validateMyProfile } from "../supabase/functions/_shared/userProfile.js";

test("Leadgerix Admin and customer roles share the permitted personal profile fields", () => {
  for (const role of ["ADMIN", "MANAGER", "USER", "VIEWER"]) {
    const result = validateMyProfile({ name: "  Asha Patel ", phoneNumber: " +91 99999 00000 ", address: "  Pune  ", designation: "  Auditor  " });
    assert.deepEqual(result, {
      changes: { name: "Asha Patel", phoneNumber: "+91 99999 00000", address: "Pune", designation: "Auditor" },
      fieldErrors: {},
    }, `${role} uses the shared personal profile validation rules`);
  }
});

test("optional profile fields can be cleared without allowing account properties to change", () => {
  assert.deepEqual(validateMyProfile({ phoneNumber: "", address: null }), {
    changes: { phoneNumber: null, address: null }, fieldErrors: {},
  });
  for (const protectedField of ["id", "userId", "role", "status", "organisationId", "isPrimaryManager", "email"]) {
    assert.equal(validateMyProfile({ [protectedField]: "attacker-value" }).changes, null, `${protectedField} must be rejected`);
  }
  assert.equal(validateMyProfile({ loginId: "Bad Login" }).fieldErrors.loginId, "Use 3–60 lowercase letters, numbers, dots, underscores, or dashes.");
});

test("profile fields return field-level validation errors and enforce database limits", () => {
  assert.equal(validateMyProfile({ name: "  " }).fieldErrors.name, "Enter a name between 1 and 120 characters.");
  assert.equal(validateMyProfile({ phoneNumber: "x".repeat(41) }).fieldErrors.phoneNumber, "Use no more than 40 characters.");
  assert.equal(validateMyProfile({ address: "x".repeat(1001) }).fieldErrors.address, "Use no more than 1000 characters.");
  assert.equal(validateMyProfile({ designation: "x".repeat(121) }).fieldErrors.designation, "Use no more than 120 characters.");
  assert.equal(validateMyProfile({}).fieldErrors.form, "Change at least one profile field before saving.");
});

test("organisation usernames share the creation and availability format rules", () => {
  assert.equal(normalizeOrganisationUsername("  Sharma-Auto  "), "sharma-auto");
  assert.equal(normalizeOrganisationUsername("LEDGERIX-01"), "ledgerix-01");
  for (const invalid of ["", "ab", "bad name", "one--two", "-leading", "trailing-", "user_name", "a".repeat(49)]) {
    assert.equal(normalizeOrganisationUsername(invalid), null, `${invalid} must be invalid`);
  }
});

test("tenant login IDs normalize case and enforce the established authentication format", () => {
  assert.equal(normalizeTenantLoginId("  Team.User_1 "), "team.user_1");
  assert.equal(normalizeTenantLoginId("a".repeat(60)), "a".repeat(60));
  assert.equal(normalizeTenantLoginId("a".repeat(61)), null);
  assert.equal(normalizeTenantLoginId("ab"), null);
  assert.equal(normalizeTenantLoginId("bad login"), null);
});
