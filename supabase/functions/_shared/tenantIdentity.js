export function normalizeOrganisationSlug(value) {
  if (typeof value !== "string") return null;
  const slug = value.trim().toLowerCase();
  return slug.length <= 48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : null;
}

export function tenantSchemaName(slugValue) {
  const slug = normalizeOrganisationSlug(slugValue);
  if (!slug) throw new TypeError("Invalid organisation code.");
  return `tenant_${slug.replaceAll("-", "_")}`;
}

export function isActiveTenantIdentity(identity) {
  return identity?.actor?.status === "ACTIVE"
    && identity?.organisation?.status === "ACTIVE"
    && identity?.organisation?.provisioning_status === "ACTIVE";
}

export function tenantRolePermissions(role) {
  const administrator = role === "ADMIN";
  return {
    manageCatalog: administrator,
    manageAccounts: administrator,
    createOrEditCounts: ["ADMIN", "MANAGER", "USER"].includes(role),
  };
}

export function authEmailForLogin(loginIdValue, slugValue = "ledgerix") {
  const loginId = typeof loginIdValue === "string" ? loginIdValue.trim().toLowerCase() : "";
  const slug = normalizeOrganisationSlug(slugValue);
  if (!/^[a-z0-9._-]{3,60}$/.test(loginId) || !slug) throw new TypeError("Invalid login identity.");
  return slug === "ledgerix" ? `${loginId}@ledgerix.invalid` : `${loginId}+${slug}@ledgerix.invalid`;
}
