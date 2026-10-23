import React, { useCallback, useEffect, useState } from "react";
import LoginModal from "./components/LoginModal";
import Dashboard from "./layouts/Dashboard";
import PublicSite from "./public/PublicSite";
import useSession from "./hooks/useSession";
import useTheme from "./hooks/useTheme";
import { supabase } from "./services/supabase";
import { localDatabaseEnabled, localDemoCredentials } from "./services/localDb";
import {
  createLoginPath,
  normalizePathname,
  pathForProtectedView,
  protectedViewForPath,
  shouldNotifyNotFoundNavigation,
  resolveApplicationPath,
  resolvePostLoginDestination,
} from "./routing.js";
import OrganisationProfile from "./pages/OrganisationProfile";
import OrganisationUsers from "./pages/OrganisationUsers";
import OrganisationActivity from "./pages/OrganisationActivity";
import PlatformActivity from "./pages/PlatformActivity";
import PasswordRecovery from "./components/PasswordRecovery.jsx";
import MyProfile from "./pages/MyProfile.jsx";
import {
  createPart,
  createRecord,
  deletePart,
  deleteRecord,
  importParts,
  loadInventory,
  restoreBackup,
  updatePart,
  updateRecord,
} from "./services/inventory";

function readLocation() {
  return {
    pathname: normalizePathname(window.location.pathname || "/"),
    search: window.location.search,
    hash: window.location.hash,
    navigationId: 0,
  };
}

function locationDestination(location) {
  return `${location.pathname}${location.search}${location.hash}`;
}

