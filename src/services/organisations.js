import { requestApi } from "./api";

export async function getOrganisations() {
  const result = await requestApi("/organisations");
  return result.organisations;
}

export async function getOrganisation(id) {
  const result = await requestApi(`/organisations/${encodeURIComponent(id)}`);
  return result.organisation;
}

export async function getOrganisationAudit(id) {
  const result = await requestApi(`/organisations/${encodeURIComponent(id)}/audit`);
  return result.events;
}

export async function deactivateOrganisation(id, { reason, confirmationName }) {
  const result = await requestApi(`/organisations/${encodeURIComponent(id)}/deactivation`, {
    method: "POST",
    body: { operation: "DEACTIVATE", reason, confirmationName },
  });
  return result.organisation;
}

export async function createOrganisation(organisation) {
  const result = await requestApi("/organisations", { method: "POST", body: organisation });
  return { ...result.organisation, welcomeEmailDeliveryError: result.welcomeEmailDeliveryError ?? null };
}

export async function updateOrganisation(id, changes) {
  const result = await requestApi(`/organisations/${encodeURIComponent(id)}`, { method: "PATCH", body: changes });
  return result.organisation;
}

export async function changeOrganisationCode(id, code) {
  const result = await requestApi(`/organisations/${encodeURIComponent(id)}/code`, { method: "PATCH", body: { code } });
  return result.organisation;
}

export async function checkOrganisationCodeAvailability(code, organisationId = "") {
  const query = new URLSearchParams({ code });
  if (organisationId) query.set("organisationId", organisationId);
  return requestApi(`/organisations/code-availability?${query}`);
}

export async function uploadAdminOrganisationLogo(id, file) {
  const result = await requestApi(`/organisations/${encodeURIComponent(id)}/logo`, { method: "POST", body: file });
  return result.logoUrl;
}

export async function removeAdminOrganisationLogo(id) {
  const result = await requestApi(`/organisations/${encodeURIComponent(id)}/logo`, { method: "DELETE" });
  return result.logoUrl;
}

export async function resendOrganisationWelcomeEmail(id) {
  return requestApi(`/organisations/${encodeURIComponent(id)}/welcome-email`, { method: "POST" });
}

export async function getOrganisationUsers(id) {
  const result = await requestApi(`/organisations/${encodeURIComponent(id)}/users`);
  return result.users;
}

export async function getOrganisationUserSummary(id, filters = null) {
  const query = filters ? `?${new URLSearchParams({
    search: filters.search || "",
    role: filters.role || "",
    status: filters.status || "",
    page: String(filters.page ?? 1),
    limit: String(filters.limit ?? 25),
  })}` : "";
  return requestApi(`/organisations/${encodeURIComponent(id)}/users${query}`);
}

export async function createOrganisationUser(id, user) {
  const result = await requestApi(`/organisations/${encodeURIComponent(id)}/users`, { method: "POST", body: user });
  return result.user;
}

export async function updateOrganisationUser(organisationId, userId, changes) {
  const result = await requestApi(`/organisations/${encodeURIComponent(organisationId)}/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: changes,
  });
  return result.user;
}

export async function initiatePasswordReset(organisationId, userId) {
  const result = await requestApi(`/organisations/${encodeURIComponent(organisationId)}/users/${encodeURIComponent(userId)}/password-reset`, { method: "POST" });
  return result;
}

export async function assignPrimaryManager(organisationId, userId) {
  return requestApi(`/organisations/${encodeURIComponent(organisationId)}/primary-manager`, { method: "PATCH", body: { userId } });
}

export async function getOrganisationProfile() {
  const result = await requestApi("/organisation/profile");
  return result.profile;
}

export async function updateOrganisationProfile(changes) {
  const result = await requestApi("/organisation/profile", { method: "PATCH", body: changes });
  return result.profile;
}

export async function uploadOrganisationLogo(file) {
  const result = await requestApi("/organisation/logo", { method: "POST", body: file });
  return result.logoUrl;
}

export async function removeOrganisationLogo() {
  const result = await requestApi("/organisation/logo", { method: "DELETE" });
  return result.logoUrl;
}

export async function getOrganisationAccounts({ search = "", role = "", status = "", page = 1, limit = 25 } = {}) {
  const query = new URLSearchParams({ search, role, status, page: String(page), limit: String(limit) });
  const result = await requestApi(`/organisation/users?${query}`);
  return result;
}

export async function getTenantOrganisationActivity({ search = "", from = "", to = "", page = 1, limit = 50 } = {}) {
  const query = new URLSearchParams({ search, from, to, page: String(page), limit: String(limit) });
  return requestApi(`/organisation/activity?${query}`);
}

export async function createOrganisationAccount(account) {
  const result = await requestApi("/organisation/users", { method: "POST", body: account });
  return result.user;
}

export async function updateOrganisationAccount(userId, changes) {
  const result = await requestApi(`/organisation/users/${encodeURIComponent(userId)}`, { method: "PATCH", body: changes });
  return result.user;
}

export async function deactivateOrganisationAccount(userId) {
  return requestApi(`/organisation/users/${encodeURIComponent(userId)}`, { method: "DELETE" });
}

export async function getPlatformActivity(filters = {}) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  const result = await requestApi(`/activity?${query}`);
  return result;
}

export async function getNotifications() {
  return requestApi("/notifications");
}

export async function markNotificationRead(id) {
  return requestApi(`/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" });
}

export async function markAllNotificationsRead() {
  return requestApi("/notifications/read-all", { method: "PATCH" });
}
