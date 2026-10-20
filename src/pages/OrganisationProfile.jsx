import React, { useEffect, useState } from "react";
import { Building2, Image, Save, Trash2, Upload } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import {
  getOrganisationProfile,
  removeOrganisationLogo,
  updateOrganisationProfile,
  uploadOrganisationLogo,
} from "../services/organisations";

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp"]);

function Field({ label, children, note }) {
  return <label className="lx-label">{label}{children}{note && <small>{note}</small>}</label>;
}

export default function OrganisationProfile({ session, notify }) {
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [logoFile, setLogoFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const result = await getOrganisationProfile();
      setProfile(result);
      setForm({
        name: result.name || "", description: result.description || "",
        contactPerson: result.contactPerson || "", contactEmail: result.contactEmail || "",
        contactPhone: result.contactPhone || "",
      });
    } catch (error) {
      notify(error.message || "Unable to load the organisation profile.", "danger");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => () => { if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const saveProfile = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await updateOrganisationProfile(form);
      setProfile((current) => ({ ...current, ...result }));
      setForm((current) => ({ ...current, ...result }));
      notify("Organisation profile saved.");
    } catch (error) {
      notify(error.message || "Unable to save the organisation profile.", "danger");
    } finally { setSaving(false); }
  };

  const chooseLogo = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!allowedTypes.has(file.type)) {
      event.target.value = "";
      return notify("Choose a PNG, JPEG, or WebP image.", "danger");
    }
    if (file.size > MAX_LOGO_BYTES) {
      event.target.value = "";
      return notify("Logo files must be no larger than 2 MiB.", "danger");
    }
    setLogoFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const uploadLogo = async () => {
    if (!logoFile) return;
    setSaving(true);
    try {
      const logoUrl = await uploadOrganisationLogo(logoFile);
      setProfile((current) => ({ ...current, logoUrl }));
      setLogoFile(null);
      setPreviewUrl("");
      notify("Organisation logo updated.");
      await load();
    } catch (error) {
      notify(error.message || "Unable to upload the organisation logo.", "danger");
    } finally { setSaving(false); }
  };

  const deleteLogo = async () => {
    if (!window.confirm("Remove the organisation logo?")) return;
    setSaving(true);
    try {
      await removeOrganisationLogo();
      setProfile((current) => ({ ...current, logoUrl: null }));
      notify("Organisation logo removed.");
    } catch (error) {
      notify(error.message || "Unable to remove the organisation logo.", "danger");
    } finally { setSaving(false); }
  };

  if (loading) return <Panel title="Organisation profile"><div className="lx-empty">Loading organisation details…</div></Panel>;
  if (!profile || !form) return <Panel title="Organisation profile"><div className="lx-empty" role="alert">Organisation profile is unavailable.</div></Panel>;

  const canEdit = Boolean(session.isPrimaryManager || session.role === "MANAGER");
  const shownLogo = previewUrl || profile.logoUrl;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Panel title="Organisation profile">
        <form onSubmit={saveProfile} className="org-form-grid">
          <Field label="Display name"><input className="lx-input" value={form.name} required minLength={2} maxLength={160} disabled={!canEdit || saving} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></Field>
          <Field label="Organisation code" note="This stable code is used for sign-in and does not change with the display name."><input className="lx-input" value={profile.slug} readOnly /></Field>
          <Field label="Description"><textarea className="lx-input" rows={4} maxLength={4000} value={form.description} disabled={!canEdit || saving} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></Field>
          <Field label="Contact person"><input className="lx-input" value={form.contactPerson} maxLength={120} disabled={!canEdit || saving} onChange={(event) => setForm((current) => ({ ...current, contactPerson: event.target.value }))} /></Field>
          <Field label="Business contact email"><input className="lx-input" type="email" value={form.contactEmail} maxLength={254} disabled={!canEdit || saving} onChange={(event) => setForm((current) => ({ ...current, contactEmail: event.target.value }))} /></Field>
          <Field label="Business contact phone"><input className="lx-input" value={form.contactPhone} maxLength={40} disabled={!canEdit || saving} onChange={(event) => setForm((current) => ({ ...current, contactPhone: event.target.value }))} /></Field>
          {canEdit && <div className="org-form-actions"><button className="lx-btn-primary" disabled={saving}><Save size={14} />{saving ? "Saving…" : "Save profile"}</button></div>}
        </form>
      </Panel>

      <Panel title="Organisation logo" right={<span className="status-chip">Maximum 2 MiB</span>}>
        <div className="org-logo-panel">
          <div className="org-logo-preview" aria-label="Logo preview">{shownLogo ? <img src={shownLogo} alt={`${profile.name} logo preview`} /> : <Building2 size={34} />}</div>
          <div className="org-logo-controls">
            <p>PNG, JPEG, and WebP are supported. The file is checked by the server before it is stored privately.</p>
            {canEdit && <>
              <label className="lx-btn-secondary org-logo-file"><Image size={14} />Choose image
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseLogo} disabled={saving} />
              </label>
              {logoFile && <div className="org-logo-selected">{logoFile.name} · {(logoFile.size / 1024).toFixed(0)} KiB</div>}
              {logoFile && <button className="lx-btn-primary" onClick={uploadLogo} disabled={saving}><Upload size={14} />{saving ? "Uploading…" : "Upload logo"}</button>}
              {profile.logoUrl && !logoFile && <button className="lx-chip" onClick={deleteLogo} disabled={saving}><Trash2 size={14} />Remove logo</button>}
            </>}
          </div>
        </div>
      </Panel>

      <Panel title="Legal and contract information" right={<span className="status-chip muted">Managed by Leadgerix</span>}>
        <div className="org-readonly-grid">
          <Readonly label="GST number" value={profile.gstNumber} />
          <Readonly label="Legal name" value={profile.legalName} />
          <Readonly label="Registered address" value={profile.registeredAddress} />
          <Readonly label="Billing address" value={profile.billingAddress} />
          <Readonly label="Contract number" value={profile.contractNumber} />
          <Readonly label="Contract status" value={profile.contractStatus} />
          <Readonly label="Contract dates" value={[profile.contractStartDate, profile.contractEndDate].filter(Boolean).join(" – ")} />
        </div>
      </Panel>
    </div>
  );
}

function Readonly({ label, value }) {
  return <div className="org-readonly-field"><small>{label}</small><strong>{value || "Not provided"}</strong></div>;
}
