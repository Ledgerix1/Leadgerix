import React from "react";
import {
  LayoutDashboard,
  ClipboardList,
  ListChecks,
  PackageSearch,
  MapPin,
  Search,
  DatabaseBackup,
  LogOut,
  BookOpen,
  Moon,
  Sun,
  Users,
} from "lucide-react";
import DashboardHome from "../pages/DashboardHome";
import Counting from "../pages/Counting";
import LiveSheet from "../pages/LiveSheet";
import PartMaster from "../pages/PartMaster";
import Locations from "../pages/Locations";
import SearchParts from "../pages/SearchParts";
import Backup from "../pages/Backup";
import UserManagement from "../pages/UserManagement";
import { PERMISSIONS, hasPermission } from "../data/permissions";

export default function Dashboard({
  theme: t,
  session,
  setSession,
  view,
  setView,
  parts,
  records,
  onCreatePart,
  onUpdatePart,
  onDeletePart,
  onImportParts,
  onCreateRecord,
  onUpdateRecord,
  onDeleteRecord,
  onRestoreBackup,
  toast,
  notify,
  themeName,
  setThemeName,
}) {
  const can = (permission) => hasPermission(session.role, permission);
  const viewPermissions = {
    COUNTING: PERMISSIONS.COUNTING_CREATE,
    LIVESHEET: PERMISSIONS.LIVE_SHEET_VIEW,
    PARTMASTER: PERMISSIONS.PARTS_MANAGE,
    LOCATIONS: PERMISSIONS.LOCATIONS_VIEW,
    SEARCH: PERMISSIONS.SEARCH_VIEW,
    BACKUP: PERMISSIONS.BACKUP_EXPORT,
    USERS: PERMISSIONS.USERS_MANAGE,
  };
  const unauthorizedView = viewPermissions[view] && !can(viewPermissions[view]);
  return (
    <div
      style={{
        "--bg": t.bg,
        "--panel": t.panel,
        "--border": t.border,
        "--text": t.text,
        "--muted": t.muted,
        "--accent": t.accent,
        "--danger": t.danger,
        "--good": t.good,
        background: "var(--bg)",
        color: "var(--text)",
        minHeight: 560,
        display: "flex",
        fontFamily: "'Inter', system-ui, sans-serif",
        position: "relative",
        borderRadius: 10,
        overflow: "hidden",
        border: "1px solid var(--border)",
      }}
    >
      <GlobalStyle />
      <Sidebar view={view} setView={setView} role={session.role} />
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          minWidth: 0,
        }}
      >
        <TopBar
          session={session}
          themeName={themeName}
          setThemeName={setThemeName}
          onLogout={() => setSession(null)}
          view={view}
        />
        <div style={{ flex: 1, overflow: "auto", padding: "22px 26px" }}>
          {unauthorizedView && <Unauthorized />}
          {!unauthorizedView && view === "DASHBOARD" && (
            <DashboardHome parts={parts} records={records} />
          )}
          {!unauthorizedView && view === "COUNTING" && (
            <Counting
              parts={parts}
              onCreateRecord={onCreateRecord}
              notify={notify}
            />
          )}
          {!unauthorizedView && view === "LIVESHEET" && (
            <LiveSheet
              records={records}
              onUpdateRecord={onUpdateRecord}
              onDeleteRecord={onDeleteRecord}
              role={session.role}
              canEdit={can(PERMISSIONS.LIVE_SHEET_EDIT)}
              notify={notify}
            />
          )}
          {!unauthorizedView && view === "PARTMASTER" && (
            <PartMaster
              parts={parts}
              onCreatePart={onCreatePart}
              onUpdatePart={onUpdatePart}
              onDeletePart={onDeletePart}
              onImportParts={onImportParts}
              role={session.role}
              notify={notify}
            />
          )}
          {!unauthorizedView && view === "LOCATIONS" && <Locations records={records} />}
          {!unauthorizedView && view === "SEARCH" && <SearchParts parts={parts} records={records} />}
          {!unauthorizedView && view === "BACKUP" && can(PERMISSIONS.BACKUP_EXPORT) && (
            <Backup
              parts={parts}
              records={records}
              onRestoreBackup={onRestoreBackup}
              canRestore={session.role === "ADMIN"}
              notify={notify}
            />
          )}
          {!unauthorizedView && view === "USERS" && can(PERMISSIONS.USERS_MANAGE) && (
            <UserManagement session={session} notify={notify} />
          )}
        </div>
      </div>
      {toast && <Toast toast={toast} />}
    </div>
  );
}

function Unauthorized() {
  return (
    <div className="lx-empty">
      You are not authorized to access this section.
    </div>
  );
}

