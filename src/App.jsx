import React, { useCallback, useEffect, useState } from "react";
import LoginModal from "./components/LoginModal";
import Dashboard from "./layouts/Dashboard";
import useSession from "./hooks/useSession";
import useTheme from "./hooks/useTheme";
import { supabase } from "./services/supabase";
import { localDatabaseEnabled, localDemoCredentials } from "./services/localDb";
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

export default function App() {
  const { session, login, logout, loading: sessionLoading, error: sessionError } = useSession();
  const { themeName, setThemeName, theme: t } = useTheme();
  const [view, setView] = useState("DASHBOARD");
  const [parts, setParts] = useState([]);
  const [records, setRecords] = useState([]);
  const [inventoryState, setInventoryState] = useState("idle");
  const [inventoryError, setInventoryError] = useState("");
  const [toast, setToast] = useState(null);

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
    if (!session) {
      setParts([]);
      setRecords([]);
      setInventoryState("idle");
      return;
    }
    setInventoryState("loading");
    refreshInventory().catch((error) => {
      console.error("Unable to load live inventory:", error);
    });
  }, [session, refreshInventory]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(id);
  }, [toast]);

  const notify = (msg, kind = "good") => setToast({ msg, kind });

  if (sessionLoading) return <LoadingScreen />;

  if (!session) {
    return (
      <LoginModal
        theme={t}
        configurationError={!supabase && !localDatabaseEnabled
          ? "Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the frontend environment."
          : ""}
        notice={sessionError}
        isConfigured={Boolean(supabase) || localDatabaseEnabled}
        localMode={localDatabaseEnabled}
        demoCredentials={localDemoCredentials}
        onLogin={async (loginId, password) => {
          await login(loginId, password);
          setView("DASHBOARD");
        }}
      />
    );
  }

  if (inventoryState !== "ready") {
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
      <div className="loading-screen" role="status" aria-label="Loading Ledgerix">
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

  return (
    <Dashboard
      theme={t}
      session={session}
      setSession={logout}
      view={view}
      setView={setView}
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
      themeName={themeName}
      setThemeName={setThemeName}
    />
  );
}
