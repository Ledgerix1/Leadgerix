import React, { useEffect, useState } from "react";
import { INITIAL_PARTS } from "./data/constants";
import LoginModal from "./components/LoginModal";
import Dashboard from "./layouts/Dashboard";
import useSession from "./hooks/useSession";
import useTheme from "./hooks/useTheme";

const loadStoredData = (key, fallback) => {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : fallback;
  } catch {
    return fallback;
  }
};

export default function App() {
  const { session, login, logout, loading: sessionLoading } = useSession();
  const { themeName, setThemeName, theme: t } = useTheme();
  const [view, setView] = useState("DASHBOARD");
  const [parts, setParts] = useState(() =>
    loadStoredData("ledgerix.parts", INITIAL_PARTS),
  );
  const [records, setRecords] = useState(() =>
    loadStoredData("ledgerix.records", []),
  );
  const [toast, setToast] = useState(null);

  useEffect(() => {
    localStorage.setItem("ledgerix.parts", JSON.stringify(parts));
  }, [parts]);

  useEffect(() => {
    localStorage.setItem("ledgerix.records", JSON.stringify(records));
  }, [records]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(id);
  }, [toast]);

  const notify = (msg, kind = "good") => setToast({ msg, kind });

  if (sessionLoading) return null;

  if (!session) {
    return (
      <LoginModal
        theme={t}
        onLogin={async (loginId, password) => {
          await login(loginId, password);
          setView("DASHBOARD");
        }}
      />
    );
  }

  return (
    <Dashboard
      theme={t}
      session={session}
      setSession={logout}
      view={view}
      setView={setView}
      parts={parts}
      setParts={setParts}
      records={records}
      setRecords={setRecords}
      toast={toast}
      notify={notify}
      themeName={themeName}
      setThemeName={setThemeName} 
    />
  );
}
