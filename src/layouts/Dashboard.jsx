import React, { useState } from "react";
import {
  LayoutDashboard,
  ClipboardList,
  ListChecks,
  PackageSearch,
  MapPin,
  Search,
  DatabaseBackup,
  LogOut,
  Moon,
  Sun,
  Users,
  Menu,
  PanelLeftClose,
  X,
  MessageSquare,
  Mail,
} from "lucide-react";
import DashboardHome from "../pages/DashboardHome";
import Counting from "../pages/Counting";
import LiveSheet from "../pages/LiveSheet";
import PartMaster from "../pages/PartMaster";
import Locations from "../pages/Locations";
import SearchParts from "../pages/SearchParts";
import Backup from "../pages/Backup";
import UserManagement from "../pages/UserManagement";
import PublicRequests from "../pages/PublicRequests";
import { PERMISSIONS, hasPermission } from "../data/permissions";
import useScrollReveal from "../hooks/useScrollReveal";
import BrandLogo from "../components/BrandLogo";

const pageDetails = {
  DASHBOARD: ["Good to see you", "Your inventory audit, at a glance."],
  COUNTING: ["Record a count", "Log physical quantities by part and location."],
  LIVESHEET: ["Live sheet", "Review and manage the latest counting entries."],
  PARTMASTER: ["Part master", "Manage your catalog and unit pricing."],
  LOCATIONS: ["Locations", "Explore counted inventory, grouped by location."],
  SEARCH: ["Find a part", "Look up part details and its counting history."],
  BACKUP: ["Data & backup", "Keep your shared inventory safe and portable."],
  USERS: ["Team access", "Manage the people who work in Ledgerix."],
  PUBLIC_FEEDBACK: ["Complaints & feedback", "Review and manage the latest feedback and complaint tickets."],
  PUBLIC_ENQUIRIES: ["Enquiries", "Review and manage contact enquiries and support requests."],
};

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
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const can = (permission) => hasPermission(session.role, permission);
  const viewPermissions = {
    COUNTING: PERMISSIONS.COUNTING_CREATE,
    LIVESHEET: PERMISSIONS.LIVE_SHEET_VIEW,
    PARTMASTER: PERMISSIONS.PARTS_MANAGE,
    LOCATIONS: PERMISSIONS.LOCATIONS_VIEW,
    SEARCH: PERMISSIONS.SEARCH_VIEW,
    BACKUP: PERMISSIONS.BACKUP_EXPORT,
    USERS: PERMISSIONS.USERS_MANAGE,
    PUBLIC_FEEDBACK: PERMISSIONS.PUBLIC_REQUESTS_MANAGE,
    PUBLIC_ENQUIRIES: PERMISSIONS.PUBLIC_REQUESTS_MANAGE,
  };
  const unauthorizedView = viewPermissions[view] && !can(viewPermissions[view]);

  return (
    <div className={`app-shell ${themeName === "DARK" ? "dark" : ""}`} style={{
      "--bg": t.bg,
      "--panel": t.panel,
      "--border": t.border,
      "--text": t.text,
      "--muted": t.muted,
      "--accent": t.accent,
      "--primary": t.accent,
      "--primary-vivid": t.primaryVivid,
      "--primary-strong": t.primaryStrong,
      "--primary-ink": t.primaryInk,
      "--danger": t.danger,
      "--danger-color": t.danger,
      "--good": t.good,
      "--success-color": t.good,
    }}>
      <Sidebar view={view} setView={(nextView) => { setView(nextView); setMobileOpen(false); }}
        role={session.role} collapsed={collapsed} mobileOpen={mobileOpen} />
      {mobileOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <div className="lx-main">
        <TopBar
          session={session}
          themeName={themeName}
          setThemeName={setThemeName}
          onLogout={() => setSession(null)}
          view={view}
          onMenu={() => {
            if (window.matchMedia("(max-width: 760px)").matches) setMobileOpen((value) => !value);
            else setCollapsed((value) => !value);
          }}
          collapsed={collapsed}
          mobileOpen={mobileOpen}
        />
        <main className="lx-content">
          <div className={`page-heading ${view === "DASHBOARD" ? "dashboard-page-heading" : ""}`}>
            <div>
              <h1 className="page-title">{pageDetails[view]?.[0] || "Ledgerix workspace"}</h1>
              <p>{pageDetails[view]?.[1]}</p>
            </div>
            {view === "DASHBOARD" && <div className="dashboard-heading-tools">
              {can(PERMISSIONS.COUNTING_CREATE) && (
                <button className="lx-btn-primary" onClick={() => setView("COUNTING")}>
                  <ClipboardList size={15} /> Start a count
                </button>
              )}
              {can(PERMISSIONS.SEARCH_VIEW) && (
                <button className="lx-btn-secondary" onClick={() => setView("SEARCH")}>
                  <Search size={15} /> Find a part
                </button>
              )}
              <span className="live-indicator"><span /> Live inventory</span>
            </div>}
          </div>
          {unauthorizedView && <Unauthorized />}
          {!unauthorizedView && view === "DASHBOARD" && <DashboardHome parts={parts} records={records} />}
          {!unauthorizedView && view === "COUNTING" && <Counting parts={parts} records={records} onCreateRecord={onCreateRecord} notify={notify} />}
          {!unauthorizedView && view === "LIVESHEET" && (
            <LiveSheet records={records} onUpdateRecord={onUpdateRecord} onDeleteRecord={onDeleteRecord}
              role={session.role} canEdit={can(PERMISSIONS.LIVE_SHEET_EDIT)} notify={notify} />
          )}
          {!unauthorizedView && view === "PARTMASTER" && (
            <PartMaster parts={parts} onCreatePart={onCreatePart} onUpdatePart={onUpdatePart}
              onDeletePart={onDeletePart} onImportParts={onImportParts} role={session.role} notify={notify} />
          )}
          {!unauthorizedView && view === "LOCATIONS" && <Locations records={records} />}
          {!unauthorizedView && view === "SEARCH" && <SearchParts parts={parts} records={records} />}
          {!unauthorizedView && view === "BACKUP" && can(PERMISSIONS.BACKUP_EXPORT) && (
            <Backup parts={parts} records={records} onRestoreBackup={onRestoreBackup}
              canRestore={session.role === "ADMIN"} notify={notify} />
          )}
          {!unauthorizedView && view === "USERS" && can(PERMISSIONS.USERS_MANAGE) && (
            <UserManagement session={session} notify={notify} />
          )}
          {!unauthorizedView && view === "PUBLIC_FEEDBACK" && can(PERMISSIONS.PUBLIC_REQUESTS_MANAGE) && (
            <PublicRequests group="complaints-feedback" notify={notify} />
          )}
          {!unauthorizedView && view === "PUBLIC_ENQUIRIES" && can(PERMISSIONS.PUBLIC_REQUESTS_MANAGE) && (
            <PublicRequests group="enquiries" notify={notify} />
          )}
        </main>
      </div>
      {toast && <Toast toast={toast} />}
    </div>
  );
}

