import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canChangePrimaryManagerAccount,
  canCreateOrganisationAccountRole,
  canManageOrganisationAccounts,
  canManageOrganisationAccountTarget,
  inspectOrganisationLogo,
  MAX_ORGANISATION_LOGO_BYTES,
  validateOrganisationDeactivation,
  validateOrganisationProfile,
} from "../supabase/functions/_shared/organisationAdmin.js";

function png(width = 40, height = 32, totalSize) {
  const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = new Uint8Array(25);
  const headerView = new DataView(header.buffer);
  headerView.setUint32(0, 13, false);
  header.set([73, 72, 68, 82], 4);
  headerView.setUint32(8, width, false);
  headerView.setUint32(12, height, false);
  header.set([8, 6, 0, 0, 0], 16);
  const idatChunkHeader = new Uint8Array(12);
  idatChunkHeader.set([73, 68, 65, 84], 4);
  const end = Uint8Array.from([0, 0, 0, 0, 73, 69, 78, 68, 0, 0, 0, 0]);
  const size = totalSize ?? signature.length + header.length + idatChunkHeader.length + end.length;
  const dataLength = size - signature.length - header.length - idatChunkHeader.length - end.length;
  assert.ok(dataLength >= 0);
  new DataView(idatChunkHeader.buffer).setUint32(0, dataLength, false);
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of [signature, header, idatChunkHeader]) {
    bytes.set(part, offset);
    offset += part.length;
  }
  offset += dataLength;
  bytes.set(end, offset);
  return bytes;
}

function jpeg(width = 40, height = 32) {
  return Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x11, 0x08, (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
    0xff, 0xd9,
  ]);
}

function webp(width = 40, height = 32) {
  const bytes = new Uint8Array(30);
  bytes.set([82, 73, 70, 70], 0);
  new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true);
  bytes.set([87, 69, 66, 80, 86, 80, 56, 88], 8);
  new DataView(bytes.buffer).setUint32(16, 10, true);
  bytes[24] = (width - 1) & 0xff;
  bytes[25] = ((width - 1) >> 8) & 0xff;
  bytes[26] = ((width - 1) >> 16) & 0xff;
  bytes[27] = (height - 1) & 0xff;
  bytes[28] = ((height - 1) >> 8) & 0xff;
  bytes[29] = ((height - 1) >> 16) & 0xff;
  return bytes;
}

test("logo upload validation accepts supported image signatures and dimensions", () => {
  assert.deepEqual(inspectOrganisationLogo(png(), "image/png").valid, true);
  assert.equal(inspectOrganisationLogo(jpeg(), "image/jpeg").valid, true);
  assert.equal(inspectOrganisationLogo(webp(), "image/webp").valid, true);
});

test("logo upload enforces the exact 2 MiB limit", () => {
  const exact = inspectOrganisationLogo(png(40, 32, MAX_ORGANISATION_LOGO_BYTES), "image/png");
  assert.equal(exact.valid, true);
  const tooLarge = new Uint8Array(MAX_ORGANISATION_LOGO_BYTES + 1);
  assert.equal(inspectOrganisationLogo(tooLarge, "image/png").valid, false);
});

test("logo upload rejects unsupported formats, bad signatures, and unsafe dimensions", () => {
  assert.equal(inspectOrganisationLogo(png(), "image/svg+xml").valid, false);
  assert.equal(inspectOrganisationLogo(Uint8Array.from([1, 2, 3, 4]), "image/png").valid, false);
  assert.equal(inspectOrganisationLogo(png(5000, 1), "image/png").valid, false);
});

test("organisation profile validation accepts editable fields and validates email and length", () => {
  assert.deepEqual(validateOrganisationProfile({ name: "New Name", description: "Parts distributor", contactEmail: "ops@example.com" }), {
    name: "New Name", description: "Parts distributor", contactPerson: undefined, contactEmail: "ops@example.com", contactPhone: undefined,
  });
  assert.equal(validateOrganisationProfile({ contactEmail: "not-an-email" }), null);
  assert.equal(validateOrganisationProfile({ description: "x".repeat(4001) }), null);
  assert.equal(validateOrganisationProfile({}), null);
});

test("organisation deactivation requires a supported operation, a trimmed reason, and exact final confirmation", () => {
  const valid = validateOrganisationDeactivation({
    operation: "DEACTIVATE", reason: "  Contract ended  ", confirmationName: "Northstar Parts",
  }, "Northstar Parts");
  assert.equal(valid.valid, true);
  assert.equal(valid.reason, "Contract ended");
  assert.equal(validateOrganisationDeactivation({
    operation: "PERMANENT_DELETE", reason: "Contract ended", confirmationName: "Northstar Parts",
  }, "Northstar Parts").valid, false);
  assert.equal(validateOrganisationDeactivation({
    operation: "DEACTIVATE", reason: " \n ", confirmationName: "Northstar Parts",
  }, "Northstar Parts").fieldErrors.reason !== undefined, true);
  assert.equal(validateOrganisationDeactivation({
    operation: "DEACTIVATE", reason: "Contract ended", confirmationName: "northstar parts",
  }, "Northstar Parts").fieldErrors.confirmationName !== undefined, true);
  assert.equal(validateOrganisationDeactivation({
    operation: "DEACTIVATE", reason: "x".repeat(1001), confirmationName: "Northstar Parts",
  }, "Northstar Parts").valid, false);
});

test("organisation account permissions preserve primary-manager and secondary-manager boundaries", () => {
  const primary = { is_primary_manager: true };
  const secondary = { is_primary_manager: false };
  assert.equal(canManageOrganisationAccounts(primary, "MANAGER"), true);
  assert.equal(canManageOrganisationAccounts(secondary, "MANAGER"), false);
  assert.equal(canManageOrganisationAccounts(secondary, "ADMIN"), true, "existing ADMIN accounts retain their current account-management permission");

  assert.equal(canCreateOrganisationAccountRole(primary, "MANAGER"), true);
  assert.equal(canCreateOrganisationAccountRole(secondary, "MANAGER"), false);
  assert.equal(canCreateOrganisationAccountRole(primary, "PLATFORM_ADMIN"), false);
  assert.equal(canCreateOrganisationAccountRole(primary, "ADMIN"), false);
  assert.equal(canCreateOrganisationAccountRole(secondary, "VIEWER"), true);

  const primaryAccount = { is_primary_manager: true, role: "MANAGER", status: "ACTIVE" };
  assert.equal(canChangePrimaryManagerAccount(primaryAccount, "MANAGER", "ACTIVE"), true);
  assert.equal(canChangePrimaryManagerAccount(primaryAccount, "USER", "ACTIVE"), false);
  assert.equal(canChangePrimaryManagerAccount(primaryAccount, "MANAGER", "INACTIVE"), false);
  assert.equal(canManageOrganisationAccountTarget(primary, "MANAGER", primaryAccount, "MANAGER"), false);
  assert.equal(canManageOrganisationAccountTarget(primary, "MANAGER", { role: "USER" }, "VIEWER"), true);
  assert.equal(canManageOrganisationAccountTarget(secondary, "ADMIN", { role: "USER" }, "VIEWER"), true);
  assert.equal(canManageOrganisationAccountTarget(secondary, "ADMIN", { role: "USER" }, "MANAGER"), false);
  assert.equal(canManageOrganisationAccountTarget(secondary, "ADMIN", { role: "MANAGER" }, "MANAGER"), false);
});
