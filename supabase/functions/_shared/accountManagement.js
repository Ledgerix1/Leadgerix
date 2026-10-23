export const ORGANISATION_ACCOUNT_ROLES = ["MANAGER", "USER", "VIEWER"];
export const ACCOUNT_STATUSES = ["ACTIVE", "INACTIVE"];

export function parseOrganisationAccountFilters(searchParams) {
  const allowedKeys = new Set(["search", "role", "status", "page", "limit"]);
  if ([...searchParams.keys()].some((key) => !allowedKeys.has(key))) return null;
  const search = searchParams.get("search") ?? "";
  const role = searchParams.get("role") ?? "";
  const status = searchParams.get("status") ?? "";
  const pageValue = searchParams.has("page") ? Number(searchParams.get("page")) : 1;
  const limitValue = searchParams.has("limit") ? Number(searchParams.get("limit")) : 25;
  if (search.length > 120 || (role && !ORGANISATION_ACCOUNT_ROLES.includes(role)) ||
    (status && !ACCOUNT_STATUSES.includes(status)) || !Number.isInteger(pageValue) || pageValue < 1 || pageValue > 100_000 ||
    !Number.isInteger(limitValue) || limitValue < 1 || limitValue > 100) return null;
  return { search: search.trim(), role, status, page: pageValue, limit: limitValue };
}

export function hasOrganisationAccountListOptions(searchParams) {
  return ["search", "role", "status", "page", "limit"].some((key) => searchParams.has(key));
}