function Unauthorized() {
  return <div className="lx-empty">You are not authorized to access this section.</div>;
}

function Sidebar({ view, setView, role, collapsed, mobileOpen }) {
  const items = [
    { id: "DASHBOARD", label: "Dashboard", icon: LayoutDashboard },
    { id: "COUNTING", label: "Start counting", icon: ClipboardList, permission: PERMISSIONS.COUNTING_CREATE },
    { id: "LIVESHEET", label: "Live sheet", icon: ListChecks, permission: PERMISSIONS.LIVE_SHEET_VIEW },
    { id: "PARTMASTER", label: "Part master", icon: PackageSearch, permission: PERMISSIONS.PARTS_MANAGE },
    { id: "LOCATIONS", label: "Locations", icon: MapPin, permission: PERMISSIONS.LOCATIONS_VIEW },
    { id: "SEARCH", label: "Search part", icon: Search, permission: PERMISSIONS.SEARCH_VIEW },
    { id: "BACKUP", label: "Backup", icon: DatabaseBackup, permission: PERMISSIONS.BACKUP_EXPORT },
    { id: "PUBLIC_FEEDBACK", label: "Complaints & feedback", icon: MessageSquare, permission: PERMISSIONS.PUBLIC_REQUESTS_MANAGE },
    { id: "PUBLIC_ENQUIRIES", label: "Enquiries", icon: Mail, permission: PERMISSIONS.PUBLIC_REQUESTS_MANAGE },
    { id: "USERS", label: "User management", icon: Users, permission: PERMISSIONS.USERS_MANAGE },
  ];
  return (
    <aside className={`lx-sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}>
      <button className="lx-brand" onClick={() => setView("DASHBOARD")} aria-label="Ledgerix dashboard">
        <span className="lx-brand-mark"><BrandLogo variant="compact" alt="" width={44} height={44} /></span>
        <span className="lx-brand-name">Ledgerix<small>INVENTORY AUDIT</small></span>
      </button>
      <div className="nav-section-label">WORKSPACE</div>
      <nav className="lx-nav" aria-label="Main navigation">
        {items.filter((item) => hasPermission(role, item.permission) || !item.permission).map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setView(id)} className={`lx-nav-item ${view === id ? "active" : ""}`}
            title={collapsed ? label : undefined} aria-current={view === id ? "page" : undefined}>
            <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-footer"><span className="sidebar-footer-mark"><BrandLogo variant="mark" alt="" width={25} height={25} /></span><span>Spare parts, accounted for.</span></div>
    </aside>
  );
}

function TopBar({ session, themeName, setThemeName, onLogout, view, onMenu, collapsed, mobileOpen }) {
  const titles = {
    DASHBOARD: "Overview", COUNTING: "New count", LIVESHEET: "Counting activity",
    PARTMASTER: "Catalog", LOCATIONS: "By location", SEARCH: "Part lookup",
    BACKUP: "Backup", USERS: "Team",
    PUBLIC_FEEDBACK: "Complaints & feedback", PUBLIC_ENQUIRIES: "Enquiries",
  };
  const initials = (session.name || session.loginId || "U").trim().slice(0, 1).toUpperCase();
  return (
    <header className="lx-topbar">
      <div className="topbar-left">
        <button className="lx-icon-btn nav-toggle" onClick={onMenu} aria-label={mobileOpen ? "Close navigation" : collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          <span className="desktop-toggle">{collapsed ? <Menu size={18} /> : <PanelLeftClose size={18} />}</span>
          <span className="mobile-toggle">{mobileOpen ? <X size={18} /> : <Menu size={18} />}</span>
        </button>
        <span className="breadcrumb">Workspace <span>/</span> <strong>{titles[view]}</strong></span>
      </div>
      <div className="topbar-right">
        <button className="lx-icon-btn theme-toggle" title={`Switch to ${themeName === "LIGHT" ? "dark" : "light"} mode`} aria-label={`Switch to ${themeName === "LIGHT" ? "dark" : "light"} mode`} aria-pressed={themeName === "DARK"}
          onClick={() => setThemeName(themeName === "LIGHT" ? "DARK" : "LIGHT")}>
          {themeName === "LIGHT" ? <Moon size={16} /> : <Sun size={16} />}
        </button>
        <span className="topbar-divider" />
        <div className="user-summary">
          <span className="user-avatar">{initials}</span>
          <span className="user-meta"><strong>{session.name || session.loginId}</strong><small>{session.role}</small></span>
        </div>
        <button onClick={onLogout} className="lx-icon-btn logout-btn" title="Log out" aria-label="Log out"><LogOut size={16} /></button>
      </div>
    </header>
  );
}

export function Panel({ title, children, right, className = "" }) {
  const revealRef = useScrollReveal();
  return (
    <section ref={revealRef} className={`lx-panel scroll-reveal ${className}`}>
      {(title || right) && <div className="lx-panel-heading">{title && <h2>{title}</h2>}{right}</div>}
      {children}
    </section>
  );
}

function Toast({ toast }) {
  const danger = toast.kind === "danger";
  return (
    <div className={`lx-toast ${danger ? "danger" : ""}`} role={danger ? "alert" : "status"} aria-live={danger ? "assertive" : "polite"}>
      <span className="toast-mark">{danger ? "!" : "✓"}</span>{toast.msg}
    </div>
  );
}

export function GlobalStyle() {
  return null;
}
