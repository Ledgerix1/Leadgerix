import React from "react";

export default function AccountEditor({
  account,
  onChange,
  onSubmit,
  onCancel,
  editing = false,
  saving = false,
  title = "",
  roleOptions = [],
  passwordMode = "none",
  submitLabel,
  submitDisabled = false,
  scopeNote = "",
  className = "org-account-form",
  loginIdNote = "Use 3–60 letters, numbers, dots, underscores, or hyphens.",
}) {
  const update = (field, value) => onChange((current) => ({ ...current, [field]: value }));
  const roles = roleOptions.map((option) => typeof option === "string"
    ? { value: option, label: option, disabled: false }
    : option);
  const passwordRequired = passwordMode === "required" && !editing;
  const showPassword = passwordMode !== "none";

  return <form onSubmit={onSubmit} className={className}>
    {title && <div className="org-form-divider">{title}</div>}
    <Field label="Name"><input className="lx-input" value={account.name} maxLength={120} required onChange={(event) => update("name", event.target.value)} /></Field>
    <Field label="Login ID"><input className="lx-input" value={account.loginId} minLength={3} maxLength={60} pattern="[A-Za-z0-9._-]{3,60}" required onChange={(event) => update("loginId", event.target.value.toLowerCase())} /><small>{loginIdNote}</small></Field>
    <Field label="Role"><select className="lx-input" value={account.role} onChange={(event) => update("role", event.target.value)}>
      {roles.map(({ value, label, disabled }) => <option key={value} value={value} disabled={disabled}>{label}</option>)}
    </select></Field>
    {showPassword && <Field label={editing ? "New password (optional)" : "Temporary password"}>
      <input className="lx-input" type="password" value={account.password || ""} minLength={12} required={passwordRequired} autoComplete="new-password" onChange={(event) => update("password", event.target.value)} />
      <small>{editing ? "Leave blank to keep the current password. Use at least 12 characters." : "At least 12 characters. Share it with the account holder securely."}</small>
    </Field>}
    {scopeNote && <p className="org-access-note org-form-wide">{scopeNote}</p>}
    <div className="org-form-actions">
      <button className="lx-btn-primary" disabled={saving || submitDisabled}>{saving ? "Saving…" : submitLabel || (editing ? "Save changes" : "Create account")}</button>
      {onCancel && <button className="lx-chip" type="button" disabled={saving} onClick={onCancel}>Cancel</button>}
    </div>
  </form>;
}

function Field({ label, children }) {
  return <label className="lx-label">{label}{children}</label>;
}
