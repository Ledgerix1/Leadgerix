import { normalizeOrganisationSlug } from "./tenantIdentity.js";

export function resolvePrimaryManagerUsername(organisationUsername, legacyManagerUsername = undefined) {
  const username = normalizeOrganisationSlug(organisationUsername);
  if (!username) return null;
  if (legacyManagerUsername !== undefined && legacyManagerUsername !== null &&
    String(legacyManagerUsername).trim().toLowerCase() !== username) return null;
  return { organisationUsername: username, primaryManagerLoginId: username };
}

export function generateInitialAccountPassword(cryptoApi = globalThis.crypto) {
  if (!cryptoApi?.getRandomValues) throw new Error("Secure random generation is unavailable.");
  const bytes = cryptoApi.getRandomValues(new Uint8Array(48));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `${btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}!A7`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function safeHttpUrl(value, label) {
  let parsed;
  try { parsed = new URL(value); } catch { throw new TypeError(`${label} must be an absolute URL.`); }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname))) {
    throw new TypeError(`${label} must use HTTPS.`);
  }
  return parsed.toString();
}

export function buildWelcomeEmail({ organisationName, username, loginId = username, organisationCode = username, setupUrl, loginUrl, logoUrl }) {
  const name = String(organisationName || "").trim();
  const accountLoginId = String(loginId || "").trim();
  const code = String(organisationCode || "").trim();
  if (!name || !accountLoginId || !code) throw new TypeError("Organisation name, login ID, and code are required.");
  const setup = safeHttpUrl(setupUrl, "Setup link");
  const login = safeHttpUrl(loginUrl, "Login URL");
  const logo = safeHttpUrl(logoUrl, "Logo URL");
  const safeName = escapeHtml(name);
  const safeLoginId = escapeHtml(accountLoginId);
  const safeOrganisationCode = escapeHtml(code);
  const safeSetup = escapeHtml(setup);
  const safeLogin = escapeHtml(login);
  const safeLogo = escapeHtml(logo);
  const subjectName = name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  const subject = `Welcome to Leadgerix, ${subjectName}`;
  const sameIdentity = accountLoginId.toLowerCase() === code.toLowerCase();
  const identityHtml = sameIdentity
    ? `<p style="margin:0 0 6px;color:#766970;font-size:13px">Login ID and organisation code</p><p style="margin:0 0 24px;font-size:17px;font-weight:700;color:#21191e">${safeLoginId}</p>`
    : `<p style="margin:0 0 6px;color:#766970;font-size:13px">Login ID</p><p style="margin:0 0 14px;font-size:17px;font-weight:700;color:#21191e">${safeLoginId}</p><p style="margin:0 0 6px;color:#766970;font-size:13px">Organisation code</p><p style="margin:0 0 24px;font-size:17px;font-weight:700;color:#21191e">${safeOrganisationCode}</p>`;
  const html = `<!doctype html><html><body style="margin:0;background:#f7f2f4;font-family:Arial,Helvetica,sans-serif;color:#241c20"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px;background:#f7f2f4"><tr><td align="center"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #eadfe3;border-radius:16px;overflow:hidden"><tr><td style="padding:28px 32px 14px;text-align:center"><img src="${safeLogo}" alt="Leadgerix · Spare Parts Audit Ledger" width="170" style="display:block;width:170px;max-width:100%;height:auto;margin:0 auto"></td></tr><tr><td style="padding:12px 36px 34px"><h1 style="margin:0 0 14px;font-size:25px;line-height:1.25;color:#21191e">Welcome to Leadgerix</h1><p style="margin:0 0 20px;color:#5f5359;line-height:1.65">Your organisation, <strong>${safeName}</strong>, is ready. A primary manager account has been created for you.</p>${identityHtml}<p style="margin:0 0 24px;color:#5f5359;line-height:1.65">Set your password using the secure, single-use link below. The link expires according to the Leadgerix authentication security settings.</p><p style="margin:0 0 24px;text-align:center"><a href="${safeSetup}" style="display:inline-block;padding:13px 22px;border-radius:9px;background:#bd2450;color:#fff;text-decoration:none;font-weight:700">Set up your password</a></p><p style="margin:0 0 10px;color:#5f5359;line-height:1.65">At sign-in, enter the Login ID and organisation code shown above. Continue at <a href="${safeLogin}" style="color:#a51d45">Leadgerix</a>.</p><p style="margin:0 0 20px;color:#5f5359;line-height:1.65">For help, contact <a href="mailto:leadgerix@gmail.com" style="color:#a51d45">leadgerix@gmail.com</a>.</p><div style="padding:14px 16px;border-radius:9px;background:#fff5f7;color:#68565e;font-size:12px;line-height:1.6">Security notice: never share this password setup link. Leadgerix staff will not ask you to send your password or setup link.</div></td></tr><tr><td style="padding:16px 32px;border-top:1px solid #eee5e8;color:#8c7d84;text-align:center;font-size:11px">Leadgerix · SPARE PARTS AUDIT LEDGER</td></tr></table></td></tr></table></body></html>`;
  const text = [
    "Welcome to Leadgerix",
    `${name} is ready. A primary manager account has been created for you.`,
    `Login ID: ${accountLoginId}`,
    `Organisation code: ${code}`,
    "Set your password with this secure, single-use link (expiry is controlled by Leadgerix authentication settings):",
    setup,
    `At sign-in, enter ${accountLoginId} as the Login ID and ${code} as the organisation code. Continue at ${login}`,
    "For help, contact leadgerix@gmail.com.",
    "Security notice: never share your password or setup link. Leadgerix staff will not ask you to send either one.",
  ].join("\n\n");
  return { subject, html, text };
}

