import { PERMISSIONS, hasPermission } from "./data/permissions.js";

const protectedViews = {
  "/admin/organisations": "ORGANISATIONS",
  "/admin/activity": "PLATFORM_ACTIVITY",
  "/admin/feedback": "PUBLIC_FEEDBACK",
  "/admin/enquiries": "PUBLIC_ENQUIRIES",
  "/organisation/users": "ORGANISATION_USERS",
  "/organisation/activity": "ORGANISATION_ACTIVITY",
  "/organisation/profile": "ORGANISATION_PROFILE",
  "/profile": "MY_PROFILE",
};

const publicPaths = new Set([
  "/",
  "/features",
  "/contact",
  "/subscriptions",
  "/help",
  "/support",
  "/complaints",
  "/feedback",
]);

const organisationDetailsPath = /^\/admin\/organisations\/([0-9a-f-]{36})$/i;
const adminOnlyViews = new Set(["ORGANISATIONS", "PLATFORM_ACTIVITY"]);
const organisationManagerViews = new Set(["ORGANISATION_USERS", "ORGANISATION_ACTIVITY", "ORGANISATION_PROFILE"]);
const viewPermissions = {
  PUBLIC_FEEDBACK: PERMISSIONS.PUBLIC_REQUESTS_MANAGE,
  PUBLIC_ENQUIRIES: PERMISSIONS.PUBLIC_REQUESTS_MANAGE,
};

export function normalizePathname(pathname = "/") {
  const value = String(pathname || "/");
  const withLeadingSlash = value.startsWith("/") ? value : `/${value}`;
  return withLeadingSlash.replace(/\/+$/, "") || "/";
}

export function shouldNotifyNotFoundNavigation(routeType, navigationId, lastNotifiedNavigationId) {
  return routeType === "not-found" && navigationId !== lastNotifiedNavigationId;
}

export function goBackOrHome(history, navigate) {
  if (history && history.length > 1 && typeof history.back === "function") {
    history.back();
    return "back";
  }
  navigate("/");
  return "home";
}

export function protectedViewForPath(pathname) {
  const path = normalizePathname(pathname);
  return protectedViews[path] || (organisationDetailsPath.test(path) ? "ORGANISATIONS" : null);
}

export function pathForProtectedView(view) {
  return Object.entries(protectedViews).find(([, routeView]) => routeView === view)?.[0] || "/dashboard";
}

export function resolveApplicationPath(pathname) {
  const path = normalizePathname(pathname);
  if (path === "/login") return { type: "login", path };
  if (path === "/reset-password") return { type: "password-recovery", path };
  if (path === "/dashboard") return { type: "protected", path, view: "DASHBOARD" };
  if (publicPaths.has(path)) return { type: "public", path };

  const view = protectedViewForPath(path);
  if (view) return { type: "protected", path, view };
  return { type: "not-found", path };
}

export function roleDashboardPath(session) {
  return session?.isLeadgerixAdmin ? "/admin/organisations" : "/dashboard";
}

export function canAccessProtectedPath(pathname, session) {
  if (!session) return false;
  const route = resolveApplicationPath(pathname);
  if (route.type !== "protected") return false;
  if (route.view === "DASHBOARD" || route.view === "MY_PROFILE") return true;
  if (adminOnlyViews.has(route.view)) return Boolean(session.isLeadgerixAdmin);
  if (organisationManagerViews.has(route.view)) {
    return !session.isLeadgerixAdmin && Boolean(session.isPrimaryManager || session.role === "MANAGER");
  }
  const permission = viewPermissions[route.view];
  return Boolean(permission && hasPermission(session.role, permission));
}

function parseInternalDestination(destination) {
  if (typeof destination !== "string" || !destination.startsWith("/") || destination.startsWith("//") || destination.includes("\\")) {
    return null;
  }
  try {
    const url = new URL(destination, "https://leadgerix.invalid");
    return url.origin === "https://leadgerix.invalid" ? url : null;
  } catch {
    return null;
  }
}

export function resolvePostLoginDestination(search, session) {
  const fallback = roleDashboardPath(session);
  const requestedDestination = new URLSearchParams(search).get("next");
  if (!requestedDestination) return { destination: fallback, reason: null };

  const url = parseInternalDestination(requestedDestination);
  if (!url) return { destination: fallback, reason: null };

  const route = resolveApplicationPath(url.pathname);
  if (route.type === "not-found" || route.type === "login" || route.type === "password-recovery") {
    return { destination: fallback, reason: null };
  }
  if (route.type === "protected" && !canAccessProtectedPath(route.path, session)) {
    return { destination: fallback, reason: "forbidden" };
  }

  return { destination: `${route.path}${url.search}${url.hash}`, reason: null };
}

export function createLoginPath(returnTo) {
  return `/login?next=${encodeURIComponent(returnTo)}`;
}
