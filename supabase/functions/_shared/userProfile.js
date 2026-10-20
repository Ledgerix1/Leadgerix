export const MAX_PROFILE_PICTURE_BYTES = 2 * 1024 * 1024;

const OPTIONAL_PROFILE_FIELDS = {
  phoneNumber: 40,
  address: 1000,
  designation: 120,
};

export function validateMyProfile(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { changes: null, fieldErrors: { form: "Enter valid profile information." } };
  }

  const allowed = new Set(["name", "loginId", ...Object.keys(OPTIONAL_PROFILE_FIELDS)]);
  const fieldErrors = {};
  if (Object.keys(body).some((key) => !allowed.has(key))) {
    fieldErrors.form = "Only permitted personal profile fields can be changed here.";
  }
  const changes = {};

  if (body.loginId !== undefined) {
    const loginId = normalizeTenantLoginId(body.loginId);
    if (!loginId) fieldErrors.loginId = "Use 3–60 lowercase letters, numbers, dots, underscores, or dashes.";
    else changes.loginId = loginId;
  }

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120) {
      fieldErrors.name = "Enter a name between 1 and 120 characters.";
    } else {
      changes.name = body.name.trim();
    }
  }

  for (const [field, maximum] of Object.entries(OPTIONAL_PROFILE_FIELDS)) {
    if (body[field] === undefined) continue;
    if (body[field] !== null && typeof body[field] !== "string") {
      fieldErrors[field] = "Enter text for this field.";
      continue;
    }
    const value = typeof body[field] === "string" ? body[field].trim() : "";
    if (value.length > maximum) {
      fieldErrors[field] = `Use no more than ${maximum} characters.`;
    } else {
      changes[field] = value || null;
    }
  }

  if (Object.keys(body).length === 0) fieldErrors.form = "Change at least one profile field before saving.";
  return Object.keys(fieldErrors).length
    ? { changes: null, fieldErrors }
    : { changes, fieldErrors: {} };
}

export function normalizeOrganisationUsername(value) {
  if (typeof value !== "string") return null;
  const username = value.trim().toLowerCase();
  return username.length >= 3 && username.length <= 48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(username)
    ? username
    : null;
}

export function normalizeTenantLoginId(value) {
  if (typeof value !== "string") return null;
  const loginId = value.trim().toLowerCase();
  return /^[a-z0-9._-]{3,60}$/.test(loginId) ? loginId : null;
}
