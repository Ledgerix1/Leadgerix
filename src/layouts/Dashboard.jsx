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
  Building2,
  Activity,
  CircleUserRound,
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
import OrganisationManagement from "../pages/OrganisationManagement";
import { PERMISSIONS, hasPermission } from "../data/permissions";
import useScrollReveal from "../hooks/useScrollReveal";
import BrandLogo from "../components/BrandLogo";
import NotificationBell from "../components/NotificationBell";

const pageDetails = {
  DASHBOARD: ["Good to see you", "Your inventory audit, at a glance."],
  COUNTING: ["Record a count", "Log physical quantities by part and location."],
  LIVESHEET: ["Live sheet", "Review and manage the latest counting entries."],
  PARTMASTER: ["Part master", "Manage your catalog and unit pricing."],
  LOCATIONS: ["Locations", "Explore counted inventory, grouped by location."],
  SEARCH: ["Find a part", "Look up part details and its counting history."],
  BACKUP: ["Data & backup", "Keep your shared inventory safe and portable."],
  USERS: ["Team access", "Manage the people who work in Leadgerix."],
  PUBLIC_FEEDBACK: ["Complaints & feedback", "Review and manage the latest feedback and complaint tickets."],
  PUBLIC_ENQUIRIES: ["Enquiries", "Review and manage contact enquiries and support requests."],
  ORGANISATIONS: ["Organisations", "Manage tenant accounts and provisioning for Leadgerix."],
  PLATFORM_ACTIVITY: ["Activity monitoring", "Review authorised activity across Leadgerix organisations."],
  ORGANISATION_USERS: ["Organisation users", "Manage eligible accounts in your organisation."],
  ORGANISATION_ACTIVITY: ["Organisation activity", "Review activity recorded in your organisation."],
  ORGANISATION_PROFILE: ["Organisation profile", "Manage your organisation's display information."],
  MY_PROFILE: ["My Profile", "View and update your personal account details."],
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
  renderAdminRoute,
  renderOrganisationRoute,
  renderMyProfile,
  organisationId,
  onNavigate,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const can = (permission) => hasPermission(session.role, permission);
  const canManageOrganisationUsers = Boolean(session.isPrimaryManager || session.role === "ADMIN");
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
    ORGANISATIONS: PERMISSIONS.ORGANISATIONS_MANAGE,
    PLATFORM_ACTIVITY: PERMISSIONS.ORGANISATIONS_MANAGE,
  };
  const unauthorizedView = view === "PLATFORM_ACTIVITY"
    ? session.role !== "PLATFORM_ADMIN"
    : view === "ORGANISATION_USERS"
      ? !canManageOrganisationUsers || session.role === "PLATFORM_ADMIN"
      : view === "ORGANISATION_ACTIVITY"
        ? !canManageOrganisationUsers || session.role === "PLATFORM_ADMIN"
      : view === "ORGANISATION_PROFILE"
        ? !canManageOrganisationUsers || session.role === "PLATFORM_ADMIN"
        : viewPermissions[view] && !can(viewPermissions[view]);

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
        role={session.role} canManageOrganisationUsers={canManageOrganisationUsers} collapsed={collapsed} mobileOpen={mobileOpen} />
      {mobileOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <div className="lx-main">
        <TopBar
          session={session}
          onNavigate={onNavigate}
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
              <h1 className="page-title">{pageDetails[view]?.[0] || "Leadgerix workspace"}</h1>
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
          {!unauthorizedView && view === "ORGANISATIONS" && can(PERMISSIONS.ORGANISATIONS_MANAGE) && (
            <OrganisationManagement notify={notify} organisationId={organisationId} onNavigate={onNavigate} />
          )}
          {!unauthorizedView && view === "PLATFORM_ACTIVITY" && renderAdminRoute}
          {!unauthorizedView && ["ORGANISATION_USERS", "ORGANISATION_ACTIVITY", "ORGANISATION_PROFILE"].includes(view) && renderOrganisationRoute}
          {!unauthorizedView && view === "MY_PROFILE" && renderMyProfile}
        </main>
      </div>
      {toast && <Toast toast={toast} />}
    </div>
  );
}

function Unauthorized() {
  return <div className="lx-empty">You are not authorized to access this section.</div>;
}

