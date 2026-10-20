import React, { useEffect, useMemo, useState } from "react";
import { Building2, CircleAlert, Mail, Plus, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import { SUBSCRIPTION_PLANS } from "../config/plans.js";
import { resolveTier, validateCustomQuantities } from "../utils/pricing.js";
import useUsernameAvailability from "../hooks/useUsernameAvailability";
import {
  createOrganisation,
  createOrganisationUser,
  getOrganisationUserSummary,
  getOrganisations,
  resendOrganisationWelcomeEmail,
  assignPrimaryManager,
  initiatePasswordReset,
  updateOrganisation,
  updateOrganisationUsername,
  updateOrganisationUser,
} from "../services/organisations";

const emptyOrganisation = {
  name: "", slug: "", contactPerson: "", contactEmail: "", contactPhone: "",
  description: "", gstNumber: "", legalName: "", registeredAddress: "", billingAddress: "",
  contractNumber: "", contractStartDate: "", contractEndDate: "", contractStatus: "UNSPECIFIED", contractNotes: "",
  managerName: "",
  subscriptionPlanId: "silver", subscriptionStatus: "ACTIVE",
  customEntitlements: { managers: 5, users: 20, viewers: 0, listings: 5000 },
};
const emptyAccount = { name: "", loginId: "", role: "USER", password: "" };
const roles = ["MANAGER", "USER", "VIEWER"];
const displayedRoles = [...roles, "ADMIN"];

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString("en-IN") : "—";
}

function slugify(value) {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
}

