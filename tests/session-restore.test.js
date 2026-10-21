import assert from "node:assert/strict";
import { isExpiredAuthError, restoreUserSession } from "../src/utils/sessionRestore.js";

const profile = { id: "user-1", role: "MANAGER", organisationId: "organisation-a" };
let profileRequests = 0;
let signOutRequests = 0;

const restored = await restoreUserSession({
  getAuthSession: async () => ({ access_token: "test-token" }),
  getUser: async () => {
    profileRequests += 1;
    return profile;
  },
  clearExpiredSession: async () => { signOutRequests += 1; },
});
assert.deepEqual(restored, { session: profile, error: "" });
assert.equal(profileRequests, 1);
assert.equal(signOutRequests, 0);

const loggedOut = await restoreUserSession({
  getAuthSession: async () => null,
  getUser: async () => { throw new Error("A profile lookup must not run without an auth session."); },
  clearExpiredSession: async () => { signOutRequests += 1; },
});
assert.deepEqual(loggedOut, { session: null, error: "" });

const expired = await restoreUserSession({
  getAuthSession: async () => ({ access_token: "expired-test-token" }),
  getUser: async () => { throw Object.assign(new Error("Unauthorized"), { status: 401 }); },
  clearExpiredSession: async () => { signOutRequests += 1; },
});
assert.deepEqual(expired, { session: null, error: "Your session expired. Please sign in again." });
assert.equal(signOutRequests, 1);
assert.equal(isExpiredAuthError(Object.assign(new Error("Refresh token expired"), { status: 400, code: "refresh_token_not_found" })), true);

const previousWarn = console.warn;
console.warn = () => {};
const networkFailure = await restoreUserSession({
  getAuthSession: async () => ({ access_token: "test-token" }),
  getUser: async () => { throw Object.assign(new Error("Network unavailable"), { status: 503 }); },
  clearExpiredSession: async () => { signOutRequests += 1; },
});
console.warn = previousWarn;
assert.deepEqual(networkFailure, {
  session: null,
  error: "We couldn't restore your account. Check your connection and retry.",
});
assert.equal(signOutRequests, 1);

console.log("Session restoration checks passed.");
