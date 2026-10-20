import assert from "node:assert/strict";
import {
  buildAccountRecoveryEmail,
  buildWelcomeEmail,
  generateInitialAccountPassword,
  resolvePrimaryManagerUsername,
} from "../supabase/functions/_shared/organisationAccess.js";

assert.deepEqual(resolvePrimaryManagerUsername("northstar-parts"), {
  organisationUsername: "northstar-parts",
  primaryManagerLoginId: "northstar-parts",
});
assert.deepEqual(resolvePrimaryManagerUsername("northstar-parts", "NORTHSTAR-PARTS"), {
  organisationUsername: "northstar-parts",
  primaryManagerLoginId: "northstar-parts",
});
assert.equal(resolvePrimaryManagerUsername("northstar-parts", "separate-manager"), null);
assert.equal(resolvePrimaryManagerUsername("bad--username"), null);
assert.equal(resolvePrimaryManagerUsername("contains space"), null);

const password = generateInitialAccountPassword();
assert.ok(password.length >= 60);
assert.match(password, /^[A-Za-z0-9_-]+!A7$/);
assert.notEqual(password, generateInitialAccountPassword());

const email = buildWelcomeEmail({
  organisationName: "Parts & <Tools>",
  username: "northstar-parts",
  setupUrl: "https://auth.example.test/verify?token=single-use",
  loginUrl: "https://app.example.test/login",
  logoUrl: "https://app.example.test/brand/logo.png",
});
assert.match(email.subject, /Leadgerix/);
assert.match(email.html, /Parts &amp; &lt;Tools&gt;/);
assert.match(email.html, /northstar-parts/);
assert.match(email.text, /https:\/\/auth\.example\.test\/verify\?token=single-use/);
assert.match(email.text, /single-use link/i);
assert.doesNotMatch(email.html + email.text, /!A7/);

const codeChangedWelcomeEmail = buildWelcomeEmail({
  organisationName: "Northstar",
  loginId: "primary.manager",
  organisationCode: "northstar-new",
  setupUrl: "https://auth.example.test/verify?token=single-use",
  loginUrl: "https://app.example.test/login",
  logoUrl: "https://app.example.test/brand/logo.png",
});
assert.match(codeChangedWelcomeEmail.html, /Login ID[\s\S]*primary\.manager[\s\S]*Organisation code[\s\S]*northstar-new/);
assert.match(codeChangedWelcomeEmail.text, /primary\.manager as the Login ID and northstar-new as the organisation code/);

const recoveryEmail = buildAccountRecoveryEmail({
  organisationName: "Northstar",
  loginId: "parts.manager",
  organisationUsername: "northstar-parts",
  setupUrl: "https://auth.example.test/verify?token=private-token",
  loginUrl: "https://app.example.test/login",
  logoUrl: "https://app.example.test/brand/logo.png",
});
assert.match(recoveryEmail.subject, /Reset your Leadgerix password/);
assert.match(recoveryEmail.html, /parts\.manager/);
assert.match(recoveryEmail.html, /northstar-parts/);
assert.match(recoveryEmail.text, /single-use link/i);
assert.doesNotMatch(recoveryEmail.subject + recoveryEmail.html + recoveryEmail.text, /plaintext-password/);
assert.throws(() => buildWelcomeEmail({
  organisationName: "Parts",
  username: "parts",
  setupUrl: "javascript:alert(1)",
  loginUrl: "https://app.example.test/login",
  logoUrl: "https://app.example.test/logo.png",
}), /must use HTTPS/);

console.log("Organisation account access tests passed.");
