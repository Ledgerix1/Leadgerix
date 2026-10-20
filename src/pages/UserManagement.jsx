import React, { useEffect, useState } from "react";
import { Pencil, Plus, RefreshCw, ShieldOff, Trash2, Users } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { ROLES } from "../data/permissions";
import { createUser, deleteUser, getUsers, updateUser } from "../services/users";

const emptyForm = { name: "", loginId: "", password: "", role: "USER", status: "ACTIVE" };

function formatDate(value) {
  return value ? new Date(value).toLocaleString("en-IN") : "—";
}

function UserForm({ initial, onSave, onCancel, saving }) {
  const [form, setForm] = useState(initial ? { ...initial, password: "" } : emptyForm);
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <form onSubmit={(event) => { event.preventDefault(); onSave(form); }} style={{ display: "grid", gap: 10 }}>
      <label className="lx-label">Name<input className="lx-input" value={form.name} onChange={(event) => update("name", event.target.value)} required maxLength={120} /></label>
      <label className="lx-label">Login ID<input className="lx-input" value={form.loginId} onChange={(event) => update("loginId", event.target.value)} required pattern="[A-Za-z0-9._-]{3,60}" /></label>
      <label className="lx-label">{initial ? "New password (optional)" : "Password"}<input className="lx-input" type="password" value={form.password} onChange={(event) => update("password", event.target.value)} required={!initial} minLength={8} /></label>
      <label className="lx-label">Role<select className="lx-input" value={form.role} onChange={(event) => update("role", event.target.value)}>{ROLES.map((role) => <option key={role}>{role}</option>)}</select></label>
      {initial && <label className="lx-label">Status<select className="lx-input" value={form.status} onChange={(event) => update("status", event.target.value)}><option>ACTIVE</option><option>INACTIVE</option></select></label>}
      <div style={{ display: "flex", gap: 8 }}><button className="lx-btn-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save user"}</button><button className="lx-chip" type="button" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

export default function UserManagement({ session, notify }) {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadUsers = async () => {
    try { setUsers(await getUsers({ search, role, status })); } catch (error) { notify(error.message, "danger"); }
  };
  useEffect(() => { loadUsers(); }, [search, role, status]);

  const save = async (form) => {
    setSaving(true);
    try {
      const payload = editing && !form.password ? { ...form, password: undefined } : form;
      if (editing) await updateUser(editing.id, payload);
      else await createUser(payload);
      notify(editing ? "User updated." : "User created.");
      setEditing(null); setAdding(false); await loadUsers();
    } catch (error) { notify(error.message, "danger"); } finally { setSaving(false); }
  };
  const toggleStatus = async (user) => {
    if (user.id === session.id) return notify("You cannot disable your own account.", "danger");
    try { await updateUser(user.id, { status: user.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" }); notify("User status updated."); await loadUsers(); } catch (error) { notify(error.message, "danger"); }
  };
  const remove = async (user) => {
    if (user.id === session.id) return notify("You cannot delete your own account.", "danger");
    if (!window.confirm(`Deactivate ${user.loginId}?`)) return;
    try { await deleteUser(user.id); notify("User deactivated."); await loadUsers(); } catch (error) { notify(error.message, "danger"); }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {(adding || editing) && <Panel title={editing ? "Edit user" : "Create user"}><UserForm initial={editing} onSave={save} onCancel={() => { setAdding(false); setEditing(null); }} saving={saving} /></Panel>}
      <Panel title={`Team members · ${users.length} users`} right={<button className="lx-btn-primary" onClick={() => { setAdding(true); setEditing(null); }}><Plus size={15} /> Add user</button>}>
        <div className="user-filters">
          <input className="lx-input" placeholder="Search users…" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search users" />
          <select className="lx-input" value={role} onChange={(event) => setRole(event.target.value)}><option value="">All roles</option>{ROLES.map((item) => <option key={item}>{item}</option>)}</select>
          <select className="lx-input" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All status</option><option>ACTIVE</option><option>INACTIVE</option></select>
          <button className="lx-icon-btn" title="Refresh users" onClick={loadUsers}><RefreshCw size={14} /></button>
        </div>
        {users.length === 0 && !search && !role && !status ? (
          <div className="users-empty-state"><span className="backup-icon"><Users size={20} /></span><h3>No users yet</h3><p>Create the first account to invite your team to Leadgerix.</p><button className="lx-btn-primary" onClick={() => { setAdding(true); setEditing(null); }}><Plus size={15} /> Create the first user</button></div>
        ) : <div className="lx-table-wrap"><table className="lx-table responsive-cards"><thead><tr><th>Name</th><th>Login ID</th><th>Role</th><th>Status</th><th>Created</th><th>Updated</th><th>Actions</th></tr></thead><tbody>{users.length === 0 && <tr><td colSpan={7} className="lx-empty">No users match these filters.</td></tr>}{users.map((user) => <tr key={user.id}><td data-label="Name">{user.name}</td><td data-label="Login ID">{user.loginId}</td><td data-label="Role"><span className="status-chip">{user.role}</span></td><td data-label="Status"><span className={`status-chip ${user.status !== "ACTIVE" ? "muted" : ""}`}>{user.status}</span></td><td data-label="Created">{formatDate(user.createdAt)}</td><td data-label="Updated">{formatDate(user.updatedAt)}</td><td data-label="Actions"><div style={{ display: "flex", gap: 4 }}><button className="lx-icon-btn" title="Edit user" onClick={() => { setEditing(user); setAdding(false); }}><Pencil size={13} /></button><button className="lx-icon-btn" title="Activate or deactivate" onClick={() => toggleStatus(user)}>{user.status === "ACTIVE" ? <ShieldOff size={13} /> : <RefreshCw size={13} />}</button>{user.id !== session.id && <button className="lx-icon-btn danger" title="Deactivate user" onClick={() => remove(user)}><Trash2 size={13} /></button>}</div></td></tr>)}</tbody></table></div>}
      </Panel>
    </div>
  );
}