export default function App() {
  const { session, login, logout, updateSession, retryRestore, loading: sessionLoading, error: sessionError } = useSession();
  const { themeName, setThemeName, theme: t } = useTheme();
  const navigationSequence = React.useRef(0);
  const lastNotifiedNavigation = React.useRef(null);
  const [location, setLocation] = useState(readLocation);
  const path = location.pathname;
  const [view, setView] = useState("DASHBOARD");
  const [parts, setParts] = useState([]);
  const [records, setRecords] = useState([]);
  const [inventoryState, setInventoryState] = useState("idle");
  const [inventoryError, setInventoryError] = useState("");
  const [toast, setToast] = useState(null);
  const notify = useCallback((msg, kind = "good") => setToast({ msg, kind }), []);

  useEffect(() => {
    const updateLocation = () => {
      const navigationId = ++navigationSequence.current;
      setLocation({ ...readLocation(), navigationId });
    };
    window.addEventListener("popstate", updateLocation);
    return () => window.removeEventListener("popstate", updateLocation);
  }, []);

  useEffect(() => {
    const protectedView = protectedViewForPath(path);
    if (protectedView) setView(protectedView);
  }, [path]);

  useEffect(() => {
    if (!location.hash) return;
    let targetId;
    try {
      targetId = decodeURIComponent(location.hash.slice(1));
    } catch {
      return;
    }
    window.requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView());
  }, [path, location.hash]);

  const navigate = useCallback((destination, { replace = false } = {}) => {
    const url = new URL(destination, window.location.origin);
    const target = `${url.pathname}${url.search}${url.hash}`;
    window.history[replace ? "replaceState" : "pushState"]({}, "", target);
    const navigationId = ++navigationSequence.current;
    setLocation({ pathname: normalizePathname(url.pathname || "/"), search: url.search, hash: url.hash, navigationId });
    const scrollBehavior = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth";
    if (url.hash) {
      try {
        const targetId = decodeURIComponent(url.hash.slice(1));
        window.requestAnimationFrame(() => window.document.getElementById(targetId)?.scrollIntoView({ behavior: scrollBehavior }));
      } catch {
        // Ignore malformed URL fragments while preserving the rest of the route.
      }
    } else {
      window.scrollTo({ top: 0, behavior: scrollBehavior });
    }
  }, []);

  useEffect(() => {
    if (sessionLoading) return;
    const route = resolveApplicationPath(path);
    if (session && route.type === "login") {
      const result = resolvePostLoginDestination(location.search, session);
      if (result.reason === "forbidden") notify("That page isn't available to this account. Opened your dashboard instead.", "bad");
      navigate(result.destination, { replace: true });
    } else if (!session && route.type === "protected") {
      navigate(createLoginPath(locationDestination(location)), { replace: true });
    }
  }, [sessionLoading, session, path, location.search, location.hash, navigate, notify]);

  useEffect(() => {
    if (session?.isLeadgerixAdmin && !protectedViewForPath(path) && view === "DASHBOARD") setView("ORGANISATIONS");
  }, [session?.isLeadgerixAdmin, path, view]);

  const refreshInventory = useCallback(async () => {
    setInventoryError("");
    try {
      const inventory = await loadInventory();
      setParts(inventory.parts);
      setRecords(inventory.records);
      setInventoryState("ready");
    } catch (error) {
      setInventoryError(error.message);
      setInventoryState("error");
      throw error;
    }
  }, []);

  useEffect(() => {
    if (!session || path !== "/dashboard" || session.isLeadgerixAdmin) {
      setParts([]);
      setRecords([]);
      setInventoryState("idle");
      return;
    }
    setInventoryState("loading");
    refreshInventory().catch((error) => {
      console.error("Unable to load live inventory:", error);
    });
  }, [session, path, refreshInventory]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(id);
  }, [toast]);

  const route = resolveApplicationPath(path);
  useEffect(() => {
    if (route.type !== "not-found") {
      lastNotifiedNavigation.current = null;
      return;
    }
    if (!shouldNotifyNotFoundNavigation(route.type, location.navigationId, lastNotifiedNavigation.current)) return;
    lastNotifiedNavigation.current = location.navigationId;
    notify("Not Found", "danger");
  }, [route.type, location.navigationId, notify]);

  const isDashboardRoute = route.type === "protected" || route.type === "login";
  const organisationDetailsMatch = path.match(/^\/admin\/organisations\/([0-9a-f-]{36})$/i);
  if (path === "/reset-password") return <PasswordRecovery />;
  if (!isDashboardRoute) {
    return <PublicSite path={path} session={session} sessionLoading={sessionLoading} sessionError={sessionError} onRetrySession={retryRestore} onNavigate={navigate} themeName={themeName} setThemeName={setThemeName} toast={toast} />;
  }

  if (sessionLoading) return <LoadingScreen />;

  if (!session) {
    return (
      <>
      <LoginModal
        theme={t}
        themeName={themeName}
        setThemeName={setThemeName}
        configurationError={!supabase && !localDatabaseEnabled
          ? "Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the frontend environment."
          : ""}
        notice={sessionError}
        onRetryRestore={retryRestore}
        isConfigured={Boolean(supabase) || localDatabaseEnabled}
        localMode={localDatabaseEnabled}
        demoCredentials={localDemoCredentials}
        onLogin={async (loginId, password, organisationCode) => {
          const user = await login(loginId, password, organisationCode);
          const onLoginPage = route.type === "login";
          const result = onLoginPage
            ? resolvePostLoginDestination(location.search, user)
            : { destination: locationDestination(location), reason: null };
          const destinationPath = normalizePathname(new URL(result.destination, window.location.origin).pathname);
          setView(protectedViewForPath(destinationPath) || (user.isLeadgerixAdmin ? "ORGANISATIONS" : "DASHBOARD"));
          if (result.reason === "forbidden") notify("That page isn't available to this account. Opened your dashboard instead.", "bad");
          navigate(result.destination, { replace: onLoginPage });
        }}
      />
      <a className={`login-back-home${themeName === "DARK" ? " dark" : ""}`} href="/" onClick={(event) => { event.preventDefault(); navigate("/"); }}>← Back to Leadgerix</a>
      </>
    );
  }

  if (route.type === "login") return <LoadingScreen />;

  if (path === "/dashboard" && !session.isLeadgerixAdmin && inventoryState !== "ready") {
    if (inventoryState === "loading") return <LoadingScreen />;
    return (
      <div style={{ minHeight: 560, display: "grid", placeItems: "center", fontFamily: "'Inter', system-ui, sans-serif" }}>
        <div style={{ textAlign: "center" }}>
          <div role="alert">{inventoryError}</div>
          {inventoryState === "error" && (
            <button className="lx-btn-primary" style={{ marginTop: 12 }} onClick={() => refreshInventory().catch((error) => console.error("Unable to load live inventory:", error))}>
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  function LoadingScreen() {
    return (
      <div className="loading-screen" role="status" aria-label="Loading Leadgerix">
        <div className="skeleton loading-brand" />
        <div className="skeleton loading-title" />
        <div className="loading-kpis"><span className="skeleton" /><span className="skeleton" /><span className="skeleton" /><span className="skeleton" /></div>
        <div className="skeleton loading-panel" />
        <span className="sr-only">Loading your inventory…</span>
      </div>
    );
  }

  const mutateInventory = async (mutation) => {
    await mutation();
    await refreshInventory();
  };

  const selectView = (nextView) => {
    setView(nextView);
    const nextPath = pathForProtectedView(nextView);
    if (path !== nextPath) navigate(nextPath);
  };

  return (
    <Dashboard
      theme={t}
      session={session}
      setSession={logout}
      view={view}
      setView={selectView}
      parts={parts}
      records={records}
      onCreatePart={(part) => mutateInventory(() => createPart(part))}
      onUpdatePart={(id, part) => mutateInventory(() => updatePart(id, part))}
      onDeletePart={(id) => mutateInventory(() => deletePart(id))}
      onImportParts={(newParts) => mutateInventory(() => importParts(newParts))}
      onCreateRecord={(record) => mutateInventory(() => createRecord(record))}
      onUpdateRecord={(id, patch) => mutateInventory(() => updateRecord(id, patch))}
      onDeleteRecord={(id) => mutateInventory(() => deleteRecord(id))}
      onRestoreBackup={(backup) => mutateInventory(() => restoreBackup(backup))}
      toast={toast}
      notify={notify}
      renderAdminRoute={view === "PLATFORM_ACTIVITY" ? <PlatformActivity notify={notify} /> : null}
      renderOrganisationRoute={view === "ORGANISATION_USERS" ? <OrganisationUsers session={session} notify={notify} /> : view === "ORGANISATION_ACTIVITY" ? <OrganisationActivity notify={notify} /> : view === "ORGANISATION_PROFILE" ? <OrganisationProfile session={session} notify={notify} /> : null}
      renderMyProfile={view === "MY_PROFILE" ? <MyProfile session={session} onSessionUpdate={updateSession} notify={notify} /> : null}
      organisationId={organisationDetailsMatch?.[1] || ""}
      onNavigate={navigate}
      themeName={themeName}
      setThemeName={setThemeName}
    />
  );
}
