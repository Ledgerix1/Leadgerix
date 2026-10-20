export const MAX_ORGANISATION_LOGO_BYTES = 2 * 1024 * 1024;

const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function canManageOrganisationAccounts(membership, actorRole) {
  return Boolean(membership?.is_primary_manager || actorRole === "ADMIN");
}

export function canCreateOrganisationAccountRole(membership, role) {
  return ["MANAGER", "USER", "VIEWER"].includes(role) && (Boolean(membership?.is_primary_manager) || role !== "MANAGER");
}

export function canChangePrimaryManagerAccount(target, nextRole, nextStatus) {
  return !target?.is_primary_manager || (nextRole === target.role && nextStatus === target.status);
}

export function canManageOrganisationAccountTarget(membership, actorRole, target, nextRole) {
  if (!target || target.is_primary_manager) return false;
  if (membership?.is_primary_manager) return true;
  return actorRole === "ADMIN" && !["ADMIN", "MANAGER"].includes(String(target.role)) && nextRole !== "MANAGER";
}

function dimensionsAreSafe(width, height) {
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 &&
    width <= 4096 && height <= 4096 && width * height <= 16_777_216;
}

function pngDimensions(bytes) {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 33 || !signature.every((value, index) => bytes[index] === value)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8, false) !== 13 || String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return null;
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  let position = 8;
  let foundHeader = false;
  let foundImageData = false;
  let foundEnd = false;
  while (position + 12 <= bytes.length) {
    const length = view.getUint32(position, false);
    const type = String.fromCharCode(...bytes.subarray(position + 4, position + 8));
    if (length > bytes.length - position - 12) return null;
    if (!foundHeader) {
      if (type !== "IHDR" || length !== 13) return null;
      foundHeader = true;
    }
    if (type === "IDAT") foundImageData = true;
    position += length + 12;
    if (type === "IEND") {
      if (length !== 0 || position !== bytes.length) return null;
      foundEnd = true;
      break;
    }
  }
  return foundHeader && foundImageData && foundEnd && dimensionsAreSafe(width, height) ? { width, height } : null;
}

function jpegDimensions(bytes) {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
    bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return null;
  let position = 2;
  while (position + 4 < bytes.length) {
    if (bytes[position] !== 0xff) return null;
    while (position < bytes.length && bytes[position] === 0xff) position += 1;
    const marker = bytes[position++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (position + 2 > bytes.length) return null;
    const length = (bytes[position] << 8) | bytes[position + 1];
    if (length < 2 || position + length > bytes.length) return null;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 7) return null;
      const height = (bytes[position + 3] << 8) | bytes[position + 4];
      const width = (bytes[position + 5] << 8) | bytes[position + 6];
      return dimensionsAreSafe(width, height) ? { width, height } : null;
    }
    position += length;
  }
  return null;
}

function webpDimensions(bytes) {
  if (bytes.length < 30 || String.fromCharCode(...bytes.subarray(0, 4)) !== "RIFF" ||
    String.fromCharCode(...bytes.subarray(8, 12)) !== "WEBP") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 !== bytes.length) return null;
  const chunk = String.fromCharCode(...bytes.subarray(12, 16));
  const chunkLength = view.getUint32(16, true);
  if (chunkLength + 20 > bytes.length) return null;
  let width;
  let height;
  if (chunk === "VP8X" && chunkLength >= 10) {
    width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
    height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
  } else if (chunk === "VP8 " && chunkLength >= 10 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    width = ((bytes[27] << 8) | bytes[26]) & 0x3fff;
    height = ((bytes[29] << 8) | bytes[28]) & 0x3fff;
  } else if (chunk === "VP8L" && chunkLength >= 5 && bytes[20] === 0x2f) {
    width = 1 + bytes[21] + ((bytes[22] & 0x3f) << 8);
    height = 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 0x0f) << 10);
  } else {
    return null;
  }
  return dimensionsAreSafe(width, height) ? { width, height } : null;
}

export function inspectOrganisationLogo(value, contentType) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value ?? []);
  const mimeType = String(contentType ?? "").split(";")[0].trim().toLowerCase();
  if (!LOGO_TYPES.has(mimeType)) return { valid: false, error: "Use a PNG, JPEG, or WebP image." };
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_ORGANISATION_LOGO_BYTES) {
    return { valid: false, error: "Logo files must be no larger than 2 MiB." };
  }
  const dimensions = mimeType === "image/png" ? pngDimensions(bytes)
    : mimeType === "image/jpeg" ? jpegDimensions(bytes)
      : webpDimensions(bytes);
  if (!dimensions) return { valid: false, error: "The uploaded file is not a valid supported image or has unsafe dimensions." };
  return { valid: true, mimeType, extension: mimeType === "image/jpeg" ? "jpg" : mimeType.slice(6), ...dimensions };
}

export function validateOrganisationProfile(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const maximums = { name: 160, description: 4000, contactPerson: 120, contactEmail: 254, contactPhone: 40 };
  if (["name", "description", "contactPerson", "contactEmail", "contactPhone"].some((key) =>
    body[key] !== undefined && body[key] !== null && typeof body[key] !== "string")) return null;
  if (Object.entries(maximums).some(([key, maximum]) => typeof body[key] === "string" && body[key].trim().length > maximum)) return null;
  const text = (key, max, nullable = true) => {
    const value = body[key];
    if (value === undefined) return undefined;
    if (value === null && nullable) return null;
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed && nullable) return null;
    return trimmed.length <= max ? (trimmed || null) : null;
  };
  const result = {
    name: text("name", 160, false),
    description: text("description", 4000),
    contactPerson: text("contactPerson", 120),
    contactEmail: text("contactEmail", 254),
    contactPhone: text("contactPhone", 40),
  };
  if (Object.values(result).every((value) => value === undefined)) return null;
  if (result.name !== undefined && (!result.name || result.name.length < 2)) return null;
  if (result.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.contactEmail)) return null;
  return result;
}

export function validateOrganisationDeactivation(body, expectedName = "") {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { valid: false, fieldErrors: { form: "Provide deactivation details." } };
  }
  const operation = body.operation;
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const confirmationName = typeof body.confirmationName === "string" ? body.confirmationName.trim() : "";
  const fieldErrors = {};
  if (operation !== "DEACTIVATE") fieldErrors.operation = "Choose the supported deactivation operation.";
  if (reason.length < 10 || reason.length > 1_000) fieldErrors.reason = "Enter a reason between 10 and 1,000 characters.";
  if (!confirmationName || (expectedName && confirmationName !== expectedName)) {
    fieldErrors.confirmationName = expectedName
      ? "Enter the exact legal name shown above."
      : "Type the organisation's legal name to confirm.";
  }
  if (Object.keys(fieldErrors).length) return { valid: false, fieldErrors };
  return { valid: true, operation, reason, confirmationName };
}