function statusLabel(value) {
  return String(value || "PENDING").replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function welcomeEmailMessage(status, reason) {
  if (status === "SENT") return "The email provider accepted the welcome email for delivery.";
  if (reason === "EMAIL_PROVIDER_NOT_CONFIGURED") return "Email delivery is not configured. Add the Resend and app URL settings, then retry.";
  if (reason === "EMAIL_PROVIDER_REJECTED") return "The email provider rejected the message. Check the verified sender configuration and retry.";
  if (reason === "OFFICIAL_EMAIL_MISSING") return "Add the organisation's official contact email before sending account access.";
  if (reason === "SETUP_LINK_GENERATION_FAILED" || reason === "AUTH_PROVIDER_NOT_CONFIGURED") return "Leadgerix could not create the secure setup link. Check the authentication configuration and retry.";
  if (status === "PENDING") return "The provider accepted the request, but the delivery status could not be saved. Refresh before retrying.";
  return "The welcome email was not sent. Check the email and authentication configuration, then retry.";
}

function recoveryEmailMessage(status, reason) {
  if (status === "SENT") return "The email provider accepted the secure password recovery email.";
  if (reason === "EMAIL_PROVIDER_NOT_CONFIGURED") return "Email delivery is not configured. Add the Resend and app URL settings, then retry.";
  if (reason === "EMAIL_PROVIDER_REJECTED") return "The email provider rejected the recovery email. Check the verified sender configuration and retry.";
  if (reason === "OFFICIAL_EMAIL_MISSING") return "Add the organisation's official contact email before sending account recovery.";
  if (reason === "SETUP_LINK_GENERATION_FAILED" || reason === "AUTH_PROVIDER_NOT_CONFIGURED") return "Leadgerix could not create the secure recovery link. Check the authentication configuration and retry.";
  if (status === "PENDING") return "The provider accepted the email, but the audit status could not be saved. Refresh before retrying.";
  return "The recovery email was not sent. Check the email and authentication configuration, then retry.";
}

function organisationDetailsForm(organisation) {
  return {
    name: organisation.name || "", contactPerson: organisation.contactPerson || "",
    contactEmail: organisation.contactEmail || "", contactPhone: organisation.contactPhone || "",
    description: organisation.description || "", gstNumber: organisation.gstNumber || "",
    legalName: organisation.legalName || "", registeredAddress: organisation.registeredAddress || "",
    billingAddress: organisation.billingAddress || "", contractNumber: organisation.contractNumber || "",
    contractStartDate: organisation.contractStartDate || "", contractEndDate: organisation.contractEndDate || "",
    contractStatus: organisation.contractStatus || "UNSPECIFIED", contractNotes: organisation.contractNotes || "",
    subscriptionPlanId: organisation.subscriptionPlanId || "silver", subscriptionStatus: organisation.subscriptionStatus || "ACTIVE",
    customEntitlements: organisation.subscriptionEntitlements || { managers: 5, users: 20, viewers: 0, listings: 5000 },
  };
}

function subscriptionPayload(values) {
  const result = { ...values };
  if (result.subscriptionPlanId === "custom") {
    const keys = ["managers", "users", "viewers", "listings"];
    if (keys.some((key) => !/^(0|[1-9]\d*)$/.test(String(result.customEntitlements?.[key] ?? "")))) {
      throw new Error("Custom plan limits must be whole numbers of zero or more.");
    }
    const quantities = Object.fromEntries(Object.entries(result.customEntitlements || {}).map(([key, value]) => [key, Number(value)]));
    const errors = validateCustomQuantities(quantities);
    if (Object.keys(errors).length) throw new Error("Custom plan limits must be whole numbers of zero or more.");
    result.customEntitlements = quantities;
  } else delete result.customEntitlements;
  return result;
}

function customTierPreview(entitlements) {
  if (["managers", "users", "viewers", "listings"].some((key) => !/^(0|[1-9]\d*)$/.test(String(entitlements?.[key] ?? "")))) return null;
  const quantities = Object.fromEntries(Object.entries(entitlements || {}).map(([key, value]) => [key, Number(value)]));
  if (Object.keys(validateCustomQuantities(quantities)).length) return null;
  return resolveTier(quantities);
}

function SubscriptionFields({ values, onChange }) {
  const plan = SUBSCRIPTION_PLANS.find((item) => item.id === values.subscriptionPlanId);
  const preview = values.subscriptionPlanId === "custom" ? customTierPreview(values.customEntitlements) : plan;
  const update = (field, value) => onChange((current) => ({ ...current, [field]: value }));
  const updateEntitlement = (field, value) => onChange((current) => ({
    ...current,
    customEntitlements: { ...current.customEntitlements, [field]: value },
  }));
  return <div className="org-subscription-fields">
    <div className="org-form-divider">Subscription and account limits</div>
    <div className="org-subscription-grid">
      <Field label="Subscription plan"><select className="lx-input" value={values.subscriptionPlanId} onChange={(event) => update("subscriptionPlanId", event.target.value)}>
        {SUBSCRIPTION_PLANS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></Field>
      <Field label="Subscription status"><select className="lx-input" value={values.subscriptionStatus} onChange={(event) => update("subscriptionStatus", event.target.value)}>
        {["ACTIVE", "TRIAL", "SUSPENDED", "EXPIRED", "CANCELLED"].map((status) => <option key={status}>{status}</option>)}
      </select></Field>
      {values.subscriptionPlanId === "custom" && [
        ["managers", "Managers"], ["users", "Employee users"], ["viewers", "Viewers"], ["listings", "Active listings"],
      ].map(([key, label]) => <Field key={key} label={label}><input className="lx-input" type="number" min="0" step="1" inputMode="numeric" required value={values.customEntitlements?.[key] ?? ""} onChange={(event) => updateEntitlement(key, event.target.value)} /></Field>)}
    </div>
    <p className="subscription-note">{values.subscriptionPlanId === "custom"
      ? preview ? `Custom limits fit within the ${preview.name} tier: ${values.customEntitlements.managers} managers · ${values.customEntitlements.users} employee users · ${values.customEntitlements.viewers} viewers · ${Number(values.customEntitlements.listings).toLocaleString()} active listings.` : "Custom limits must be whole numbers within the published Platinum limits."
      : `${plan?.managers} managers · ${plan?.users} employee users · ${plan?.viewers} viewers · ${Number(plan?.listings || 0).toLocaleString()} active listings.`}</p>
  </div>;
}

export default function OrganisationManagement({ notify }) {
  const [organisations, setOrganisations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [provisioningFilter, setProvisioningFilter] = useState("");
  const [sortBy, setSortBy] = useState("created");
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(emptyOrganisation);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState(null);
  const [editingDetails, setEditingDetails] = useState(false);
  const [detailsForm, setDetailsForm] = useState(null);
  const [users, setUsers] = useState([]);
  const [subscription, setSubscription] = useState(null);
  const [usersLoading, setUsersLoading] = useState(false);
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [account, setAccount] = useState(emptyAccount);
  const [createdAccess, setCreatedAccess] = useState(null);
  const [usernameForm, setUsernameForm] = useState("");
  const [savingUsername, setSavingUsername] = useState(false);
  const [sendingWelcome, setSendingWelcome] = useState(false);
  const [editingPrimary, setEditingPrimary] = useState(null);
  const [primaryForm, setPrimaryForm] = useState(null);
  const creationUsernameAvailability = useUsernameAvailability(form.slug, { enabled: showCreate });
  const updateUsernameAvailability = useUsernameAvailability(usernameForm, {
    organisationId: selected?.id || "",
    currentUsername: selected?.slug || "",
    enabled: Boolean(selected),
  });

  const load = async () => {
    setLoading(true);
    setLoadError("");
    try { setOrganisations(await getOrganisations()); }
    catch (error) { setLoadError(error.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => { setPage(1); }, [search, statusFilter, provisioningFilter, sortBy]);

  const visible = useMemo(() => organisations.filter((organisation) => {
    const query = search.toLowerCase().trim();
    return (!query || `${organisation.name} ${organisation.slug} ${organisation.gstNumber || ""} ${organisation.contactEmail || ""} ${organisation.contactPhone || ""}`.toLowerCase().includes(query)) &&
      (!statusFilter || organisation.status === statusFilter) &&
      (!provisioningFilter || organisation.provisioningStatus === provisioningFilter);
  }).sort((left, right) => sortBy === "name"
    ? left.name.localeCompare(right.name)
    : new Date(right.createdAt || 0).getTime() - new Date(left.createdAt || 0).getTime()),
  [organisations, search, statusFilter, provisioningFilter, sortBy]);
  const pagedOrganisations = visible.slice((page - 1) * pageSize, page * pageSize);
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));

  const counts = useMemo(() => ({
    total: organisations.length,
    active: organisations.filter((item) => item.status === "ACTIVE").length,
    suspended: organisations.filter((item) => item.status === "SUSPENDED").length,
    pending: organisations.filter((item) => ["PENDING", "PROVISIONING"].includes(item.provisioningStatus)).length,
    failed: organisations.filter((item) => item.provisioningStatus === "FAILED").length,
    managers: organisations.reduce((total, item) => total + Number(item.managerCount || 0), 0),
    users: organisations.reduce((total, item) => total + Number(item.userCount || 0), 0),
    viewers: organisations.reduce((total, item) => total + Number(item.viewerCount || 0), 0),
  }), [organisations]);

  const submitOrganisation = async (event) => {
    event.preventDefault();
    if (!creationUsernameAvailability.canSubmit || saving) return;
    setSaving(true);
    try {
      const created = await createOrganisation(subscriptionPayload(form));
      setCreatedAccess(created);
      notify(created.provisioningStatus !== "ACTIVE"
        ? "Organisation created; provisioning is still underway."
        : created.welcomeEmailStatus === "SENT" ? "Organisation is ready and the welcome email was accepted for delivery."
          : "Organisation is ready, but the welcome email was not sent.",
      created.provisioningStatus === "ACTIVE" && created.welcomeEmailStatus !== "SENT" ? "danger" : "good");
      setForm(emptyOrganisation);
      setShowCreate(false);
      await load();
    } catch (error) {
      notify(error.message || "Organisation provisioning failed.", "danger");
      await load();
    } finally { setSaving(false); }
  };

  const openUsers = async (organisation) => {
    setSelected(organisation);
    setEditingPrimary(null);
    setPrimaryForm(null);
    setUsernameForm(organisation.slug || "");
    setDetailsForm(organisationDetailsForm(organisation));
    setEditingDetails(false);
    setUsers([]);
    setShowAccountForm(false);
    setUsersLoading(true);
    try {
      const result = await getOrganisationUserSummary(organisation.id);
      setUsers(result.users || []);
      setSubscription(result.subscription || null);
    }
    catch (error) { notify(error.message, "danger"); }
    finally { setUsersLoading(false); }
  };

  const changeStatus = async (organisation) => {
    const next = organisation.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    const verb = next === "SUSPENDED" ? "suspend" : "activate";
    if (!window.confirm(`Are you sure you want to ${verb} ${organisation.name}?`)) return;
    try {
      await updateOrganisation(organisation.id, { status: next });
      notify(`${organisation.name} ${next === "ACTIVE" ? "activated" : "suspended"}.`);
      if (selected?.id === organisation.id) setSelected((current) => ({ ...current, status: next }));
      await load();
    } catch (error) { notify(error.message, "danger"); }
  };

  const deactivateOrganisation = async (organisation) => {
    if (!window.confirm(`Deactivate ${organisation.name}? Sign-in and normal tenant operations will stop, while its historical records remain archived.`)) return;
    try {
      await updateOrganisation(organisation.id, { status: "INACTIVE" });
      notify(`${organisation.name} deactivated.`);
      if (selected?.id === organisation.id) setSelected((current) => ({ ...current, status: "INACTIVE" }));
      await load();
    } catch (error) { notify(error.message, "danger"); }
  };

  const submitAccount = async (event) => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      await createOrganisationUser(selected.id, account);
      notify("Account created.");
      setAccount(emptyAccount);
      setShowAccountForm(false);
      const result = await getOrganisationUserSummary(selected.id);
      setUsers(result.users || []);
      setSubscription(result.subscription || null);
      await load();
    } catch (error) { notify(error.message, "danger"); }
    finally { setSaving(false); }
  };

  const submitDetails = async (event) => {
    event.preventDefault();
    if (!selected || !detailsForm) return;
    setSaving(true);
    try {
      const updated = await updateOrganisation(selected.id, subscriptionPayload(detailsForm));
      setSelected(updated);
      setEditingDetails(false);
      notify("Organisation details updated.");
      await load();
    } catch (error) { notify(error.message, "danger"); }
    finally { setSaving(false); }
  };

  const saveOrganisationUsername = async (event) => {
    event.preventDefault();
    if (!selected || !updateUsernameAvailability.canSubmit || savingUsername) return;
    setSavingUsername(true);
    try {
      const updated = await updateOrganisationUsername(selected.id, usernameForm.trim().toLowerCase());
      setSelected((current) => ({ ...current, ...updated }));
      setUsernameForm(updated.slug);
      const result = await getOrganisationUserSummary(selected.id);
      setUsers(result.users || []);
      await load();
      notify("Organisation and primary manager usernames updated.");
    } catch (error) { notify(error.message || "Unable to update the organisation username.", "danger"); }
    finally { setSavingUsername(false); }
  };

  const resendWelcomeEmail = async () => {
    if (!selected) return;
    setSendingWelcome(true);
    try {
      const result = await resendOrganisationWelcomeEmail(selected.id);
      setSelected((current) => ({ ...current, welcomeEmailStatus: result.welcomeEmailStatus }));
      notify(welcomeEmailMessage(result.welcomeEmailStatus, result.deliveryError), result.welcomeEmailStatus === "SENT" ? "good" : "danger");
      await load();
    } catch (error) { notify(error.message || "Unable to send the welcome email.", "danger"); }
    finally { setSendingWelcome(false); }
  };

  const toggleUser = async (user) => {
    if (!selected) return;
    const status = user.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    if (!window.confirm(`${status === "INACTIVE" ? "Deactivate" : "Activate"} ${user.loginId}?`)) return;
    try {
      await updateOrganisationUser(selected.id, user.id, { status });
      const result = await getOrganisationUserSummary(selected.id);
      setUsers(result.users || []);
      setSubscription(result.subscription || null);
      notify(`Account ${status.toLowerCase()}.`);
    } catch (error) { notify(error.message, "danger"); }
  };

  const changeUserRole = async (user, role) => {
    if (!selected || role === user.role) return;
    if (!window.confirm(`Change ${user.loginId} from ${user.role} to ${role}?`)) return;
    try {
      await updateOrganisationUser(selected.id, user.id, { role });
      const result = await getOrganisationUserSummary(selected.id);
      setUsers(result.users || []);
      setSubscription(result.subscription || null);
      notify("Account role updated.");
    } catch (error) { notify(error.message, "danger"); }
  };

  const resetUserPassword = async (user) => {
    if (!selected) return;
    if (!window.confirm(`Send a secure password recovery email for ${user.loginId} to ${selected.contactEmail || "the organisation's official email"}?`)) return;
    try {
      const result = await initiatePasswordReset(selected.id, user.id);
      notify(recoveryEmailMessage(result.deliveryStatus, result.deliveryError), result.deliveryStatus === "SENT" ? "good" : "danger");
    } catch (error) { notify(error.message || "Unable to send the recovery email.", "danger"); }
  };

  const editPrimaryProfile = (user) => {
    setEditingPrimary(user);
    setPrimaryForm({ name: user.name });
  };

  const savePrimaryProfile = async (event) => {
    event.preventDefault();
    if (!selected || !editingPrimary || !primaryForm) return;
    setSaving(true);
    try {
      await updateOrganisationUser(selected.id, editingPrimary.id, primaryForm);
      const result = await getOrganisationUserSummary(selected.id);
      setUsers(result.users || []);
      setSubscription(result.subscription || null);
      setEditingPrimary(null);
      setPrimaryForm(null);
      notify("Primary manager profile updated.");
      await load();
    } catch (error) { notify(error.message || "Unable to update the primary manager profile.", "danger"); }
    finally { setSaving(false); }
  };

  const transferPrimaryManager = async (user) => {
    if (!selected || user.isPrimaryManager) return;
    if (!window.confirm(`Assign ${user.name} (${user.loginId}) as the primary manager for ${selected.name}? This explicit ownership transfer will be audited.`)) return;
    try {
      const assignment = await assignPrimaryManager(selected.id, user.id);
      setSelected((current) => ({ ...current, slug: assignment.username, primaryManagerLoginId: assignment.username,
        primaryManagerName: user.name, welcomeEmailStatus: "NOT_SENT", welcomeEmailSentAt: null }));
      setUsernameForm(assignment.username);
      notify(`${user.name} is now the primary manager.`);
      const summary = await getOrganisationUserSummary(selected.id);
      setUsers(summary.users || []);
      setSubscription(summary.subscription || null);
      await load();
    } catch (error) { notify(error.message, "danger"); }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="dashboard-kpis">
        <Metric icon={<Building2 size={17} />} label="Organisations" value={counts.total} />
        <Metric icon={<ShieldCheck size={17} />} label="Active" value={counts.active} />
        <Metric icon={<CircleAlert size={17} />} label="Suspended" value={counts.suspended} />
        <Metric icon={<RefreshCw size={17} />} label="Pending provisioning" value={counts.pending} />
        <Metric icon={<CircleAlert size={17} />} label="Failed provisioning" value={counts.failed} />
        <Metric icon={<Users size={17} />} label="Managers" value={counts.managers} />
        <Metric icon={<Users size={17} />} label="Employee users" value={counts.users} />
        <Metric icon={<Users size={17} />} label="Viewers" value={counts.viewers} />
      </div>

      {showCreate && <Panel title="Create organisation">
        <form onSubmit={submitOrganisation} className="org-form-grid">
          <Field label="Organisation name"><input className="lx-input" value={form.name} maxLength={160} required onChange={(event) => setForm((current) => ({ ...current, name: event.target.value, slug: current.slug || slugify(event.target.value) }))} /></Field>
          <Field label="Organisation username"><input className="lx-input" value={form.slug} minLength={3} maxLength={48} pattern="[a-z0-9]+(-[a-z0-9]+)*" required onChange={(event) => setForm((current) => ({ ...current, slug: event.target.value.trim().toLowerCase() }))} /><AvailabilityStatus availability={creationUsernameAvailability} /><small>This unique username is also the primary manager's login username.</small></Field>
          <Field label="Contact person"><input className="lx-input" value={form.contactPerson} maxLength={120} onChange={(event) => setForm((current) => ({ ...current, contactPerson: event.target.value }))} /></Field>
          <Field label="Official organisation email"><input className="lx-input" type="email" value={form.contactEmail} maxLength={254} required onChange={(event) => setForm((current) => ({ ...current, contactEmail: event.target.value }))} /><small>The secure password setup email will be sent here.</small></Field>
          <Field label="Contact phone"><input className="lx-input" value={form.contactPhone} maxLength={40} onChange={(event) => setForm((current) => ({ ...current, contactPhone: event.target.value }))} /></Field>
          <Field label="Description"><textarea className="lx-input" rows={3} maxLength={4000} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></Field>
          <div className="org-form-divider">Legal and contract details · optional</div>
          <Field label="GST number"><input className="lx-input" value={form.gstNumber} maxLength={15} placeholder="15 character GSTIN" onChange={(event) => setForm((current) => ({ ...current, gstNumber: event.target.value.toUpperCase() }))} /></Field>
          <Field label="Legal / registered name"><input className="lx-input" value={form.legalName} maxLength={200} onChange={(event) => setForm((current) => ({ ...current, legalName: event.target.value }))} /></Field>
          <Field label="Registered address"><textarea className="lx-input" rows={3} maxLength={2000} value={form.registeredAddress} onChange={(event) => setForm((current) => ({ ...current, registeredAddress: event.target.value }))} /></Field>
          <Field label="Billing address"><textarea className="lx-input" rows={3} maxLength={2000} value={form.billingAddress} onChange={(event) => setForm((current) => ({ ...current, billingAddress: event.target.value }))} /></Field>
          <Field label="Contract number"><input className="lx-input" value={form.contractNumber} maxLength={120} onChange={(event) => setForm((current) => ({ ...current, contractNumber: event.target.value }))} /></Field>
          <Field label="Contract status"><select className="lx-input" value={form.contractStatus} onChange={(event) => setForm((current) => ({ ...current, contractStatus: event.target.value }))}>{["UNSPECIFIED", "TRIAL", "ACTIVE", "EXPIRED", "CANCELLED"].map((item) => <option key={item}>{item}</option>)}</select></Field>
          <Field label="Contract start date"><input className="lx-input" type="date" value={form.contractStartDate} onChange={(event) => setForm((current) => ({ ...current, contractStartDate: event.target.value }))} /></Field>
          <Field label="Contract end date"><input className="lx-input" type="date" value={form.contractEndDate} onChange={(event) => setForm((current) => ({ ...current, contractEndDate: event.target.value }))} /></Field>
          <Field label="Contract notes"><textarea className="lx-input" rows={3} maxLength={4000} value={form.contractNotes} onChange={(event) => setForm((current) => ({ ...current, contractNotes: event.target.value }))} /></Field>
          <SubscriptionFields values={form} onChange={setForm} />
          <div className="org-form-divider">Automatically provisioned primary manager</div>
          <Field label="Primary manager name"><input className="lx-input" value={form.managerName} maxLength={120} required onChange={(event) => setForm((current) => ({ ...current, managerName: event.target.value }))} /></Field>
          <p className="org-access-note">Leadgerix creates the manager account with the organisation username above. A high-entropy initial password is generated server-side and never shown or stored by Leadgerix; the manager sets their own password from the expiring setup link sent to the official email.</p>
          <div className="org-form-actions"><button className="lx-btn-primary" disabled={saving || !creationUsernameAvailability.canSubmit}>{saving ? "Provisioning…" : "Create organisation"}</button><button className="lx-chip" type="button" disabled={saving} onClick={() => setShowCreate(false)}>Cancel</button></div>
        </form>
      </Panel>}

      {createdAccess && <Panel title="Initial account access" right={<div className="org-heading-actions"><button className="lx-chip" onClick={() => openUsers(createdAccess)}>Open organisation</button><button className="lx-icon-btn" aria-label="Dismiss account confirmation" onClick={() => setCreatedAccess(null)}>×</button></div>}>
        <div className="org-detail-summary">
          <span><small>Organisation</small><strong>{createdAccess.name}</strong></span>
          <span><small>Organisation / manager username</small><strong>{createdAccess.slug}</strong></span>
          <span><small>Primary manager</small><strong>{createdAccess.primaryManagerName || form.managerName || "Created"}</strong></span>
          <span><small>Official email</small><strong>{createdAccess.contactEmail || "Not provided"}</strong></span>
          <span><small>Provisioning</small><strong>{statusLabel(createdAccess.provisioningStatus)}</strong></span>
          <span><small>Welcome email</small><strong>{statusLabel(createdAccess.welcomeEmailStatus)}</strong></span>
        </div>
        <p className={`org-access-note${createdAccess.welcomeEmailStatus === "SENT" ? " success" : " warning"}`}>{welcomeEmailMessage(createdAccess.welcomeEmailStatus, createdAccess.welcomeEmailDeliveryError)}</p>
      </Panel>}

      {selected && <Panel title={`${selected.name} · Organisation details`} right={<div className="org-heading-actions"><button className="lx-chip" disabled={sendingWelcome || !selected.contactEmail} onClick={resendWelcomeEmail}><Mail size={14} /> {sendingWelcome ? "Sending…" : "Resend Welcome Email"}</button><button className="lx-chip" onClick={() => { setDetailsForm(organisationDetailsForm(selected)); setEditingDetails((value) => !value); }}>Edit details</button><button className="lx-btn-primary" onClick={() => { setShowAccountForm((value) => !value); setEditingDetails(false); }}><Plus size={14} /> Add account</button><button className="lx-chip" onClick={() => { setSelected(null); setSubscription(null); }}>Close</button></div>}>
        <div className="org-detail-summary"><span><small>Primary manager</small><strong>{selected.primaryManagerName || "Not assigned"}</strong></span><span><small>Organisation / manager username</small><strong>{selected.slug}</strong></span><span><small>Subscription</small><strong>{statusLabel(selected.subscriptionPlanId || "silver")} · {statusLabel(selected.subscriptionStatus || "ACTIVE")}</strong></span><span><small>Contact</small><strong>{selected.contactEmail || selected.contactPhone || "Not provided"}</strong></span><span><small>Welcome email</small><strong>{statusLabel(selected.welcomeEmailStatus)}</strong></span><span><small>Last activity</small><strong>{formatDate(selected.lastActivityAt)}</strong></span></div>
        {subscription && <SubscriptionUsage subscription={subscription} />}
        <div className="org-login-access">
          <div className="org-form-divider">Organisation Login &amp; Access</div>
          <p className="org-access-note">Changing this username also changes the primary manager's login username and updates the authentication address for every account. Each additional user's login ID and tenant schema stay the same.</p>
          <form onSubmit={saveOrganisationUsername} className="org-username-form">
            <Field label="Organisation / primary manager username"><input className="lx-input" value={usernameForm} minLength={3} maxLength={48} pattern="[a-z0-9]+(-[a-z0-9]+)*" required onChange={(event) => setUsernameForm(event.target.value.trim().toLowerCase())} /><AvailabilityStatus availability={updateUsernameAvailability} /><small>Unique, lowercase letters and numbers with single dashes.</small></Field>
            <button className="lx-btn-primary" disabled={savingUsername || !updateUsernameAvailability.canSubmit || selected.status !== "ACTIVE" || selected.provisioningStatus !== "ACTIVE"}>{savingUsername ? "Updating…" : "Update username"}</button>
          </form>
        </div>
        {editingDetails && detailsForm && <form onSubmit={submitDetails} className="org-account-form">
          <Field label="Organisation name"><input className="lx-input" value={detailsForm.name} maxLength={160} required onChange={(event) => setDetailsForm((current) => ({ ...current, name: event.target.value }))} /></Field>
          <Field label="Contact person"><input className="lx-input" value={detailsForm.contactPerson} maxLength={120} onChange={(event) => setDetailsForm((current) => ({ ...current, contactPerson: event.target.value }))} /></Field>
          <Field label="Contact email"><input className="lx-input" type="email" value={detailsForm.contactEmail} maxLength={254} onChange={(event) => setDetailsForm((current) => ({ ...current, contactEmail: event.target.value }))} /></Field>
          <Field label="Contact phone"><input className="lx-input" value={detailsForm.contactPhone} maxLength={40} onChange={(event) => setDetailsForm((current) => ({ ...current, contactPhone: event.target.value }))} /></Field>
          <Field label="Description"><textarea className="lx-input" rows={3} maxLength={4000} value={detailsForm.description} onChange={(event) => setDetailsForm((current) => ({ ...current, description: event.target.value }))} /></Field>
          <div className="org-form-divider">Legal and GST details · Leadgerix managed</div>
          <Field label="GST number"><input className="lx-input" value={detailsForm.gstNumber} maxLength={15} onChange={(event) => setDetailsForm((current) => ({ ...current, gstNumber: event.target.value.toUpperCase() }))} /></Field>
          <Field label="Legal / registered name"><input className="lx-input" value={detailsForm.legalName} maxLength={200} onChange={(event) => setDetailsForm((current) => ({ ...current, legalName: event.target.value }))} /></Field>
          <Field label="Registered address"><textarea className="lx-input" rows={3} maxLength={2000} value={detailsForm.registeredAddress} onChange={(event) => setDetailsForm((current) => ({ ...current, registeredAddress: event.target.value }))} /></Field>
          <Field label="Billing address"><textarea className="lx-input" rows={3} maxLength={2000} value={detailsForm.billingAddress} onChange={(event) => setDetailsForm((current) => ({ ...current, billingAddress: event.target.value }))} /></Field>
          <Field label="Contract number"><input className="lx-input" value={detailsForm.contractNumber} maxLength={120} onChange={(event) => setDetailsForm((current) => ({ ...current, contractNumber: event.target.value }))} /></Field>
          <Field label="Contract status"><select className="lx-input" value={detailsForm.contractStatus} onChange={(event) => setDetailsForm((current) => ({ ...current, contractStatus: event.target.value }))}>{["UNSPECIFIED", "TRIAL", "ACTIVE", "EXPIRED", "CANCELLED"].map((item) => <option key={item}>{item}</option>)}</select></Field>
          <Field label="Contract start date"><input className="lx-input" type="date" value={detailsForm.contractStartDate} onChange={(event) => setDetailsForm((current) => ({ ...current, contractStartDate: event.target.value }))} /></Field>
          <Field label="Contract end date"><input className="lx-input" type="date" value={detailsForm.contractEndDate} onChange={(event) => setDetailsForm((current) => ({ ...current, contractEndDate: event.target.value }))} /></Field>
          <Field label="Contract notes"><textarea className="lx-input" rows={3} maxLength={4000} value={detailsForm.contractNotes} onChange={(event) => setDetailsForm((current) => ({ ...current, contractNotes: event.target.value }))} /></Field>
          <SubscriptionFields values={detailsForm} onChange={setDetailsForm} />
          <button className="lx-btn-primary" disabled={saving}>{saving ? "Saving…" : "Save details"}</button>
        </form>}
        {showAccountForm && <form onSubmit={submitAccount} className="org-account-form">
          <Field label="Name"><input className="lx-input" value={account.name} maxLength={120} required onChange={(event) => setAccount((current) => ({ ...current, name: event.target.value }))} /></Field>
          <Field label="Login ID"><input className="lx-input" value={account.loginId} pattern="[A-Za-z0-9._-]{3,60}" required onChange={(event) => setAccount((current) => ({ ...current, loginId: event.target.value }))} /></Field>
          <Field label="Role"><select className="lx-input" value={account.role} onChange={(event) => setAccount((current) => ({ ...current, role: event.target.value }))}>{roles.map((role) => <option key={role}>{role}</option>)}</select></Field>
          <Field label="Temporary password"><input className="lx-input" type="password" minLength={12} required value={account.password} onChange={(event) => setAccount((current) => ({ ...current, password: event.target.value }))} /></Field>
          <button className="lx-btn-primary" disabled={saving}>{saving ? "Saving…" : "Create account"}</button>
        </form>}
        {usersLoading ? <div className="lx-empty">Loading accounts…</div> : users.length ? <div className="lx-table-wrap"><table className="lx-table responsive-cards"><thead><tr><th>Name</th><th>Login ID</th><th>Role</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td data-label="Name"><strong>{user.name}</strong>{user.isPrimaryManager && <span className="primary-manager-badge"><ShieldCheck size={12} />Primary manager</span>}</td><td data-label="Login ID">{user.loginId}</td><td data-label="Role"><select className="lx-input" value={user.role} disabled={user.isPrimaryManager} onChange={(event) => { const role = event.target.value; event.target.value = user.role; changeUserRole(user, role); }} aria-label={`Change role for ${user.loginId}`}>{displayedRoles.map((role) => <option key={role}>{role}</option>)}</select></td><td data-label="Status"><span className={`status-chip ${user.status !== "ACTIVE" ? "muted" : ""}`}>{user.status}</span></td><td data-label="Created">{formatDate(user.createdAt)}</td><td data-label="Actions"><div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>{user.isPrimaryManager && <button className="lx-chip" onClick={() => editPrimaryProfile(user)}>Edit profile</button>}{!user.isPrimaryManager && <button className="lx-chip" onClick={() => toggleUser(user)}>{user.status === "ACTIVE" ? "Deactivate" : "Activate"}</button>}<button className="lx-chip" onClick={() => resetUserPassword(user)}>Email reset link</button>{!user.isPrimaryManager && user.status === "ACTIVE" && ["MANAGER", "ADMIN"].includes(user.role) && <button className="lx-chip" onClick={() => transferPrimaryManager(user)}>Make primary</button>}</div></td></tr>)}</tbody></table></div> : <div className="lx-empty">No accounts found for this organisation.</div>}
        {editingPrimary && primaryForm && <form onSubmit={savePrimaryProfile} className="org-account-form org-primary-manager-form">
          <Field label="Primary manager name"><input className="lx-input" value={primaryForm.name} maxLength={120} required onChange={(event) => setPrimaryForm((current) => ({ ...current, name: event.target.value }))} /></Field>
          <button className="lx-btn-primary" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button>
          <button className="lx-chip" type="button" disabled={saving} onClick={() => { setEditingPrimary(null); setPrimaryForm(null); }}>Cancel</button>
        </form>}
      </Panel>}

      <Panel title="Organisation registry" right={<div style={{ display: "flex", gap: 8 }}><button className="lx-btn-primary" onClick={() => setShowCreate((value) => !value)}><Plus size={14} /> Create organisation</button><button className="lx-icon-btn" aria-label="Refresh organisations" onClick={load}><RefreshCw size={14} /></button></div>}>
        <div className="user-filters">
          <input className="lx-input" placeholder="Search name, username, GST, or contact…" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search organisations" />
          <select className="lx-input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by status"><option value="">All statuses</option>{["ACTIVE", "SUSPENDED", "PENDING", "INACTIVE"].map((status) => <option key={status}>{status}</option>)}</select>
          <select className="lx-input" value={provisioningFilter} onChange={(event) => setProvisioningFilter(event.target.value)} aria-label="Filter by provisioning status"><option value="">All provisioning</option>{["ACTIVE", "PENDING", "PROVISIONING", "FAILED"].map((status) => <option key={status}>{status}</option>)}</select>
          <select className="lx-input" value={sortBy} onChange={(event) => setSortBy(event.target.value)} aria-label="Sort organisations"><option value="created">Newest first</option><option value="name">Name A to Z</option></select>
        </div>
        {loadError ? <div className="lx-empty" role="alert">{loadError}<button className="lx-chip" onClick={load}>Retry</button></div> : loading ? <div className="lx-empty">Loading organisations…</div> : visible.length === 0 ? <div className="users-empty-state"><span className="backup-icon"><Building2 size={20} /></span><h3>{organisations.length ? "No matching organisations" : "No organisations yet"}</h3><p>Create an organisation and provision its first manager account.</p></div> : <div className="lx-table-wrap"><table className="lx-table responsive-cards"><thead><tr><th>Organisation</th><th>Username / GST</th><th>Primary manager</th><th>Contact</th><th>Status</th><th>Subscription</th><th>Accounts</th><th>Created</th><th>Activity</th><th>Actions</th></tr></thead><tbody>{pagedOrganisations.map((organisation) => <tr key={organisation.id}>
          <td data-label="Organisation"><div className="org-table-identity">{organisation.logoUrl ? <img src={organisation.logoUrl} alt="" /> : <span><Building2 size={16} /></span>}<div><strong>{organisation.name}</strong>{organisation.provisioningError && <small className="org-provisioning-error">{organisation.provisioningError}</small>}</div></div></td>
          <td data-label="Username / GST">{organisation.slug}<small>{organisation.gstNumber || "GST not provided"}</small></td>
          <td data-label="Primary manager">{organisation.primaryManagerName || <span className="muted">Not assigned</span>}<small>{organisation.primaryManagerLoginId || ""}</small></td>
          <td data-label="Contact">{organisation.contactEmail || "—"}<small>{organisation.contactPhone || ""}</small><small>Contract: {organisation.contractStatus || "UNSPECIFIED"}</small></td>
          <td data-label="Status"><span className={`status-chip ${organisation.status !== "ACTIVE" ? "muted" : ""}`}>{statusLabel(organisation.status)}</span><small className={`status-chip ${organisation.provisioningStatus !== "ACTIVE" ? "muted" : ""}`}>{statusLabel(organisation.provisioningStatus)}</small></td>
          <td data-label="Subscription"><span>{statusLabel(organisation.subscriptionPlanId || "silver")}</span><small className={`status-chip ${["ACTIVE", "TRIAL"].includes(organisation.subscriptionStatus || "ACTIVE") ? "" : "muted"}`}>{statusLabel(organisation.subscriptionStatus || "ACTIVE")}</small></td>
          <td data-label="Accounts">{organisation.accountCount ?? 0}<small>{organisation.managerCount ?? 0} managers · {organisation.userCount ?? 0} users · {organisation.viewerCount ?? 0} viewers</small></td>
          <td data-label="Created">{formatDate(organisation.createdAt)}</td>
          <td data-label="Activity">{formatDate(organisation.lastActivityAt)}</td>
          <td data-label="Actions"><div className="org-table-actions"><button className="lx-chip" onClick={() => openUsers(organisation)}><Users size={13} /> Details</button>{["ACTIVE", "SUSPENDED", "INACTIVE"].includes(organisation.status) && <button className="lx-chip" onClick={() => changeStatus(organisation)}>{organisation.status === "ACTIVE" ? "Suspend" : "Activate"}</button>}{organisation.status !== "INACTIVE" && <button className="lx-chip danger" onClick={() => deactivateOrganisation(organisation)}>Deactivate</button>}</div></td>
        </tr>)}</tbody></table></div>}
        {visible.length > pageSize && <div className="org-pagination"><span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, visible.length)} of {visible.length}</span><div><button className="lx-icon-btn" disabled={page <= 1} aria-label="Previous organisations" onClick={() => setPage((value) => value - 1)}>‹</button><button className="lx-icon-btn" disabled={page >= pageCount} aria-label="Next organisations" onClick={() => setPage((value) => value + 1)}>›</button></div></div>}
      </Panel>
    </div>
  );
}

