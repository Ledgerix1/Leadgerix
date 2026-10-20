import React, { useEffect, useMemo, useState } from "react";
import { Image, Pencil, Save, Trash2, Upload, UserRound, X } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { getMyProfile, removeMyProfilePicture, updateMyProfile, uploadMyProfilePicture } from "../services/profile";

const MAX_PICTURE_BYTES = 2 * 1024 * 1024;
const ALLOWED_PICTURE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const ROLE_LABELS = {
  PLATFORM_ADMIN: "Leadgerix platform administrator",
  ADMIN: "Organisation administrator",
  MANAGER: "Organisation manager",
  USER: "Regular user",
  VIEWER: "Viewer",
};

function Field({ label, children, error, note }) {
  return <label className="lx-label profile-field">{label}{children}
    {error && <small className="profile-field-error">{error}</small>}
    {!error && note && <small>{note}</small>}
  </label>;
}

function profileForm(profile) {
  return {
    name: profile.name || "",
    loginId: profile.loginId || "",
    phoneNumber: profile.phoneNumber || "",
    address: profile.address || "",
    designation: profile.designation || "",
  };
}

function formatDate(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleDateString("en-IN", { year: "numeric", month: "long", day: "numeric" });
}

export default function MyProfile({ session, onSessionUpdate, notify }) {
  const [profile, setProfile] = useState(session);
  const [form, setForm] = useState(profileForm(session));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [pictureFile, setPictureFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [removePicture, setRemovePicture] = useState(false);
  const [pictureError, setPictureError] = useState("");

  useEffect(() => {
    let active = true;
    getMyProfile()
      .then((result) => {
        if (!active) return;
        setProfile(result);
        setForm(profileForm(result));
        onSessionUpdate(result);
        setLoadError("");
      })
      .catch((error) => { if (active) setLoadError(error.message || "Unable to load your profile."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [onSessionUpdate]);

  useEffect(() => () => { if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const avatarInitial = useMemo(() => (profile?.name || profile?.loginId || "U").trim().slice(0, 1).toUpperCase(), [profile?.name, profile?.loginId]);

  const beginEditing = () => {
    setForm(profileForm(profile));
    setFieldErrors({});
    setPictureError("");
    setPictureFile(null);
    setPreviewUrl("");
    setRemovePicture(false);
    setEditing(true);
  };

  const cancelEditing = () => {
    setForm(profileForm(profile));
    setFieldErrors({});
    setPictureError("");
    setPictureFile(null);
    setPreviewUrl("");
    setRemovePicture(false);
    setEditing(false);
  };

  const choosePicture = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    if (!ALLOWED_PICTURE_TYPES.has(file.type)) {
      setPictureError("Choose a PNG, JPEG, or WebP image.");
      return;
    }
    if (file.size > MAX_PICTURE_BYTES) {
      setPictureError("Profile pictures must be no larger than 2 MiB.");
      return;
    }
    setPictureError("");
    setPictureFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setRemovePicture(false);
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFieldErrors({});
    setPictureError("");
    let latest = profile;
    try {
      const changes = { ...form };
      if (!profile.canChangeLoginId) delete changes.loginId;
      const changed = Object.keys(changes).some((key) => changes[key] !== String(profile[key] || ""));
      if (changed) {
        try {
          latest = await updateMyProfile(changes);
          setProfile(latest);
          setForm(profileForm(latest));
          onSessionUpdate(latest);
        } catch (error) {
          if (error.details?.fieldErrors) setFieldErrors(error.details.fieldErrors);
          else setFieldErrors({ form: error.message || "Unable to save your profile." });
          return;
        }
      }

      if (pictureFile) {
        try {
          const profilePictureUrl = await uploadMyProfilePicture(pictureFile);
          latest = { ...latest, profilePictureUrl };
          setProfile(latest);
          onSessionUpdate(latest);
          setPictureFile(null);
          setPreviewUrl("");
        } catch (error) {
          setPictureError(error.message || "Unable to save your profile picture.");
          return;
        }
      } else if (removePicture && profile.profilePictureUrl) {
        try {
          await removeMyProfilePicture();
          latest = { ...latest, profilePictureUrl: null };
          setProfile(latest);
          onSessionUpdate(latest);
          setRemovePicture(false);
        } catch (error) {
          setPictureError(error.message || "Unable to remove your profile picture.");
          return;
        }
      }

      setEditing(false);
      notify("Profile saved.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Panel title="My Profile"><div className="lx-empty">Loading your profile…</div></Panel>;
  if (!profile || loadError) return <Panel title="My Profile"><div className="lx-empty" role="alert">{loadError || "Your profile is unavailable."}</div></Panel>;

  const shownPicture = previewUrl || (removePicture ? "" : profile.profilePictureUrl);
  const setValue = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const clearSelectedPicture = () => {
    setPictureFile(null);
    setPreviewUrl("");
    setPictureError("");
  };

  return (
    <div className="profile-page">
      <Panel title="My Profile" right={!editing && <button className="lx-btn-secondary" onClick={beginEditing}><Pencil size={14} />Edit Profile</button>}>
        <form onSubmit={saveProfile}>
          <div className="profile-identity">
            <div className="profile-avatar-large" aria-label="Profile picture preview">
              {shownPicture ? <img src={shownPicture} alt="" /> : profile.name ? <span>{avatarInitial}</span> : <UserRound size={34} />}
            </div>
            <div className="profile-identity-copy">
              <h2>{profile.name || profile.loginId || "Leadgerix user"}</h2>
              <p>{ROLE_LABELS[profile.role] || profile.role}</p>
              {editing && <div className="profile-picture-controls">
                <label className="lx-btn-secondary profile-picture-file"><Image size={14} />Choose picture
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={choosePicture} disabled={saving} />
                </label>
                {pictureFile && <button type="button" className="lx-chip" onClick={clearSelectedPicture} disabled={saving}><X size={13} />Clear selection</button>}
                {profile.profilePictureUrl && !pictureFile && (removePicture
                  ? <button type="button" className="lx-chip" onClick={() => setRemovePicture(false)} disabled={saving}>Keep current picture</button>
                  : <button type="button" className="lx-chip" onClick={() => setRemovePicture(true)} disabled={saving}><Trash2 size={13} />Remove picture</button>)}
              </div>}
              {editing && <small className="profile-picture-note">PNG, JPEG, or WebP · maximum 2 MiB</small>}
              {pictureFile && <small className="profile-picture-note">Selected: {pictureFile.name} · {(pictureFile.size / 1024).toFixed(0)} KiB</small>}
              {pictureError && <small className="profile-field-error" role="alert">{pictureError}</small>}
            </div>
          </div>

          {fieldErrors.form && <p className="profile-form-error" role="alert">{fieldErrors.form}</p>}
          <div className="profile-details-grid">
            <Field label="Full name" error={fieldErrors.name}>
              {editing ? <input className="lx-input" value={form.name} maxLength={120} required autoComplete="name" onChange={(event) => setValue("name", event.target.value)} /> : <strong>{profile.name || "Not provided"}</strong>}
            </Field>
            <Field label="Username" note={profile.canChangeLoginId
              ? "Changing your username updates the login identity for this organisation."
              : profile.isPrimaryManager
                ? "The primary manager login ID is protected from self-service changes and managed separately from the organisation code."
                : "This sign-in ID is managed by the platform authentication setup."} error={fieldErrors.loginId}>
              {editing && profile.canChangeLoginId
                ? <input className="lx-input" value={form.loginId} minLength={3} maxLength={60} pattern="[a-z0-9._-]{3,60}" required autoComplete="username" onChange={(event) => setValue("loginId", event.target.value.trim().toLowerCase())} />
                : <input className="lx-input" value={profile.loginId || "Not applicable"} readOnly />}
            </Field>
            <Field label="Email address" note={profile.emailNote || "Authentication uses your username. Organisation contact email is managed separately."}>
              <input className="lx-input" value={profile.email || "Not stored for this account"} readOnly />
            </Field>
            <Field label="Phone number" error={fieldErrors.phoneNumber}>
              {editing ? <input className="lx-input" type="tel" value={form.phoneNumber} maxLength={40} autoComplete="tel" onChange={(event) => setValue("phoneNumber", event.target.value)} /> : <strong>{profile.phoneNumber || "Not provided"}</strong>}
            </Field>
            <Field label="Designation / job title" error={fieldErrors.designation}>
              {editing ? <input className="lx-input" value={form.designation} maxLength={120} autoComplete="organization-title" onChange={(event) => setValue("designation", event.target.value)} /> : <strong>{profile.designation || "Not provided"}</strong>}
            </Field>
            <Field label="Address" error={fieldErrors.address}>
              {editing ? <textarea className="lx-input" rows={3} maxLength={1000} autoComplete="street-address" value={form.address} onChange={(event) => setValue("address", event.target.value)} /> : <strong>{profile.address || "Not provided"}</strong>}
            </Field>
            <Field label="Role"><strong>{ROLE_LABELS[profile.role] || profile.role}</strong></Field>
            <Field label="Account created"><strong>{formatDate(profile.createdAt)}</strong></Field>
            {profile.organisation && <Field label="Organisation"><strong>{profile.organisation.name}</strong><small>{profile.organisation.slug}</small></Field>}
          </div>
          {editing && <div className="profile-form-actions">
            <button className="lx-btn-primary" disabled={saving}><Save size={14} />{saving ? "Saving…" : "Save changes"}</button>
            <button type="button" className="lx-chip" onClick={cancelEditing} disabled={saving}>Cancel</button>
          </div>}
        </form>
      </Panel>
    </div>
  );
}