function Sidebar({ view, setView, role, canManageOrganisationUsers, collapsed, mobileOpen }) {
  const items = [
    { id: "DASHBOARD", label: "Dashboard", icon: LayoutDashboard },
    { id: "MY_PROFILE", label: "My Profile", icon: CircleUserRound },
    { id: "COUNTING", label: "Start counting", icon: ClipboardList, permission: PERMISSIONS.COUNTING_CREATE },
    { id: "LIVESHEET", label: "Live sheet", icon: ListChecks, permission: PERMISSIONS.LIVE_SHEET_VIEW },
    { id: "PARTMASTER", label: "Part master", icon: PackageSearch, permission: PERMISSIONS.PARTS_MANAGE },
    { id: "LOCATIONS", label: "Locations", icon: MapPin, permission: PERMISSIONS.LOCATIONS_VIEW },
    { id: "SEARCH", label: "Search part", icon: Search, permission: PERMISSIONS.SEARCH_VIEW },
    { id: "BACKUP", label: "Backup", icon: DatabaseBackup, permission: PERMISSIONS.BACKUP_EXPORT },
    { id: "PUBLIC_FEEDBACK", label: "Complaints & feedback", icon: MessageSquare, permission: PERMISSIONS.PUBLIC_REQUESTS_MANAGE },
    { id: "PUBLIC_ENQUIRIES", label: "Enquiries", icon: Mail, permission: PERMISSIONS.PUBLIC_REQUESTS_MANAGE },
    { id: "USERS", label: "Leadgerix management", icon: Users, permission: PERMISSIONS.USERS_MANAGE },
    { id: "ORGANISATIONS", label: "Organisations", icon: Building2, permission: PERMISSIONS.ORGANISATIONS_MANAGE },
    { id: "PLATFORM_ACTIVITY", label: "Activity monitoring", icon: Activity, permission: PERMISSIONS.ORGANISATIONS_MANAGE },
    { id: "ORGANISATION_USERS", label: "User management", icon: Users },
    { id: "ORGANISATION_ACTIVITY", label: "Activity log", icon: Activity },
    { id: "ORGANISATION_PROFILE", label: "Organisation profile", icon: Building2 },
  ];
  return (
    <aside className={`lx-sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}>
      <button className="lx-brand" onClick={() => setView("DASHBOARD")} aria-label="Leadgerix dashboard">
        <span className="lx-brand-mark"><BrandLogo variant="compact" alt="" width={44} height={44} /></span>
        <span className="lx-brand-name">Leadgerix<small>INVENTORY AUDIT</small></span>
      </button>
      <div className="nav-section-label">WORKSPACE</div>
      <nav className="lx-nav" aria-label="Main navigation">
        {items.filter((item) => ["ORGANISATION_USERS", "ORGANISATION_ACTIVITY", "ORGANISATION_PROFILE"].includes(item.id)
          ? canManageOrganisationUsers && role !== "PLATFORM_ADMIN"
          : hasPermission(role, item.permission) || !item.permission)
          .filter((item) => role !== "PLATFORM_ADMIN" || ["MY_PROFILE", "ORGANISATIONS", "PLATFORM_ACTIVITY", "PUBLIC_FEEDBACK", "PUBLIC_ENQUIRIES"].includes(item.id))
          .map(({ id, label, icon: Icon }) => (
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

function TopBar({ session, themeName, setThemeName, onLogout, view, onMenu, collapsed, mobileOpen, onNavigate }) {
  const titles = {
    DASHBOARD: "Overview", COUNTING: "New count", LIVESHEET: "Counting activity",
    PARTMASTER: "Catalog", LOCATIONS: "By location", SEARCH: "Part lookup",
    BACKUP: "Backup", USERS: "Team",
    PUBLIC_FEEDBACK: "Complaints & feedback", PUBLIC_ENQUIRIES: "Enquiries",
    ORGANISATIONS: "Organisation administration",
    PLATFORM_ACTIVITY: "Activity monitoring",
    ORGANISATION_USERS: "Organisation users",
    ORGANISATION_ACTIVITY: "Organisation activity",
    ORGANISATION_PROFILE: "Organisation profile",
    MY_PROFILE: "My Profile",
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
        <NotificationBell session={session} onNavigate={onNavigate} />
        <button className="lx-icon-btn theme-toggle" title={`Switch to ${themeName === "LIGHT" ? "dark" : "light"} mode`} aria-label={`Switch to ${themeName === "LIGHT" ? "dark" : "light"} mode`} aria-pressed={themeName === "DARK"}
          onClick={() => setThemeName(themeName === "LIGHT" ? "DARK" : "LIGHT")}>
          {themeName === "LIGHT" ? <Moon size={16} /> : <Sun size={16} />}
        </button>
        <span className="topbar-divider" />
        <button className="user-profile-link" onClick={() => onNavigate("/profile")} aria-label="My Profile" title="My Profile">
          <span className="user-summary">
            <span className="user-avatar">{session.profilePictureUrl
              ? <img src={session.profilePictureUrl} alt="" />
              : initials}</span>
            <span className="user-meta"><strong>{session.name || session.loginId}</strong><small>{session.role === "PLATFORM_ADMIN" ? "Platform administrator" : session.isPrimaryManager ? "Primary organisation manager" : session.role}</small></span>
          </span>
        </button>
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
