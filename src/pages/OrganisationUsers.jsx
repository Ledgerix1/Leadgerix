import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, Plus, RefreshCw, ShieldCheck, UserRoundPlus, UserX, Users } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import {
  createOrganisationAccount,
  deactivateOrganisationAccount,
  getOrganisationAccounts,
  updateOrganisationAccount,
} from "../services/organisations";
import { accountCategoryForRole } from "../../supabase/functions/_shared/subscriptionPlans.js";

const emptyForm = { name: "", loginId: "", role: "USER", password: "" };
const PAGE_SIZE = 25;

export default function OrganisationUsers({ session, notify }) {
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [subscription, setSubscription] = useState(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const result = await getOrganisationAccounts({ search, role: roleFilter, status: statusFilter, page, limit: PAGE_SIZE });
      setUsers(result.users || []);
      setTotal(result.total || 0);
      setSubscription(result.subscription || null);
    } catch (error) {
      notify(error.message || "Unable to load organisation users.", "danger");
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [search, roleFilter, statusFilter, page]);

  const openCreate = () => {
    if (!subscription?.canCreateAccounts) return;
    setEditing(null);
    setForm({ ...emptyForm });
  };

  const categoryAvailable = (role) => {
    const category = accountCategoryForRole(role);
    if (!category || !subscription?.canCreateAccounts || !subscription.limits) return false;
    return Number(subscription.usage?.[category] || 0) < Number(subscription.limits[category] || 0);
  };

  const openEdit = (user) => {
    setEditing(user);
    setForm({ name: user.name, loginId: user.loginId, role: user.role, password: "" });
  };

  const save = async (event) => {
    event.preventDefault();
    if (!form) return;
    if (!editing && !categoryAvailable(form.role)) {
      notify(subscription?.overLimit
        ? "Current active account usage is above this subscription. Reduce active accounts or discuss a plan change with Leadgerix."
        : `No ${form.role === "MANAGER" ? "manager" : form.role === "VIEWER" ? "viewer" : "employee user"} seats remain in the current subscription.`, "danger");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateOrganisationAccount(editing.id, {
          name: form.name,
          loginId: form.loginId,
          role: form.role,
          ...(form.password ? { password: form.password } : {}),
        });
        notify(form.password ? "Organisation account and password updated." : "Organisation account updated.");
      } else {
        await createOrganisationAccount(form);
        notify("Account created. Share its temporary password through a secure channel.");
      }
      setForm(null);
      setEditing(null);
      await load();
    } catch (error) {
      notify(error.message || "Unable to save the organisation account.", "danger");
    } finally { setSaving(false); }
  };

  const changeStatus = async (user) => {
    const status = user.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    if (status === "INACTIVE" && !window.confirm(`Deactivate ${user.loginId}? Historical count and activity records will be retained.`)) return;
    try {
      await updateOrganisationAccount(user.id, { status });
      notify(`Account ${status === "ACTIVE" ? "activated" : "deactivated"}.`);
      await load();
    } catch (error) { notify(error.message || "Unable to update account status.", "danger"); }
  };

  const deactivate = async (user) => {
    if (!window.confirm(`Deactivate ${user.loginId}? Historical records will be retained.`)) return;
    try {
      await deactivateOrganisationAccount(user.id);
      notify("Account deactivated.");
      await load();
    } catch (error) { notify(error.message || "Unable to deactivate the account.", "danger"); }
  };

  const maxPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const seatCategories = [
    ["managers", "Managers"], ["users", "Employee users"], ["viewers", "Viewers"],
  ];
  const canCreateAny = subscription?.canCreateAccounts && [
    ...(session.isPrimaryManager ? ["MANAGER"] : []), "USER", "VIEWER",
  ].some(categoryAvailable);
  const statusUnavailable = subscription && !["ACTIVE", "TRIAL"].includes(subscription.status);
  return (
    <div style={{ display: "grid", gap: 16 }}>
      {subscription && <Panel title="Subscription and active account usage">
        <div className="subscription-overview">
          <div className="subscription-heading">
            <strong>{subscription.planName} subscription</strong>
            <span>Status: <b>{subscription.status}</b></span>
          </div>
          <div className="subscription-seat-grid">
            {seatCategories.map(([category, label]) => {
              const used = Number(subscription.usage?.[category] || 0);
              const limit = Number(subscription.limits?.[category] || 0);
              const remaining = Number(subscription.remaining?.[category] || 0);
              const percent = limit ? Math.min(100, (used / limit) * 100) : 0;
              const nearLimit = !subscription.overLimit && limit > 0 && remaining <= 1;
              return <div key={category} className={`subscription-seat ${subscription.overLimitCategories?.includes(category) ? "over-limit" : ""}`}>
                <div className="subscription-seat-top"><strong>{label}</strong><span>{used} / {limit}</span></div>
                <div className="subscription-progress" role="progressbar" aria-label={`${label} seats used`} aria-valuemin={0} aria-valuemax={limit || 1} aria-valuenow={Math.min(used, limit || 0)}>
                  <span style={{ width: `${percent}%` }} />
                </div>
                <small>{limit === 0 ? "Not included in this plan" : `${remaining} seat${remaining === 1 ? "" : "s"} remaining${nearLimit ? " · nearing the limit" : ""}`}</small>
              </div>;
            })}
          </div>
          {subscription.overLimit && <div className="subscription-warning over-limit" role="status">
            <ShieldCheck size={15} /><p>Active account usage is above the current limits for {subscription.overLimitCategories.join(", ")}. Existing accounts remain active; reduce usage or <a href="/contact?type=demo">discuss a plan change</a> to enable new accounts.</p>
          </div>}
          {!subscription.overLimit && statusUnavailable && <div className="subscription-warning" role="status">
            <ShieldCheck size={15} /><p>New accounts are unavailable while the subscription is {subscription.status.toLowerCase()}. Contact Leadgerix if you need help.</p>
          </div>}
          <p className="subscription-note">Only active organisation accounts use seats. The primary manager counts as a manager; the Leadgerix Admin is not an organisation account. Deactivated accounts do not consume seats. Pending invitations are not used by this account system.</p>
        </div>
      </Panel>}

      {form && <Panel title={editing ? `Edit ${editing.loginId}` : "Create an organisation account"}>
        <form onSubmit={save} className="org-form-grid">
          <Field label="Name"><input className="lx-input" value={form.name} maxLength={120} required onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></Field>
          <Field label="Login ID"><input className="lx-input" value={form.loginId} minLength={3} maxLength={60} pattern="[A-Za-z0-9._-]{3,60}" required onChange={(event) => setForm((current) => ({ ...current, loginId: event.target.value.toLowerCase() }))} /><small>Sign-in email is created by Leadgerix from this ID and the organisation code.</small></Field>
          <Field label="Role"><select className="lx-input" value={form.role} onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))}>
            {session.isPrimaryManager && <option value="MANAGER" disabled={!editing && !categoryAvailable("MANAGER")}>Secondary manager</option>}
            <option value="USER" disabled={!editing && !categoryAvailable("USER")}>Employee user</option><option value="VIEWER" disabled={!editing && !categoryAvailable("VIEWER")}>Viewer · read-only</option>
          </select></Field>
          {!editing && <Field label="Temporary password"><input className="lx-input" type="password" value={form.password} minLength={12} required autoComplete="new-password" onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} /><small>At least 12 characters. Share it with the account holder securely.</small></Field>}
          {editing && <Field label="New password (optional)"><input className="lx-input" type="password" value={form.password} minLength={12} autoComplete="new-password" onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} /><small>Leave blank to keep the current password. Use at least 12 characters.</small></Field>}
          {!editing && !categoryAvailable(form.role) && <p className="subscription-note" role="status">No seats remain for this role in the current plan.</p>}
          <div className="org-form-actions"><button className="lx-btn-primary" disabled={saving || (!editing && !categoryAvailable(form.role))}>{saving ? "Saving…" : editing ? "Save changes" : "Create account"}</button><button type="button" className="lx-chip" disabled={saving} onClick={() => { setForm(null); setEditing(null); }}>Cancel</button></div>
        </form>
      </Panel>}

      <Panel title={`Team access · ${total} accounts`} right={<div className="org-heading-actions"><button className="lx-btn-primary" disabled={!canCreateAny} onClick={openCreate}><Plus size={14} />Create account</button><button className="lx-icon-btn" onClick={load} aria-label="Refresh accounts"><RefreshCw size={14} /></button></div>}>
        <div className="user-filters">
          <input className="lx-input" placeholder="Search name or login ID…" value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} aria-label="Search organisation users" />
          <select className="lx-input" value={roleFilter} onChange={(event) => { setPage(1); setRoleFilter(event.target.value); }}><option value="">All roles</option><option value="MANAGER">Manager</option><option value="USER">Employee user</option><option value="VIEWER">Viewer</option></select>
          <select className="lx-input" value={statusFilter} onChange={(event) => { setPage(1); setStatusFilter(event.target.value); }}><option value="">All status</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select>
        </div>
        {users.some((user) => user.isPrimaryManager) && <p className="org-permission-note"><ShieldCheck size={15} /> The primary manager account is protected. Only the Leadgerix Admin can edit, deactivate, replace, or start recovery for this account.</p>}
        {loading ? <div className="lx-empty">Loading organisation accounts…</div> : users.length === 0 ? <div className="users-empty-state"><span className="backup-icon"><Users size={20} /></span><h3>{total ? "No matching accounts" : "No organisation accounts"}</h3><p>Create employee, viewer, or secondary manager access for this organisation.</p></div> : <div className="lx-table-wrap"><table className="lx-table responsive-cards"><thead><tr><th>Name</th><th>Login ID</th><th>Role</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>{users.map((user) => {
          const protectedAccount = user.isPrimaryManager;
          const canManageTarget = !protectedAccount && (session.isPrimaryManager || user.role !== "MANAGER");
          return <tr key={user.id}>
            <td data-label="Name"><strong>{user.name}</strong>{protectedAccount && <span className="primary-manager-badge"><ShieldCheck size={12} />Primary manager</span>}</td>
            <td data-label="Login ID">{user.loginId}</td><td data-label="Role"><span className="status-chip">{user.role === "USER" ? "EMPLOYEE" : user.role}</span></td>
            <td data-label="Status"><span className={`status-chip ${user.status !== "ACTIVE" ? "muted" : ""}`}>{user.status}</span></td>
            <td data-label="Created">{user.createdAt ? new Date(user.createdAt).toLocaleDateString("en-IN") : "—"}</td>
            <td data-label="Actions">{protectedAccount ? <span className="muted">Protected</span> : canManageTarget ? <div className="org-heading-actions"><button className="lx-icon-btn" title="Edit account" onClick={() => openEdit(user)}><Pencil size={13} /></button><button className="lx-icon-btn" title={user.status === "ACTIVE" ? "Deactivate account" : "Activate account"} onClick={() => changeStatus(user)}>{user.status === "ACTIVE" ? <UserX size={13} /> : <RefreshCw size={13} />}</button>{user.status === "ACTIVE" && <button className="lx-chip" onClick={() => deactivate(user)}>Deactivate</button>}</div> : <span className="muted">Managed by primary manager</span>}</td>
          </tr>;
        })}</tbody></table></div>}
        {maxPage > 1 && <div className="org-pagination"><span>Page {page} of {maxPage} · {total} accounts</span><div><button className="lx-icon-btn" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button><button className="lx-icon-btn" disabled={page >= maxPage} onClick={() => setPage((value) => value + 1)} aria-label="Next page"><ChevronRight size={16} /></button></div></div>}
      </Panel>

      {!session.isPrimaryManager && session.role === "MANAGER" && <Panel title="Account permission">
        <p className="org-permission-note"><UserRoundPlus size={16} /> Managers can manage employee and viewer accounts. Only the organisation's primary manager may create or edit secondary manager accounts.</p>
      </Panel>}
    </div>
  );
}

function Field({ label, children }) {
  return <label className="lx-label">{label}{children}</label>;
}
