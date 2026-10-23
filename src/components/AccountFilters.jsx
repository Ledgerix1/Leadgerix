import React from "react";
import { RefreshCw } from "lucide-react";

export const ACCOUNT_ROLE_FILTER_OPTIONS = [
  { value: "MANAGER", label: "Manager" },
  { value: "USER", label: "Employee user" },
  { value: "VIEWER", label: "Viewer" },
];

export default function AccountFilters({
  search,
  role,
  status,
  onSearchChange,
  onRoleChange,
  onStatusChange,
  onRefresh,
  onClear,
  roleOptions = ACCOUNT_ROLE_FILTER_OPTIONS,
  searchLabel = "Search organisation accounts",
  refreshLabel = "Refresh organisation accounts",
}) {
  const filtersActive = Boolean(search || role || status);
  return <div className="user-filters">
    <input className="lx-input" placeholder="Search name or login ID…" value={search} maxLength={120} aria-label={searchLabel} onChange={(event) => onSearchChange(event.target.value)} />
    <select className="lx-input" value={role} aria-label="Filter accounts by role" onChange={(event) => onRoleChange(event.target.value)}>
      <option value="">All roles</option>{roleOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
    </select>
    <select className="lx-input" value={status} aria-label="Filter accounts by status" onChange={(event) => onStatusChange(event.target.value)}>
      <option value="">All status</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>
    </select>
    <button type="button" className="lx-icon-btn" aria-label={refreshLabel} onClick={onRefresh}><RefreshCw size={14} /></button>
    {filtersActive && <button type="button" className="lx-chip" onClick={onClear}>Clear filters</button>}
  </div>;
}
