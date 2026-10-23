import assert from "node:assert/strict";
import {
  canAccessProtectedPath,
  createLoginPath,
  normalizePathname,
  protectedViewForPath,
  pathForProtectedView,
  resolveApplicationPath,
  resolvePostLoginDestination,
  goBackOrHome,
  shouldNotifyNotFoundNavigation,
  roleDashboardPath,
} from "../src/routing.js";

const admin = { role: "ADMIN", isLeadgerixAdmin: true };
const manager = { role: "MANAGER", isPrimaryManager: true, organisationId: "organisation-a" };
const viewer = { role: "VIEWER", isPrimaryManager: false, organisationId: "organisation-b" };
const organisationId = "2fd672a4-e7fd-45f2-9ddf-45dbda5ac800";

assert.equal(normalizePathname("/organisation/profile/"), "/organisation/profile");
assert.equal(normalizePathname("////"), "/");
assert.equal(protectedViewForPath("/organisation/profile/"), "ORGANISATION_PROFILE");
assert.deepEqual(resolveApplicationPath("/login"), { type: "login", path: "/login" });
assert.deepEqual(resolveApplicationPath("/login/"), { type: "login", path: "/login" });
assert.deepEqual(resolveApplicationPath("/loginn"), { type: "not-found", path: "/loginn" });
assert.deepEqual(resolveApplicationPath("/admin/organisations/2fd672a4-e7fd-45f2-9ddf-45dbda5ac800/"), {
  type: "protected",
  path: "/admin/organisations/2fd672a4-e7fd-45f2-9ddf-45dbda5ac800",
  view: "ORGANISATIONS",
});
assert.equal(resolveApplicationPath("/subscriptions/").type, "public");
assert.equal(resolveApplicationPath("/not-a-real-page").type, "not-found");
assert.equal(resolveApplicationPath("/organisation/profile/").view, "ORGANISATION_PROFILE");
assert.equal(resolveApplicationPath("/profile").type, "protected");
assert.equal(resolveApplicationPath("/users").type, "not-found");
assert.equal(resolveApplicationPath("/team-access").type, "not-found");
assert.equal(protectedViewForPath("/organisation/users"), "ORGANISATION_USERS");
assert.equal(pathForProtectedView("ORGANISATION_USERS"), "/organisation/users");

assert.equal(roleDashboardPath(admin), "/admin/organisations");
assert.equal(roleDashboardPath(manager), "/dashboard");
assert.equal(canAccessProtectedPath("/dashboard", viewer), true);
assert.equal(canAccessProtectedPath("/organisation/profile", manager), true);
assert.equal(canAccessProtectedPath("/organisation/profile", viewer), false);
assert.equal(canAccessProtectedPath("/organisation/users", manager), true);
assert.equal(canAccessProtectedPath("/organisation/users", viewer), false);
assert.equal(canAccessProtectedPath("/admin/organisations", manager), false);
assert.equal(canAccessProtectedPath("/admin/organisations", admin), true);
assert.equal(canAccessProtectedPath(`/admin/organisations/${organisationId}`, admin), true);
assert.equal(canAccessProtectedPath(`/admin/organisations/${organisationId}`, manager), false,
  "tenant managers cannot open platform account-management scopes for other organisations");

const preserved = resolvePostLoginDestination(
  `?next=${encodeURIComponent("/organisation/profile/?tab=details#contact")}`,
  manager,
);
assert.deepEqual(preserved, {
  destination: "/organisation/profile?tab=details#contact",
  reason: null,
});

assert.deepEqual(resolvePostLoginDestination(`?next=${encodeURIComponent("/admin/activity?range=7d#latest")}`, manager), {
  destination: "/dashboard",
  reason: "forbidden",
});
assert.deepEqual(resolvePostLoginDestination("?next=https%3A%2F%2Fevil.example%2F", manager), {
  destination: "/dashboard",
  reason: null,
});
assert.deepEqual(resolvePostLoginDestination("?next=%2F%2Fevil.example%2F", manager), {
  destination: "/dashboard",
  reason: null,
});
assert.deepEqual(resolvePostLoginDestination(`?next=${encodeURIComponent("/missing?x=1")}`, admin), {
  destination: "/admin/organisations",
  reason: null,
});
assert.equal(createLoginPath("/organisation/profile?tab=details#contact"), "/login?next=%2Forganisation%2Fprofile%3Ftab%3Ddetails%23contact");

assert.equal(shouldNotifyNotFoundNavigation("not-found", 1, null), true);
assert.equal(shouldNotifyNotFoundNavigation("not-found", 1, 1), false, "rerenders and session restoration must not repeat the toast");
assert.equal(shouldNotifyNotFoundNavigation("not-found", 2, 1), true, "a new navigation to a not-found page should notify again");
assert.equal(shouldNotifyNotFoundNavigation("public", 3, null), false);

let backCalls = 0;
let fallbackDestination = "";
assert.equal(goBackOrHome({ length: 2, back: () => { backCalls += 1; } }, (destination) => { fallbackDestination = destination; }), "back");
assert.equal(backCalls, 1);
assert.equal(fallbackDestination, "");
assert.equal(goBackOrHome({ length: 1, back: () => { backCalls += 1; } }, (destination) => { fallbackDestination = destination; }), "home");
assert.equal(backCalls, 1);
assert.equal(fallbackDestination, "/");

console.log("Routing and session destination checks passed.");