function Sidebar({ view, setView, role }) {
  const items = [
    { id: "DASHBOARD", label: "Dashboard", icon: LayoutDashboard },
    { id: "COUNTING", label: "Start counting", icon: ClipboardList, permission: PERMISSIONS.COUNTING_CREATE },
    { id: "LIVESHEET", label: "Live sheet", icon: ListChecks, permission: PERMISSIONS.LIVE_SHEET_VIEW },
    {
      id: "PARTMASTER",
      label: "Part master",
      icon: PackageSearch,
      permission: PERMISSIONS.PARTS_MANAGE,
    },
    { id: "LOCATIONS", label: "Locations", icon: MapPin, permission: PERMISSIONS.LOCATIONS_VIEW },
    { id: "SEARCH", label: "Search part", icon: Search, permission: PERMISSIONS.SEARCH_VIEW },
    { id: "BACKUP", label: "Backup", icon: DatabaseBackup, permission: PERMISSIONS.BACKUP_EXPORT },
    { id: "USERS", label: "User management", icon: Users, permission: PERMISSIONS.USERS_MANAGE },
  ];
  return (
    <div
      style={{
        width: 196,
        flexShrink: 0,
        background: "var(--panel)",
        borderRight: "1px solid var(--border)",
        display: "flex",
        flexDirection: "column",
        padding: "16px 10px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "4px 8px 18px",
        }}
      >
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            background: "var(--accent)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <BookOpen size={13} color="var(--panel)" strokeWidth={2.25} />
        </div>
        <div style={{ fontWeight: 700, fontSize: 14.5 }}>Ledgerix</div>
      </div>
      {items
        .filter((i) => hasPermission(role, i.permission) || !i.permission)
        .map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setView(id)}
            className={`lx-nav-item ${view === id ? "active" : ""}`}
          >
            <Icon size={15} />
            <span>{label}</span>
          </button>
        ))}
    </div>
  );
}

function TopBar({ session, themeName, setThemeName, onLogout, view }) {
  const titles = {
    DASHBOARD: "Dashboard",
    COUNTING: "Start counting",
    LIVESHEET: "Live sheet",
    PARTMASTER: "Part master",
    LOCATIONS: "Locations",
    SEARCH: "Search part",
    BACKUP: "Backup",
    USERS: "User management",
  };
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "13px 22px",
        borderBottom: "1px solid var(--border)",
        background: "var(--panel)",
      }}
    >
      <div style={{ fontSize: 15.5, fontWeight: 600 }}>{titles[view]}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button
          className="lx-icon-btn"
          title="Toggle theme"
          onClick={() => setThemeName(themeName === "LIGHT" ? "DARK" : "LIGHT")}
        >
          {themeName === "LIGHT" ? <Moon size={15} /> : <Sun size={15} />}
        </button>
        <div style={{ width: 1, height: 18, background: "var(--border)" }} />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: 13,
          }}
        >
          <span>{session.name}</span>
          <span className="lx-role-badge">{session.role}</span>
        </div>
        <button onClick={onLogout} className="lx-icon-btn" title="Log out">
          <LogOut size={15} />
        </button>
      </div>
    </div>
  );
}

export function Panel({ title, children, right }) {
  return (
    <div
      style={{
        background: "var(--panel)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        padding: 16,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 10,
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--muted)" }}>
          {title}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

function Toast({ toast }) {
  const color = toast.kind === "danger" ? "var(--danger)" : "var(--good)";
  return (
    <div
      style={{
        position: "absolute",
        bottom: 18,
        right: 18,
        background: "var(--panel)",
        border: `1px solid ${color}`,
        color: "var(--text)",
        borderRadius: 8,
        padding: "10px 16px",
        fontSize: 13,
        boxShadow: "0 4px 14px rgba(0,0,0,0.12)",
      }}
    >
      <span style={{ color, fontWeight: 600, marginRight: 6 }}>●</span>
      {toast.msg}
    </div>
  );
}

export function GlobalStyle() {
  return (
    <style>{`.lx-label { display:block; font-size:12px; color:var(--muted); margin-bottom:5px; }.lx-input { width:100%; box-sizing:border-box; padding:8px 11px; font-size:13.5px; background:var(--bg); border:1px solid var(--border); color:var(--text); border-radius:6px; font-family:inherit; outline:none; }.lx-input:focus { border-color:var(--accent); }.lx-btn-primary { display:inline-flex; align-items:center; gap:7px; background:var(--accent); color:var(--panel); border:none; padding:9px 16px; border-radius:7px; font-size:13.5px; font-weight:600; cursor:pointer; font-family:inherit; }.lx-btn-primary:hover { filter:brightness(1.06); }.lx-chip { flex:1; background:var(--bg); border:1px solid var(--border); color:var(--muted); padding:7px 10px; border-radius:6px; font-size:12px; cursor:pointer; font-family:inherit; }.lx-chip:hover { color:var(--text); border-color:var(--accent); }.lx-icon-btn { display:inline-flex; align-items:center; justify-content:center; background:transparent; border:1px solid var(--border); color:var(--muted); width:26px; height:26px; border-radius:6px; cursor:pointer; }.lx-icon-btn:hover { color:var(--text); border-color:var(--accent); }.lx-nav-item { display:flex; align-items:center; gap:9px; width:100%; background:transparent; border:none; color:var(--muted); padding:9px 10px; border-radius:7px; font-size:13px; cursor:pointer; text-align:left; font-family:inherit; margin-bottom:2px; }.lx-nav-item:hover { background:var(--bg); color:var(--text); }.lx-nav-item.active { background:var(--accent); color:var(--panel); font-weight:600; }.lx-role-badge { font-size:10.5px; font-weight:700; background:var(--bg); border:1px solid var(--border); color:var(--muted); padding:2px 6px; border-radius:5px; }.lx-table { width:100%; border-collapse:collapse; font-size:13px; }.lx-table th { text-align:left; font-size:11px; color:var(--muted); font-weight:600; border-bottom:1px solid var(--border); padding:6px 8px; }.lx-table th[align="right"] { text-align:right; }.lx-table td { padding:8px; border-bottom:1px solid var(--border); vertical-align:middle; }.lx-table td[align="right"] { text-align:right; }.lx-empty { color:var(--muted); font-size:13px; padding:14px 4px; text-align:center; }`}</style>
  );
}
