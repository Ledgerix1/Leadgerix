import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasOrganisationAccountListOptions,
  ORGANISATION_ACCOUNT_ROLES,
  parseOrganisationAccountFilters,
} from "../supabase/functions/_shared/accountManagement.js";

test("platform organisation account filters use only tenant roles and statuses", () => {
  assert.deepEqual(ORGANISATION_ACCOUNT_ROLES, ["MANAGER", "USER", "VIEWER"]);
  assert.deepEqual(parseOrganisationAccountFilters(new URLSearchParams({
    search: "  Harshit  ", role: "USER", status: "INACTIVE", page: "2", limit: "10",
  })), { search: "Harshit", role: "USER", status: "INACTIVE", page: 2, limit: 10 });
  assert.equal(parseOrganisationAccountFilters(new URLSearchParams({ role: "ADMIN" })), null,
    "the platform owner role is not assignable or filterable in tenant accounts");
  assert.equal(parseOrganisationAccountFilters(new URLSearchParams({ status: "SUSPENDED" })), null);
  assert.equal(parseOrganisationAccountFilters(new URLSearchParams({ page: "0" })), null);
  assert.equal(parseOrganisationAccountFilters(new URLSearchParams({ limit: "101" })), null);
  assert.equal(parseOrganisationAccountFilters(new URLSearchParams({ search: "x".repeat(121) })), null);
  assert.equal(parseOrganisationAccountFilters(new URLSearchParams({ organisationId: "another-org" })), null,
    "an organisation ID cannot override the organisation in the owner-scoped route");
});

test("unfiltered platform account-summary calls remain backward compatible", () => {
  assert.equal(hasOrganisationAccountListOptions(new URLSearchParams()), false);
  assert.equal(hasOrganisationAccountListOptions(new URLSearchParams({ search: "" })), true);
});

console.log("Platform account filter checks passed.");