function Field({ label, children }) {
  return <label className="lx-label">{label}{children}</label>;
}

function AvailabilityStatus({ availability }) {
  return <small className={`username-availability ${availability.status}`} role="status" aria-live="polite">
    <span aria-hidden="true">{availability.status === "available" ? "✓" : availability.status === "unavailable" || availability.status === "invalid" || availability.status === "error" ? "!" : "•"}</span>
    {availability.message}
  </small>;
}

function SubscriptionUsage({ subscription }) {
  const categories = [["managers", "Managers"], ["users", "Employee users"], ["viewers", "Viewers"]];
  return <div className="subscription-overview org-admin-subscription">
    <div className="subscription-heading"><strong>{subscription.planName} subscription</strong><span>Status: <b>{subscription.status}</b></span></div>
    <div className="subscription-seat-grid">{categories.map(([key, label]) => {
      const used = Number(subscription.usage?.[key] || 0);
      const limit = Number(subscription.limits?.[key] || 0);
      const remaining = Number(subscription.remaining?.[key] || 0);
      const percent = limit ? Math.min(100, (used / limit) * 100) : 0;
      return <div key={key} className={`subscription-seat ${subscription.overLimitCategories?.includes(key) ? "over-limit" : ""}`}>
        <div className="subscription-seat-top"><strong>{label}</strong><span>{used} / {limit}</span></div>
        <div className="subscription-progress" role="progressbar" aria-label={`${label} seats used`} aria-valuemin={0} aria-valuemax={limit || 1} aria-valuenow={Math.min(used, limit)}><span style={{ width: `${percent}%` }} /></div>
        <small>{limit === 0 ? "Not included" : `${remaining} remaining`}</small>
      </div>;
    })}</div>
    {subscription.overLimit && <p className="subscription-warning over-limit" role="status">Active account usage exceeds plan limits: {subscription.overLimitCategories.join(", ")}.</p>}
    {!subscription.canCreateAccounts && !subscription.overLimit && <p className="subscription-warning" role="status">New account changes are unavailable while this subscription is {subscription.status.toLowerCase()}.</p>}
  </div>;
}

function Metric({ icon, label, value }) {
  return <div className="kpi-card"><div className="kpi-top"><span>{label}</span><span className="kpi-icon">{icon}</span></div><strong className="kpi-value">{value}</strong></div>;
}