export function buildAccountRecoveryEmail({ organisationName, loginId, organisationUsername, setupUrl, loginUrl, logoUrl }) {
  const name = String(organisationName || "").trim();
  const accountLoginId = String(loginId || "").trim();
  const orgUsername = String(organisationUsername || "").trim();
  if (!name || !accountLoginId || !orgUsername) throw new TypeError("Organisation name and account usernames are required.");
  const setup = safeHttpUrl(setupUrl, "Setup link");
  const login = safeHttpUrl(loginUrl, "Login URL");
  const logo = safeHttpUrl(logoUrl, "Logo URL");
  const safeName = escapeHtml(name);
  const safeLoginId = escapeHtml(accountLoginId);
  const safeOrgUsername = escapeHtml(orgUsername);
  const safeSetup = escapeHtml(setup);
  const safeLogin = escapeHtml(login);
  const safeLogo = escapeHtml(logo);
  const subjectName = name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  const sameUsername = accountLoginId.toLowerCase() === orgUsername.toLowerCase();
  const identityHtml = sameUsername
    ? `<p style="margin:0 0 6px;color:#766970;font-size:13px">Login ID and organisation code</p><p style="margin:0 0 24px;font-size:17px;font-weight:700;color:#21191e">${safeLoginId}</p>`
    : `<p style="margin:0 0 6px;color:#766970;font-size:13px">Login ID</p><p style="margin:0 0 14px;font-size:17px;font-weight:700;color:#21191e">${safeLoginId}</p><p style="margin:0 0 6px;color:#766970;font-size:13px">Organisation code</p><p style="margin:0 0 24px;font-size:17px;font-weight:700;color:#21191e">${safeOrgUsername}</p>`;
  const subject = `Reset your Leadgerix password for ${subjectName}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f7f2f4;font-family:Arial,Helvetica,sans-serif;color:#241c20"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px;background:#f7f2f4"><tr><td align="center"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #eadfe3;border-radius:16px;overflow:hidden"><tr><td style="padding:28px 32px 14px;text-align:center"><img src="${safeLogo}" alt="Leadgerix · Spare Parts Audit Ledger" width="170" style="display:block;width:170px;max-width:100%;height:auto;margin:0 auto"></td></tr><tr><td style="padding:12px 36px 34px"><h1 style="margin:0 0 14px;font-size:25px;line-height:1.25;color:#21191e">Reset your password</h1><p style="margin:0 0 20px;color:#5f5359;line-height:1.65">A password reset was requested for an account in <strong>${safeName}</strong>.</p>${identityHtml}<p style="margin:0 0 24px;color:#5f5359;line-height:1.65">Use the secure, single-use link below to choose a new password. The link expires according to the Leadgerix authentication security settings.</p><p style="margin:0 0 24px;text-align:center"><a href="${safeSetup}" style="display:inline-block;padding:13px 22px;border-radius:9px;background:#bd2450;color:#fff;text-decoration:none;font-weight:700">Reset password</a></p><p style="margin:0 0 20px;color:#5f5359;line-height:1.65">Continue to <a href="${safeLogin}" style="color:#a51d45">Leadgerix sign in</a>.</p><div style="padding:14px 16px;border-radius:9px;background:#fff5f7;color:#68565e;font-size:12px;line-height:1.6">Security notice: never share this password reset link. Leadgerix staff will not ask you to send your password or reset link.</div></td></tr><tr><td style="padding:16px 32px;border-top:1px solid #eee5e8;color:#8c7d84;text-align:center;font-size:11px">Leadgerix · SPARE PARTS AUDIT LEDGER</td></tr></table></td></tr></table></body></html>`;
  const text = [
    "Reset your Leadgerix password",
    `A password reset was requested for an account in ${name}.`,
    `Login ID: ${accountLoginId}`,
    `Organisation code: ${orgUsername}`,
    "Use this secure, single-use link to choose a new password. The link expiry is controlled by Leadgerix authentication settings:",
    setup,
    `Continue to Leadgerix sign in: ${login}`,
    "Security notice: never share your password or password reset link.",
  ].join("\n\n");
  return { subject, html, text };
}
