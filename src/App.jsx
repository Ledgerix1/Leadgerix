import React, { useCallback, useEffect, useState } from "react";
import LoginModal from "./components/LoginModal";
import Dashboard from "./layouts/Dashboard";
import PublicSite from "./public/PublicSite";
import useSession from "./hooks/useSession";
import useTheme from "./hooks/useTheme";
import { supabase } from "./services/supabase";
import { localDatabaseEnabled, localDemoCredentials } from "./services/localDb";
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
const viewPaths = Object.fromEntries(Object.entries(protectedViews).map(([path, view]) => [view, path]));
const organisationDetailsPath = /^\/admin\/organisations\/([0-9a-f-]{36})$/i;

function protectedViewForPath(path) {
  return protectedViews[path] || (organisationDetailsPath.test(path) ? "ORGANISATIONS" : null);
}

export default function App() {
  const { session, login, logout, updateSession, loading: sessionLoading, error: sessionError } = useSession();
  const { themeName, setThemeName, theme: t } = useTheme();
  const [path, setPath] = useState(() => window.location.pathname || "/");
  const [view, setView] = useState("DASHBOARD");
  const [parts, setParts] = useState([]);
  const [records, setRecords] = useState([]);
  const [inventoryState, setInventoryState] = useState("idle");
  const [inventoryError, setInventoryError] = useState("");
  const [toast, setToast] = useState(null);

  useEffect(() => {
    const updatePath = () => setPath(window.location.pathname || "/");
    window.addEventListener("popstate", updatePath);
    return () => window.removeEventListener("popstate", updatePath);
  }, []);

  useEffect(() => {
    const protectedView = protectedViewForPath(path);
    if (protectedView) setView(protectedView);
  }, [path]);

  useEffect(() => {
    if (!window.location.hash) return;
    const targetId = decodeURIComponent(window.location.hash.slice(1));
    window.requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView());
  }, [path]);

  const navigate = useCallback((destination) => {
    const url = new URL(destination, window.location.origin);
    window.history.pushState({}, "", `${url.pathname}${url.search}${url.hash}`);
    setPath(url.pathname || "/");
    const scrollBehavior = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth";
    if (url.hash) {
      window.requestAnimationFrame(() => window.document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView({ behavior: scrollBehavior }));
    } else {
      window.scrollTo({ top: 0, behavior: scrollBehavior });
    }
  }, []);

  useEffect(() => {
    if (!sessionLoading && session && path === "/login") navigate("/dashboard");
  }, [sessionLoading, session, path, navigate]);

  useEffect(() => {
    if (session?.role === "PLATFORM_ADMIN" && !protectedViewForPath(path) && view === "DASHBOARD") setView("ORGANISATIONS");
  }, [session?.role, path, view]);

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
    if (!session || path !== "/dashboard" || session.role === "PLATFORM_ADMIN") {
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

  const notify = (msg, kind = "good") => setToast({ msg, kind });

  const isDashboardRoute = path === "/dashboard" || path === "/login" || Boolean(protectedViewForPath(path));
  const organisationDetailsMatch = path.match(organisationDetailsPath);
  if (path === "/reset-password") return <PasswordRecovery />;
  if (!isDashboardRoute) {
    return <PublicSite path={path} session={session} onNavigate={navigate} themeName={themeName} setThemeName={setThemeName} />;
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
        isConfigured={Boolean(supabase) || localDatabaseEnabled}
        localMode={localDatabaseEnabled}
        demoCredentials={localDemoCredentials}
        onLogin={async (loginId, password, organisationCode) => {
          const user = await login(loginId, password, organisationCode);
          setView(path !== "/login" && protectedViewForPath(path)
            ? protectedViewForPath(path)
            : user.role === "PLATFORM_ADMIN" ? "ORGANISATIONS" : "DASHBOARD");
          navigate(path === "/login" ? "/dashboard" : path);
        }}
      />
      <a className={`login-back-home${themeName === "DARK" ? " dark" : ""}`} href="/" onClick={(event) => { event.preventDefault(); navigate("/"); }}>← Back to Leadgerix</a>
      </>
    );
  }

  if (path === "/login") return <LoadingScreen />;

  if (path === "/dashboard" && session.role !== "PLATFORM_ADMIN" && inventoryState !== "ready") {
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
    const nextPath = viewPaths[nextView] || "/dashboard";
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
