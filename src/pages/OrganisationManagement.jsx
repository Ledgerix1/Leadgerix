import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Building2, ChevronLeft, ChevronRight, CircleAlert, Image, Mail, Pencil, Plus, Power, RefreshCw, ShieldCheck, Trash2, Upload, Users } from "lucide-react";
import { Panel } from "../layouts/Dashboard";
import AccountEditor from "../components/AccountEditor";
import AccountFilters from "../components/AccountFilters";
import { SUBSCRIPTION_PLANS } from "../config/plans.js";
import { resolveTier, validateCustomQuantities } from "../utils/pricing.js";
import useUsernameAvailability from "../hooks/useUsernameAvailability";
import {
  createOrganisation,
  createOrganisationUser,
  changeOrganisationCode,
  deactivateOrganisation as deactivateOrganisationApi,
  getOrganisation,
  getOrganisationAudit,
  getOrganisationUserSummary,
  getOrganisations,
  resendOrganisationWelcomeEmail,
  assignPrimaryManager,
  initiatePasswordReset,
  removeAdminOrganisationLogo,
  uploadAdminOrganisationLogo,
  updateOrganisation,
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
const displayedRoles = roles;
const platformAccountRoleOptions = [
  { value: "MANAGER", label: "Organisation manager" },
  { value: "USER", label: "Employee user" },
  { value: "VIEWER", label: "Viewer · read-only" },
];
const platformAccountFilterRoleOptions = [
  { value: "MANAGER", label: "Organisation manager" },
  { value: "USER", label: "Employee user" },
  { value: "VIEWER", label: "Viewer" },
];
const ADMIN_ACCOUNT_PAGE_SIZE = 25;
const maxLogoBytes = 2 * 1024 * 1024;
const supportedLogoTypes = new Set(["image/png", "image/jpeg", "image/webp"]);

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString("en-IN") : "—";
}

function slugify(value) {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
}

function logoFileError(file) {
  if (!supportedLogoTypes.has(file.type)) return "Choose a PNG, JPEG, or WebP image.";
  if (!file.size || file.size > maxLogoBytes) return "Logo files must be no larger than 2 MiB.";
  return "";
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

export default function OrganisationManagement({ notify, organisationId = "", onNavigate }) {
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
  const openUsersRequest = useRef(0);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsReady, setDetailsReady] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [auditEvents, setAuditEvents] = useState([]);
  const [deactivationDialogOpen, setDeactivationDialogOpen] = useState(false);
  const [deactivationReason, setDeactivationReason] = useState("");
  const [deactivationConfirmation, setDeactivationConfirmation] = useState("");
  const [deactivationStep, setDeactivationStep] = useState(1);
  const [deactivating, setDeactivating] = useState(false);
  const [createErrors, setCreateErrors] = useState({});
  const [detailsErrors, setDetailsErrors] = useState({});
  const [editingDetails, setEditingDetails] = useState(false);
  const [detailsForm, setDetailsForm] = useState(null);
  const [users, setUsers] = useState([]);
  const [accountTotal, setAccountTotal] = useState(0);
  const [primaryManagerStatus, setPrimaryManagerStatus] = useState(null);
  const [accountSearch, setAccountSearch] = useState("");
  const [accountRoleFilter, setAccountRoleFilter] = useState("");
  const [accountStatusFilter, setAccountStatusFilter] = useState("");
  const [accountPage, setAccountPage] = useState(1);
  const [accountRefreshKey, setAccountRefreshKey] = useState(0);
  const [accountLoadError, setAccountLoadError] = useState("");
  const [subscription, setSubscription] = useState(null);
  const [usersLoading, setUsersLoading] = useState(false);
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [account, setAccount] = useState(emptyAccount);
  const [editingAccount, setEditingAccount] = useState(null);
  const [accountEditForm, setAccountEditForm] = useState(null);
  const [createdAccess, setCreatedAccess] = useState(null);
  const [codeForm, setCodeForm] = useState("");
  const [savingCode, setSavingCode] = useState(false);
  const [codeDialogOpen, setCodeDialogOpen] = useState(false);
  const [codeConfirmation, setCodeConfirmation] = useState("");
  const [createLogoFile, setCreateLogoFile] = useState(null);
  const [createLogoPreview, setCreateLogoPreview] = useState("");
  const [detailsLogoFile, setDetailsLogoFile] = useState(null);
  const [detailsLogoPreview, setDetailsLogoPreview] = useState("");
  const [removeDetailsLogo, setRemoveDetailsLogo] = useState(false);
  const [sendingWelcome, setSendingWelcome] = useState(false);
  const [editingPrimary, setEditingPrimary] = useState(null);
  const [primaryForm, setPrimaryForm] = useState(null);
  const creationUsernameAvailability = useUsernameAvailability(form.slug, { enabled: showCreate });
  const codeAvailability = useUsernameAvailability(codeForm, {
    organisationId: selected?.id || "",
    currentUsername: selected?.slug || "",
    enabled: codeDialogOpen && Boolean(selected),
  });

  const load = async () => {
    setLoading(true);
    setLoadError("");
    try { setOrganisations(await getOrganisations()); }
    catch (error) { setLoadError(error.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => () => { if (createLogoPreview.startsWith("blob:")) URL.revokeObjectURL(createLogoPreview); }, [createLogoPreview]);
  useEffect(() => () => { if (detailsLogoPreview.startsWith("blob:")) URL.revokeObjectURL(detailsLogoPreview); }, [detailsLogoPreview]);
  useEffect(() => { setPage(1); }, [search, statusFilter, provisioningFilter, sortBy]);

  useEffect(() => {
    if (!selected?.id || !detailsReady) return undefined;
    let active = true;
    setUsersLoading(true);
    setAccountLoadError("");
    getOrganisationUserSummary(selected.id, {
      search: accountSearch,
      role: accountRoleFilter,
      status: accountStatusFilter,
      page: accountPage,
      limit: ADMIN_ACCOUNT_PAGE_SIZE,
    }).then((result) => {
      if (!active) return;
      const resultUsers = result.users || [];
      const total = Number(result.total ?? resultUsers.length);
      setUsers(resultUsers);
      setAccountTotal(total);
      setPrimaryManagerStatus(result.primaryManagerStatus || null);
      setSubscription(result.subscription || null);
      const finalPage = Math.max(1, Math.ceil(total / ADMIN_ACCOUNT_PAGE_SIZE));
      if (accountPage > finalPage) setAccountPage(finalPage);
    }).catch((error) => {
      if (!active) return;
      setUsers([]);
      setAccountTotal(0);
      setPrimaryManagerStatus(null);
      setSubscription(null);
      setAccountLoadError(error.message || "Unable to load organisation accounts.");
      notify(error.message || "Unable to load organisation accounts.", "danger");
    }).finally(() => { if (active) setUsersLoading(false); });
    return () => { active = false; };
  }, [selected?.id, detailsReady, accountSearch, accountRoleFilter, accountStatusFilter, accountPage, accountRefreshKey]);

  const visible = useMemo(() => organisations.filter((organisation) => {
    const query = search.toLowerCase().trim();
    return (!query || `${organisation.name} ${organisation.legalName || ""} ${organisation.slug} ${organisation.gstNumber || ""} ${organisation.contractNumber || ""} ${organisation.contactEmail || ""} ${organisation.contactPhone || ""}`.toLowerCase().includes(query)) &&
      (!statusFilter || organisation.status === statusFilter) &&
      (!provisioningFilter || organisation.provisioningStatus === provisioningFilter);
  }).sort((left, right) => sortBy === "name"
    ? left.name.localeCompare(right.name)
    : new Date(right.createdAt || 0).getTime() - new Date(left.createdAt || 0).getTime()),
  [organisations, search, statusFilter, provisioningFilter, sortBy]);
  const pagedOrganisations = visible.slice((page - 1) * pageSize, page * pageSize);
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const accountPageCount = Math.max(1, Math.ceil(accountTotal / ADMIN_ACCOUNT_PAGE_SIZE));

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

  const chooseLogo = (event, setFile, setPreview, onRemove = () => {}) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const error = logoFileError(file);
    if (error) {
      event.target.value = "";
      notify(error, "danger");
      return;
    }
    setFile(file);
    setPreview(URL.createObjectURL(file));
    onRemove();
  };

  const beginCodeChange = () => {
    if (!selected) return;
    setCodeForm(selected.slug || "");
    setCodeConfirmation("");
    setCodeDialogOpen(true);
  };

  const submitOrganisation = async (event) => {
    event.preventDefault();
    if (!creationUsernameAvailability.canSubmit || saving) return;
    setCreateErrors({});
    setSaving(true);
    try {
      const created = await createOrganisation(subscriptionPayload(form));
      let result = created;
      if (createLogoFile) {
        try {
          result = { ...created, logoUrl: await uploadAdminOrganisationLogo(created.id, createLogoFile) };
        } catch (error) {
          result = { ...created, logoUploadError: error.message || "The organisation was created, but its profile picture could not be uploaded." };
        }
      }
      setCreatedAccess(result);
      notify(result.logoUploadError || (created.provisioningStatus !== "ACTIVE"
        ? "Organisation created; provisioning is still underway."
        : created.welcomeEmailStatus === "SENT" ? "Organisation is ready and the welcome email was accepted for delivery."
          : "Organisation is ready, but the welcome email was not sent."),
      result.logoUploadError || (created.provisioningStatus === "ACTIVE" && created.welcomeEmailStatus !== "SENT") ? "danger" : "good");
      setForm(emptyOrganisation);
      setCreateLogoFile(null);
      setCreateLogoPreview("");
      setShowCreate(false);
      await load();
    } catch (error) {
      setCreateErrors(error.details?.fieldErrors || {});
      notify(error.message || "Organisation provisioning failed.", "danger");
      await load();
    } finally { setSaving(false); }
  };

  const openUsers = async (organisation) => {
    const requestId = ++openUsersRequest.current;
    setSelected(organisation);
    setDetailsLoading(true);
    setDetailsReady(false);
    setDetailsError("");
    setAuditEvents([]);
    setEditingPrimary(null);
    setPrimaryForm(null);
    setCodeForm(organisation.slug || "");
    setDetailsForm(organisationDetailsForm(organisation));
    setEditingDetails(false);
    setDetailsLogoFile(null);
    setDetailsLogoPreview("");
    setRemoveDetailsLogo(false);
    setCodeDialogOpen(false);
    setCodeConfirmation("");
    setUsers([]);
    setAccountTotal(0);
    setPrimaryManagerStatus(null);
    setAccountSearch("");
    setAccountRoleFilter("");
    setAccountStatusFilter("");
    setAccountPage(1);
    setAccountLoadError("");
    setSubscription(null);
    setEditingAccount(null);
    setAccountEditForm(null);
    setShowAccountForm(false);
    setAccount(emptyAccount);
    setUsersLoading(false);
    try {
      const current = await getOrganisation(organisation.id);
      if (requestId !== openUsersRequest.current) return;
      setSelected(current);
      setDetailsReady(true);
      setDetailsForm(organisationDetailsForm(current));
      setCodeForm(current.slug || "");
      try { setAuditEvents(await getOrganisationAudit(organisation.id)); }
      catch (error) {
        if (requestId !== openUsersRequest.current) return;
        setAuditEvents([]);
        notify(error.message || "Unable to load organisation audit history.", "danger");
      }
    } catch (error) {
      if (requestId !== openUsersRequest.current) return;
      setDetailsError(error.message || "Unable to load organisation details.");
      setDetailsReady(false);
    } finally {
      if (requestId === openUsersRequest.current) setDetailsLoading(false);
    }
  };

  useEffect(() => {
    if (!organisationId) {
      openUsersRequest.current += 1;
      if (selected) setSelected(null);
      return;
    }
    const organisation = organisations.find((item) => item.id === organisationId) || { id: organisationId };
    if (selected?.id !== organisationId) openUsers(organisation);
  }, [organisationId, organisations, selected?.id]);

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

  const openDeactivationDialog = () => {
    setDeactivationReason("");
    setDeactivationConfirmation("");
    setDeactivationStep(1);
    setDeactivationDialogOpen(true);
  };

  const confirmDeactivation = async () => {
    if (!selected || deactivating) return;
    setDeactivating(true);
    try {
      await deactivateOrganisationApi(selected.id, {
        reason: deactivationReason.trim(),
        confirmationName: deactivationConfirmation.trim(),
      });
      notify(`${selected.legalName || selected.name} was deactivated. Tenant data and history were preserved.`);
      setDeactivationDialogOpen(false);
      await load();
      onNavigate?.("/admin/organisations");
    } catch (error) {
      notify(error.message || "Unable to deactivate this organisation.", "danger");
    } finally { setDeactivating(false); }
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
      setAccountPage(1);
      setAccountRefreshKey((value) => value + 1);
      await load();
    } catch (error) { notify(error.message, "danger"); }
    finally { setSaving(false); }
  };

  const beginAccountEdit = (user) => {
    if (!selected || selected.status !== "ACTIVE" || selected.provisioningStatus !== "ACTIVE" || user.isPrimaryManager) return;
    setShowAccountForm(false);
    setAccount(emptyAccount);
    setEditingAccount(user);
    setAccountEditForm({ name: user.name, loginId: user.loginId, role: user.role });
  };

  const cancelAccountEdit = () => {
    setEditingAccount(null);
    setAccountEditForm(null);
  };

  const submitAccountEdit = async (event) => {
    event.preventDefault();
    if (!selected || !editingAccount || !accountEditForm || selected.status !== "ACTIVE" || selected.provisioningStatus !== "ACTIVE") return;
    setSaving(true);
    try {
      await updateOrganisationUser(selected.id, editingAccount.id, {
        name: accountEditForm.name,
        loginId: accountEditForm.loginId,
        role: accountEditForm.role,
      });
      cancelAccountEdit();
      setAccountRefreshKey((value) => value + 1);
      notify("Organisation account updated.");
    } catch (error) { notify(error.message || "Unable to update the organisation account.", "danger"); }
    finally { setSaving(false); }
  };

  const submitDetails = async (event) => {
    event.preventDefault();
    if (!selected || !detailsForm) return;
    setSaving(true);
    setDetailsErrors({});
    try {
      const payload = subscriptionPayload(detailsForm);
      const current = organisationDetailsForm(selected);
      const changes = Object.fromEntries(Object.entries(payload).filter(([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(current[key])));
      const hasLogoChanges = Boolean(detailsLogoFile || removeDetailsLogo);
      if (!Object.keys(changes).length && !hasLogoChanges) {
        setEditingDetails(false);
        notify("No organisation details changed.");
        return;
      }
      let latest = selected;
      if (Object.keys(changes).length) {
        const updated = await updateOrganisation(selected.id, changes);
        latest = await getOrganisation(selected.id).catch(() => ({ ...selected, ...updated }));
        setSelected((current) => ({ ...current, ...latest }));
        try { setAuditEvents(await getOrganisationAudit(selected.id)); }
        catch (error) { notify(error.message || "Organisation was saved, but its audit history could not be refreshed.", "danger"); }
      }
      if (hasLogoChanges) {
        try {
          const logoUrl = detailsLogoFile
            ? await uploadAdminOrganisationLogo(selected.id, detailsLogoFile)
            : await removeAdminOrganisationLogo(selected.id);
          latest = { ...latest, logoUrl };
          setSelected((current) => ({ ...current, logoUrl }));
          setDetailsLogoFile(null);
          setDetailsLogoPreview("");
          setRemoveDetailsLogo(false);
        } catch (error) {
          setDetailsForm(organisationDetailsForm(latest));
          notify(`Organisation details were saved, but the profile picture change failed: ${error.message || "Please retry."}`, "danger");
          return;
        }
      }
      setDetailsForm(organisationDetailsForm(latest));
      setEditingDetails(false);
      notify("Organisation details updated.");
      await load();
    } catch (error) {
      setDetailsErrors(error.details?.fieldErrors || {});
      notify(error.message || "Unable to update organisation details.", "danger");
    }
    finally { setSaving(false); }
  };

  const saveOrganisationCode = async (event) => {
    event.preventDefault();
    if (!selected || !codeAvailability.canSubmit || savingCode || codeForm === selected.slug || codeConfirmation.trim() !== selected.slug) return;
    setSavingCode(true);
    try {
      const updated = await changeOrganisationCode(selected.id, codeForm.trim().toLowerCase());
      const latest = await getOrganisation(selected.id).catch(() => updated);
      setSelected((current) => ({ ...current, ...latest }));
      setCodeForm(latest.slug);
      setAccountRefreshKey((value) => value + 1);
      setCodeDialogOpen(false);
      setCodeConfirmation("");
      await load();
      try { setAuditEvents(await getOrganisationAudit(selected.id)); } catch { /* The code update is already saved. */ }
      notify("Organisation code changed. Sign-in identity and tenant mapping are preserved.");
    } catch (error) { notify(error.message || "Unable to update the organisation code.", "danger"); }
    finally { setSavingCode(false); }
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
      setAccountRefreshKey((value) => value + 1);
      notify(`Account ${status.toLowerCase()}.`);
    } catch (error) { notify(error.message, "danger"); }
  };

  const changeUserRole = async (user, role) => {
    if (!selected || role === user.role) return;
    if (!window.confirm(`Change ${user.loginId} from ${user.role} to ${role}?`)) return;
    try {
      await updateOrganisationUser(selected.id, user.id, { role });
      setAccountRefreshKey((value) => value + 1);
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
      setEditingPrimary(null);
      setPrimaryForm(null);
      setAccountRefreshKey((value) => value + 1);
      notify("Primary manager profile updated.");
      await load();
    } catch (error) { notify(error.message || "Unable to update the primary manager profile.", "danger"); }
    finally { setSaving(false); }
  };

  const transferPrimaryManager = async (user) => {
    if (!selected || user.isPrimaryManager) return;
    if (!window.confirm(`Assign ${user.name} (${user.loginId}) as the primary manager for ${selected.name}? This explicit ownership transfer will be audited.`)) return;
    try {
      await assignPrimaryManager(selected.id, user.id);
      const refreshed = await getOrganisation(selected.id);
      setSelected(refreshed);
      setCodeForm(refreshed.slug);
      notify(`${user.name} is now the primary manager.`);
      setAccountRefreshKey((value) => value + 1);
      await load();
    } catch (error) { notify(error.message, "danger"); }
  };

  const accountOperationsUnavailable = selected?.status !== "ACTIVE" || selected?.provisioningStatus !== "ACTIVE";
  const accountFiltersActive = Boolean(accountSearch || accountRoleFilter || accountStatusFilter);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {!organisationId && <div className="dashboard-kpis">
        <Metric icon={<Building2 size={17} />} label="Organisations" value={counts.total} />
        <Metric icon={<ShieldCheck size={17} />} label="Active" value={counts.active} />
        <Metric icon={<CircleAlert size={17} />} label="Suspended" value={counts.suspended} />
        <Metric icon={<RefreshCw size={17} />} label="Pending provisioning" value={counts.pending} />
        <Metric icon={<CircleAlert size={17} />} label="Failed provisioning" value={counts.failed} />
        <Metric icon={<Users size={17} />} label="Managers" value={counts.managers} />
        <Metric icon={<Users size={17} />} label="Employee users" value={counts.users} />
        <Metric icon={<Users size={17} />} label="Viewers" value={counts.viewers} />
      </div>}

      {!organisationId && showCreate && <Panel title="Create organisation">
        <form onSubmit={submitOrganisation} className="org-form-grid">
          {createErrors.form && <p className="org-form-error" role="alert">{createErrors.form}</p>}
          <div className="org-form-divider">Organisation Profile</div>
          <Field label="Display name"><input className="lx-input" value={form.name} minLength={2} maxLength={160} required onChange={(event) => setForm((current) => ({ ...current, name: event.target.value, slug: current.slug || slugify(event.target.value) }))} /></Field>
          <Field label="Organisation code"><input className="lx-input" value={form.slug} minLength={3} maxLength={48} pattern="[a-z0-9]+(-[a-z0-9]+)*" required onChange={(event) => setForm((current) => ({ ...current, slug: event.target.value.trim().toLowerCase() }))} /><AvailabilityStatus availability={creationUsernameAvailability} /><small>Stable sign-in code, unique across the organisation registry. Changing the display name will not change this code.</small></Field>
          <Field label="Description"><textarea className="lx-input" rows={3} maxLength={4000} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></Field>
          <div className="org-logo-panel org-form-wide">
            <div className="org-logo-preview" aria-label="Organisation profile picture preview">{createLogoPreview ? <img src={createLogoPreview} alt="Selected organisation profile picture" /> : <Building2 size={34} />}</div>
            <div className="org-logo-controls"><p>Optional profile picture. PNG, JPEG, or WebP, up to 2 MiB.</p>
              <label className="lx-btn-secondary org-logo-file"><Image size={14} />Choose image<input type="file" accept="image/png,image/jpeg,image/webp" disabled={saving} onChange={(event) => chooseLogo(event, setCreateLogoFile, setCreateLogoPreview)} /></label>
              {createLogoFile && <div className="org-logo-selected">{createLogoFile.name} · {(createLogoFile.size / 1024).toFixed(0)} KiB</div>}
              {createLogoFile && <button className="lx-chip" type="button" disabled={saving} onClick={() => { setCreateLogoFile(null); setCreateLogoPreview(""); }}>Remove selected image</button>}
            </div>
          </div>
          <div className="org-form-divider">Business Contact</div>
          <Field label="Contact person"><input className="lx-input" value={form.contactPerson} maxLength={120} onChange={(event) => setForm((current) => ({ ...current, contactPerson: event.target.value }))} /></Field>
          <Field label="Business contact email"><input className="lx-input" type="email" value={form.contactEmail} maxLength={254} required onChange={(event) => setForm((current) => ({ ...current, contactEmail: event.target.value }))} /><small>The secure password setup email is sent here. It is separate from manager sign-in.</small></Field>
          <Field label="Business contact phone"><input className="lx-input" type="tel" value={form.contactPhone} maxLength={40} onChange={(event) => setForm((current) => ({ ...current, contactPhone: event.target.value }))} /></Field>
          <div className="org-form-divider">Legal and Registration Details</div>
          <Field label="GST number"><input className="lx-input" value={form.gstNumber} maxLength={15} pattern="[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]" title="Enter a valid 15 character GSTIN." aria-invalid={Boolean(createErrors.gstNumber)} placeholder="15 character GSTIN" onChange={(event) => setForm((current) => ({ ...current, gstNumber: event.target.value.toUpperCase() }))} />{createErrors.gstNumber && <small className="org-field-error" role="alert">{createErrors.gstNumber}</small>}</Field>
          <Field label="Legal name"><input className="lx-input" value={form.legalName} minLength={2} maxLength={200} required aria-invalid={Boolean(createErrors.legalName)} onChange={(event) => setForm((current) => ({ ...current, legalName: event.target.value }))} />{createErrors.legalName && <small className="org-field-error" role="alert">{createErrors.legalName}</small>}</Field>
          <Field label="Registered address"><textarea className="lx-input" rows={3} maxLength={2000} value={form.registeredAddress} onChange={(event) => setForm((current) => ({ ...current, registeredAddress: event.target.value }))} /></Field>
          <Field label="Billing address"><textarea className="lx-input" rows={3} maxLength={2000} value={form.billingAddress} onChange={(event) => setForm((current) => ({ ...current, billingAddress: event.target.value }))} /></Field>
          <div className="org-form-divider">Contract Details</div>
          <Field label="Contract number"><input className="lx-input" value={form.contractNumber} maxLength={120} onChange={(event) => setForm((current) => ({ ...current, contractNumber: event.target.value }))} /></Field>
          <Field label="Contract status"><select className="lx-input" value={form.contractStatus} onChange={(event) => setForm((current) => ({ ...current, contractStatus: event.target.value }))}>{["UNSPECIFIED", "TRIAL", "ACTIVE", "EXPIRED", "CANCELLED"].map((item) => <option key={item}>{item}</option>)}</select></Field>
          <Field label="Contract start date"><input className="lx-input" type="date" value={form.contractStartDate} aria-invalid={Boolean(createErrors.contractStartDate)} onChange={(event) => setForm((current) => ({ ...current, contractStartDate: event.target.value }))} />{createErrors.contractStartDate && <small className="org-field-error" role="alert">{createErrors.contractStartDate}</small>}</Field>
          <Field label="Contract end date"><input className="lx-input" type="date" min={form.contractStartDate || undefined} value={form.contractEndDate} aria-invalid={Boolean(createErrors.contractEndDate)} onChange={(event) => setForm((current) => ({ ...current, contractEndDate: event.target.value }))} />{createErrors.contractEndDate && <small className="org-field-error" role="alert">{createErrors.contractEndDate}</small>}</Field>
          <Field label="Contract notes"><textarea className="lx-input" rows={3} maxLength={4000} value={form.contractNotes} onChange={(event) => setForm((current) => ({ ...current, contractNotes: event.target.value }))} /></Field>
          <SubscriptionFields values={form} onChange={setForm} />
          <div className="org-form-divider">Automatically provisioned primary manager</div>
          <Field label="Primary manager name"><input className="lx-input" value={form.managerName} maxLength={120} required onChange={(event) => setForm((current) => ({ ...current, managerName: event.target.value }))} /></Field>
          <p className="org-access-note">Leadgerix creates the initial manager account using the organisation code above as its login ID. A high-entropy initial password is generated server-side and never shown or stored by Leadgerix; the manager sets their own password from the expiring setup link sent to the business contact email.</p>
          <div className="org-form-actions"><button className="lx-btn-primary" disabled={saving || !creationUsernameAvailability.canSubmit}>{saving ? "Provisioning…" : "Create organisation"}</button><button className="lx-chip" type="button" disabled={saving} onClick={() => setShowCreate(false)}>Cancel</button></div>
        </form>
      </Panel>}

      {!organisationId && createdAccess && <Panel title="Initial account access" right={<div className="org-heading-actions"><button className="lx-chip" onClick={() => onNavigate?.(`/admin/organisations/${createdAccess.id}`)}>Open organisation</button><button className="lx-icon-btn" aria-label="Dismiss account confirmation" onClick={() => setCreatedAccess(null)}>×</button></div>}>
        <div className="org-detail-summary">
          <span><small>Organisation</small><strong>{createdAccess.name}</strong></span>
          <span><small>Organisation code</small><strong>{createdAccess.slug}</strong></span>
          <span><small>Primary manager</small><strong>{createdAccess.primaryManagerName || form.managerName || "Created"}</strong></span>
          <span><small>Official email</small><strong>{createdAccess.contactEmail || "Not provided"}</strong></span>
          <span><small>Provisioning</small><strong>{statusLabel(createdAccess.provisioningStatus)}</strong></span>
          <span><small>Welcome email</small><strong>{statusLabel(createdAccess.welcomeEmailStatus)}</strong></span>
        </div>
        <p className={`org-access-note${createdAccess.welcomeEmailStatus === "SENT" ? " success" : " warning"}`}>{welcomeEmailMessage(createdAccess.welcomeEmailStatus, createdAccess.welcomeEmailDeliveryError)}</p>
        {createdAccess.logoUploadError && <p className="org-access-note warning" role="alert">{createdAccess.logoUploadError} Open the organisation details to retry the upload.</p>}
      </Panel>}

      {organisationId && (selected && detailsReady && !detailsError ? <Panel title={`${selected.name} · Organisation details`} right={<div className="org-heading-actions"><button className="lx-chip" onClick={() => onNavigate?.("/admin/organisations")}><ArrowLeft size={14} /> Organisations</button><button className="lx-chip" disabled={sendingWelcome || !selected.contactEmail || selected.status !== "ACTIVE"} onClick={resendWelcomeEmail}><Mail size={14} /> {sendingWelcome ? "Sending…" : "Resend Welcome Email"}</button><button className="lx-chip" disabled={selected.status === "INACTIVE"} onClick={() => { if (editingDetails) { setEditingDetails(false); setDetailsLogoFile(null); setDetailsLogoPreview(""); setRemoveDetailsLogo(false); } else { setDetailsForm(organisationDetailsForm(selected)); setDetailsErrors({}); setDetailsLogoFile(null); setDetailsLogoPreview(""); setRemoveDetailsLogo(false); setEditingDetails(true); } }}>{editingDetails ? "Cancel edit" : "Edit Organisation"}</button>{selected.status === "ACTIVE" && selected.provisioningStatus === "ACTIVE" && <button className="lx-btn-primary" onClick={() => { setShowAccountForm(!showAccountForm); setAccount(emptyAccount); cancelAccountEdit(); setEditingDetails(false); }}><Plus size={14} /> {showAccountForm ? "Close account form" : "Create account"}</button>}{["ACTIVE", "SUSPENDED"].includes(selected.status) && selected.provisioningStatus === "ACTIVE" && <button className="lx-chip danger" onClick={openDeactivationDialog}><Power size={14} /> Deactivate Organisation</button>}</div>}>
        <div className="org-detail-summary"><span><small>Primary manager</small><strong>{selected.primaryManagerName || "Not assigned"}</strong></span><span><small>Organisation code</small><strong>{selected.slug}</strong></span><span><small>Subscription</small><strong>{statusLabel(selected.subscriptionPlanId || "silver")} · {statusLabel(selected.subscriptionStatus || "ACTIVE")}</strong></span><span><small>Business contact</small><strong>{selected.contactEmail || selected.contactPhone || "Not provided"}</strong></span><span><small>Welcome email</small><strong>{statusLabel(selected.welcomeEmailStatus)}</strong></span><span><small>Last activity</small><strong>{formatDate(selected.lastActivityAt)}</strong></span></div>
        <div className="org-info-grid">
          <section className="org-info-section"><h3>Organisation Profile</h3><div className="org-detail-logo">{selected.logoUrl ? <img src={selected.logoUrl} alt={`${selected.name} profile picture`} /> : <Building2 size={28} />}</div><InfoItem label="Display name" value={selected.name} /><InfoItem label="Organisation code" value={selected.slug} /><InfoItem label="Description" value={selected.description} /><button className="lx-chip" disabled={selected.status !== "ACTIVE" || selected.provisioningStatus !== "ACTIVE"} onClick={beginCodeChange}>Change Organisation Code</button></section>
          <section className="org-info-section"><h3>Business Contact</h3><InfoItem label="Contact person" value={selected.contactPerson} /><InfoItem label="Business contact email" value={selected.contactEmail} /><InfoItem label="Business contact phone" value={selected.contactPhone} /></section>
          <section className="org-info-section"><h3>Legal and Registration</h3><InfoItem label="Legal name" value={selected.legalName} /><InfoItem label="GST number" value={selected.gstNumber} /><InfoItem label="Registered address" value={selected.registeredAddress} /><InfoItem label="Billing address" value={selected.billingAddress} /></section>
          <section className="org-info-section"><h3>Contract Details</h3><InfoItem label="Contract number" value={selected.contractNumber} /><InfoItem label="Contract status" value={statusLabel(selected.contractStatus)} /><InfoItem label="Contract start" value={formatDate(selected.contractStartDate)} /><InfoItem label="Contract end" value={formatDate(selected.contractEndDate)} /><InfoItem label="Contract notes" value={selected.contractNotes} /></section>
          <section className="org-info-section"><h3>System Information</h3><InfoItem label="Organisation status" value={statusLabel(selected.status)} /><InfoItem label="Provisioning status" value={statusLabel(selected.provisioningStatus)} /><InfoItem label="Primary manager status" value={statusLabel(primaryManagerStatus || "Not available")} /><InfoItem label="Created" value={formatDate(selected.createdAt)} /><InfoItem label="Deactivated at" value={formatDate(selected.deactivatedAt)} /><InfoItem label="Last updated" value={formatDate(selected.updatedAt)} /></section>
        </div>
        {selected.status === "INACTIVE" && <p className="org-access-note warning">This organisation is deactivated. Access is disabled and its tenant records remain preserved.</p>}
        {subscription && <SubscriptionUsage subscription={subscription} />}
        {editingDetails && detailsForm && <form onSubmit={submitDetails} className="org-account-form">
          {detailsErrors.form && <p className="org-form-error" role="alert">{detailsErrors.form}</p>}
          <div className="org-form-divider">Organisation Profile</div>
          <Field label="Display name"><input className="lx-input" value={detailsForm.name} minLength={2} maxLength={160} required onChange={(event) => setDetailsForm((current) => ({ ...current, name: event.target.value }))} /></Field>
          <Field label="Description"><textarea className="lx-input" rows={3} maxLength={4000} value={detailsForm.description} onChange={(event) => setDetailsForm((current) => ({ ...current, description: event.target.value }))} /></Field>
          <div className="org-logo-panel org-form-wide">
            <div className="org-logo-preview" aria-label="Organisation profile picture preview">{detailsLogoPreview ? <img src={detailsLogoPreview} alt="Selected organisation profile picture" /> : !removeDetailsLogo && selected.logoUrl ? <img src={selected.logoUrl} alt={`${selected.name} profile picture`} /> : <Building2 size={34} />}</div>
            <div className="org-logo-controls"><p>PNG, JPEG, or WebP. Maximum size is 2 MiB. The image stays private and uses a short-lived display link.</p>
              <label className="lx-btn-secondary org-logo-file"><Image size={14} />Choose image<input type="file" accept="image/png,image/jpeg,image/webp" disabled={saving} onChange={(event) => chooseLogo(event, setDetailsLogoFile, setDetailsLogoPreview, () => setRemoveDetailsLogo(false))} /></label>
              {detailsLogoFile && <div className="org-logo-selected">{detailsLogoFile.name} · {(detailsLogoFile.size / 1024).toFixed(0)} KiB</div>}
              {detailsLogoFile && <button className="lx-chip" type="button" disabled={saving} onClick={() => { setDetailsLogoFile(null); setDetailsLogoPreview(""); }}>Discard selected image</button>}
              {selected.logoUrl && !detailsLogoFile && !removeDetailsLogo && <button className="lx-chip danger" type="button" disabled={saving} onClick={() => setRemoveDetailsLogo(true)}><Trash2 size={14} />Remove profile picture</button>}
              {removeDetailsLogo && <button className="lx-chip" type="button" disabled={saving} onClick={() => setRemoveDetailsLogo(false)}>Keep current picture</button>}
            </div>
          </div>
          <div className="org-form-divider">Business Contact</div>
          <Field label="Contact person"><input className="lx-input" value={detailsForm.contactPerson} maxLength={120} onChange={(event) => setDetailsForm((current) => ({ ...current, contactPerson: event.target.value }))} /></Field>
          <Field label="Business contact email"><input className="lx-input" type="email" value={detailsForm.contactEmail} maxLength={254} onChange={(event) => setDetailsForm((current) => ({ ...current, contactEmail: event.target.value }))} /><small>Changes here do not change the primary manager's authentication email.</small></Field>
          <Field label="Business contact phone"><input className="lx-input" type="tel" value={detailsForm.contactPhone} maxLength={40} onChange={(event) => setDetailsForm((current) => ({ ...current, contactPhone: event.target.value }))} /></Field>
          <div className="org-form-divider">Legal and Registration · Leadgerix managed</div>
          <Field label="GST number"><input className="lx-input" value={detailsForm.gstNumber} maxLength={15} pattern="[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]" title="Enter a valid 15 character GSTIN." aria-invalid={Boolean(detailsErrors.gstNumber)} onChange={(event) => setDetailsForm((current) => ({ ...current, gstNumber: event.target.value.toUpperCase() }))} />{detailsErrors.gstNumber && <small className="org-field-error" role="alert">{detailsErrors.gstNumber}</small>}</Field>
          <Field label="Legal name"><input className="lx-input" value={detailsForm.legalName} minLength={2} maxLength={200} required aria-invalid={Boolean(detailsErrors.legalName)} onChange={(event) => setDetailsForm((current) => ({ ...current, legalName: event.target.value }))} />{detailsErrors.legalName && <small className="org-field-error" role="alert">{detailsErrors.legalName}</small>}</Field>
          <Field label="Registered address"><textarea className="lx-input" rows={3} maxLength={2000} value={detailsForm.registeredAddress} onChange={(event) => setDetailsForm((current) => ({ ...current, registeredAddress: event.target.value }))} /></Field>
          <Field label="Billing address"><textarea className="lx-input" rows={3} maxLength={2000} value={detailsForm.billingAddress} onChange={(event) => setDetailsForm((current) => ({ ...current, billingAddress: event.target.value }))} /></Field>
          <div className="org-form-divider">Contract Details · Leadgerix managed</div>
          <Field label="Contract number"><input className="lx-input" value={detailsForm.contractNumber} maxLength={120} onChange={(event) => setDetailsForm((current) => ({ ...current, contractNumber: event.target.value }))} /></Field>
          <Field label="Contract status"><select className="lx-input" value={detailsForm.contractStatus} onChange={(event) => setDetailsForm((current) => ({ ...current, contractStatus: event.target.value }))}>{["UNSPECIFIED", "TRIAL", "ACTIVE", "EXPIRED", "CANCELLED"].map((item) => <option key={item}>{item}</option>)}</select></Field>
          <Field label="Contract start date"><input className="lx-input" type="date" value={detailsForm.contractStartDate} aria-invalid={Boolean(detailsErrors.contractStartDate)} onChange={(event) => setDetailsForm((current) => ({ ...current, contractStartDate: event.target.value }))} />{detailsErrors.contractStartDate && <small className="org-field-error" role="alert">{detailsErrors.contractStartDate}</small>}</Field>
          <Field label="Contract end date"><input className="lx-input" type="date" min={detailsForm.contractStartDate || undefined} value={detailsForm.contractEndDate} aria-invalid={Boolean(detailsErrors.contractEndDate)} onChange={(event) => setDetailsForm((current) => ({ ...current, contractEndDate: event.target.value }))} />{detailsErrors.contractEndDate && <small className="org-field-error" role="alert">{detailsErrors.contractEndDate}</small>}</Field>
          <Field label="Contract notes"><textarea className="lx-input" rows={3} maxLength={4000} value={detailsForm.contractNotes} onChange={(event) => setDetailsForm((current) => ({ ...current, contractNotes: event.target.value }))} /></Field>
          <SubscriptionFields values={detailsForm} onChange={setDetailsForm} />
          <div className="org-form-actions"><button className="lx-btn-primary" disabled={saving}>{saving ? "Saving…" : "Save details"}</button><button className="lx-chip" type="button" disabled={saving} onClick={() => { setEditingDetails(false); setDetailsLogoFile(null); setDetailsLogoPreview(""); setRemoveDetailsLogo(false); }}>Cancel</button></div>
        </form>}
        {showAccountForm && <AccountEditor
          title={`Create an account in ${selected.name}`}
          account={account}
          onChange={setAccount}
          onSubmit={submitAccount}
          onCancel={() => { setShowAccountForm(false); setAccount(emptyAccount); }}
          saving={saving}
          roleOptions={platformAccountRoleOptions}
          passwordMode="required"
          loginIdNote="Sign-in identity uses this login ID together with the selected organisation code."
          scopeNote={`This creates access only in ${selected.name}. Platform Admin is a separate system role and cannot be assigned to an organisation account.`}
        />}
        {editingAccount && accountEditForm && <AccountEditor
          title={`Edit ${editingAccount.loginId} in ${selected.name}`}
          account={accountEditForm}
          onChange={setAccountEditForm}
          onSubmit={submitAccountEdit}
          onCancel={cancelAccountEdit}
          editing
          saving={saving}
          roleOptions={platformAccountRoleOptions}
          loginIdNote="Login ID changes apply only in this organisation."
          scopeNote={`Only ${selected.name}'s account is being changed. The protected primary manager account must use the separate owner-managed workflows.`}
        />}
        <section className="org-accounts-section" aria-labelledby="org-accounts-title">
          <div className="org-accounts-heading"><h3 id="org-accounts-title">Team access · {accountTotal} accounts</h3><span>{selected.name} only</span></div>
          <AccountFilters
            search={accountSearch}
            role={accountRoleFilter}
            status={accountStatusFilter}
            onSearchChange={(value) => { setAccountPage(1); setAccountSearch(value); }}
            onRoleChange={(value) => { setAccountPage(1); setAccountRoleFilter(value); }}
            onStatusChange={(value) => { setAccountPage(1); setAccountStatusFilter(value); }}
            onRefresh={() => setAccountRefreshKey((value) => value + 1)}
            onClear={() => { setAccountSearch(""); setAccountRoleFilter(""); setAccountStatusFilter(""); setAccountPage(1); }}
            roleOptions={platformAccountFilterRoleOptions}
            searchLabel="Search organisation accounts"
            refreshLabel="Refresh organisation accounts"
          />
          <p className="org-permission-note"><ShieldCheck size={15} /> This account list is scoped to {selected.name}. Use the organisation registry to manage accounts in another organisation. The Platform Admin owner is a separate protected system account.</p>
          {usersLoading ? <div className="lx-empty" role="status">Loading organisation accounts…</div> : accountLoadError ? <div className="lx-empty" role="alert">{accountLoadError}<button className="lx-chip" onClick={() => setAccountRefreshKey((value) => value + 1)}>Retry</button></div> : users.length ? <div className="lx-table-wrap"><table className="lx-table responsive-cards"><thead><tr><th>Name</th><th>Login ID</th><th>Role</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td data-label="Name"><strong>{user.name}</strong>{user.isPrimaryManager && <span className="primary-manager-badge"><ShieldCheck size={12} />Primary manager</span>}</td><td data-label="Login ID">{user.loginId}</td><td data-label="Role"><select className="lx-input" value={user.role} disabled={user.isPrimaryManager || accountOperationsUnavailable} onChange={(event) => { const role = event.target.value; event.target.value = user.role; changeUserRole(user, role); }} aria-label={`Change role for ${user.loginId}`}>{displayedRoles.map((role) => <option key={role}>{role}</option>)}</select></td><td data-label="Status"><span className={`status-chip ${user.status !== "ACTIVE" ? "muted" : ""}`}>{user.status}</span></td><td data-label="Created">{formatDate(user.createdAt)}</td><td data-label="Actions">{accountOperationsUnavailable ? <span className="muted">Unavailable while the organisation is not active and provisioned.</span> : <div className="org-heading-actions">{user.isPrimaryManager ? <button className="lx-chip" onClick={() => editPrimaryProfile(user)}>Edit profile</button> : <><button className="lx-chip" onClick={() => beginAccountEdit(user)}><Pencil size={13} />Edit</button><button className="lx-chip" onClick={() => toggleUser(user)}>{user.status === "ACTIVE" ? "Deactivate" : "Activate"}</button></>}<button className="lx-chip" onClick={() => resetUserPassword(user)}>Email reset link</button>{!user.isPrimaryManager && user.status === "ACTIVE" && user.role === "MANAGER" && <button className="lx-chip" onClick={() => transferPrimaryManager(user)}>Make primary</button>}</div>}</td></tr>)}</tbody></table></div> : <div className="lx-empty">{accountFiltersActive ? "No matching accounts in this organisation." : "No accounts found for this organisation."}</div>}
          {accountPageCount > 1 && !usersLoading && !accountLoadError && <div className="org-pagination"><span>Page {accountPage} of {accountPageCount} · {accountTotal} matching accounts</span><div><button type="button" className="lx-icon-btn" disabled={accountPage <= 1} onClick={() => setAccountPage((value) => value - 1)} aria-label="Previous account page"><ChevronLeft size={16} /></button><button type="button" className="lx-icon-btn" disabled={accountPage >= accountPageCount} onClick={() => setAccountPage((value) => value + 1)} aria-label="Next account page"><ChevronRight size={16} /></button></div></div>}
        </section>
        {editingPrimary && primaryForm && <form onSubmit={savePrimaryProfile} className="org-account-form org-primary-manager-form">
          <Field label="Primary manager name"><input className="lx-input" value={primaryForm.name} maxLength={120} required onChange={(event) => setPrimaryForm((current) => ({ ...current, name: event.target.value }))} /></Field>
          <button className="lx-btn-primary" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button>
          <button className="lx-chip" type="button" disabled={saving} onClick={() => { setEditingPrimary(null); setPrimaryForm(null); }}>Cancel</button>
        </form>}
        <Panel title="Audit history">
          {auditEvents.length ? <div className="org-audit-list">{auditEvents.map((event) => <article key={event.id} className="org-audit-entry">
            <div><strong>{statusLabel(event.action)}</strong><span>{formatDate(event.createdAt)} · {event.actorName}</span></div>
            <p>{event.description}</p>
            {event.metadata?.reason && <blockquote><strong>Admin reason:</strong> {event.metadata.reason}</blockquote>}
            {event.metadata?.previousCode && event.metadata?.code && <small>Code changed: {event.metadata.previousCode} → {event.metadata.code}</small>}
            {event.metadata?.fields?.length > 0 && <small>Updated fields: {event.metadata.fields.join(", ")}</small>}
            {event.metadata?.outcome && <small>Outcome: {statusLabel(event.metadata.outcome)}{event.metadata.errorCode ? ` · ${event.metadata.errorCode}` : ""}</small>}
          </article>)}</div> : <div className="lx-empty">No platform audit events have been recorded for this organisation.</div>}
        </Panel>
      </Panel> : <Panel title="Organisation details"><div className="lx-empty" role={detailsError || loadError ? "alert" : "status"}>{detailsError || loadError || (loading || detailsLoading ? "Loading organisation details…" : "This organisation could not be found.")}{(detailsError || loadError) && <button className="lx-chip" onClick={() => { setDetailsError(""); load(); const found = organisations.find((item) => item.id === organisationId); openUsers(found || { id: organisationId }); }}>Retry</button>}</div></Panel>)}

      {codeDialogOpen && selected && <div className="org-modal-backdrop">
        <section className="org-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="org-code-title">
          <div className="org-confirm-heading"><span className="org-code-icon"><Building2 size={18} /></span><div><h2 id="org-code-title">Change Organisation Code</h2><p>{selected.name}</p></div></div>
          <p className="org-access-note">The code is the organisation's stable sign-in identifier. This workflow updates the authentication address mapping for organisation accounts while preserving each account login ID, the organisation ID, tenant schema, users, products, contracts, and history.</p>
          <Field label="Current organisation code"><input className="lx-input" value={selected.slug} readOnly /></Field>
          <Field label="Proposed new organisation code"><input className="lx-input" value={codeForm} minLength={3} maxLength={48} pattern="[a-z0-9]+(-[a-z0-9]+)*" required autoComplete="off" onChange={(event) => setCodeForm(event.target.value.trim().toLowerCase())} /><AvailabilityStatus availability={codeAvailability} /></Field>
          <Field label={`Type the current code “${selected.slug}” to confirm`}><input className="lx-input" value={codeConfirmation} autoComplete="off" onChange={(event) => setCodeConfirmation(event.target.value)} /></Field>
          <div className="org-form-actions"><button className="lx-chip" type="button" disabled={savingCode} onClick={() => { setCodeDialogOpen(false); setCodeConfirmation(""); }}>Cancel</button><button className="lx-btn-primary" disabled={savingCode || codeForm === selected.slug || !codeAvailability.canSubmit || codeConfirmation.trim() !== selected.slug} onClick={saveOrganisationCode}>{savingCode ? "Updating code…" : "Confirm code change"}</button></div>
        </section>
      </div>}

      {deactivationDialogOpen && selected && <div className="org-modal-backdrop">
        <section className="org-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="org-deactivation-title">
          <div className="org-confirm-heading"><span className="org-danger-icon"><Power size={18} /></span><div><h2 id="org-deactivation-title">Deactivate Organisation</h2><p>{selected.legalName || selected.name}</p></div></div>
          <p className="org-deactivation-warning">This disables sign-in and normal tenant operations. Organisation data, users, contracts, and historical audit records remain preserved.</p>
          {deactivationStep === 1 ? <>
            <Field label="Reason for deactivation"><textarea className="lx-input" rows={4} minLength={10} maxLength={1000} required value={deactivationReason} onChange={(event) => setDeactivationReason(event.target.value)} placeholder="Explain why this organisation is being deactivated…" /><small>Enter 10 to 1,000 characters. The reason is saved to the platform audit history.</small></Field>
            <div className="org-deletion-policy">Permanent deletion is reserved for a separate guarded retention and tenant teardown workflow. It is not available from this deactivation action.</div>
            <div className="org-form-actions"><button className="lx-chip" onClick={() => setDeactivationDialogOpen(false)}>Cancel</button><button className="lx-btn-primary danger-action" disabled={deactivationReason.trim().length < 10 || deactivationReason.trim().length > 1000} onClick={() => setDeactivationStep(2)}>Continue</button></div>
          </> : <>
            <p>Confirm that you want to deactivate <strong>{selected.legalName || selected.name}</strong>. Sign-in will stop and tenant data will remain preserved.</p>
            <Field label={`Type “${selected.legalName || selected.name}” to confirm`}><input className="lx-input" autoComplete="off" value={deactivationConfirmation} onChange={(event) => setDeactivationConfirmation(event.target.value)} /></Field>
            <div className="org-delete-reason-preview"><strong>Reason</strong><p>{deactivationReason.trim()}</p></div>
            <div className="org-form-actions"><button className="lx-chip" disabled={deactivating} onClick={() => setDeactivationDialogOpen(false)}>Cancel</button><button className="lx-chip" disabled={deactivating} onClick={() => setDeactivationStep(1)}>Back</button><button className="lx-btn-primary danger-action" disabled={deactivating || deactivationConfirmation.trim() !== (selected.legalName || selected.name) || deactivationReason.trim().length < 10} onClick={confirmDeactivation}>{deactivating ? "Deactivating…" : "Confirm deactivation"}</button></div>
          </>}
        </section>
      </div>}
      {!organisationId && <Panel title="Organisation registry" right={<div style={{ display: "flex", gap: 8 }}><button className="lx-btn-primary" onClick={() => setShowCreate((value) => !value)}><Plus size={14} /> Create organisation</button><button className="lx-icon-btn" aria-label="Refresh organisations" onClick={load}><RefreshCw size={14} /></button></div>}>
        <div className="user-filters">
          <input className="lx-input" placeholder="Search organisation, legal name, code, GST, or contract…" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search organisations" />
          <select className="lx-input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by status"><option value="">All statuses</option>{["ACTIVE", "SUSPENDED", "PENDING", "INACTIVE"].map((status) => <option key={status}>{status}</option>)}</select>
          <select className="lx-input" value={provisioningFilter} onChange={(event) => setProvisioningFilter(event.target.value)} aria-label="Filter by provisioning status"><option value="">All provisioning</option>{["ACTIVE", "PENDING", "PROVISIONING", "FAILED"].map((status) => <option key={status}>{status}</option>)}</select>
          <select className="lx-input" value={sortBy} onChange={(event) => setSortBy(event.target.value)} aria-label="Sort organisations"><option value="created">Newest first</option><option value="name">Name A to Z</option></select>
        </div>
        {loadError ? <div className="lx-empty" role="alert">{loadError}<button className="lx-chip" onClick={load}>Retry</button></div> : loading ? <div className="lx-empty">Loading organisations…</div> : visible.length === 0 ? <div className="users-empty-state"><span className="backup-icon"><Building2 size={20} /></span><h3>{organisations.length ? "No matching organisations" : "No organisations yet"}</h3><p>Create an organisation and provision its first manager account.</p></div> : <div className="lx-table-wrap"><table className="lx-table responsive-cards"><thead><tr><th>Organisation</th><th>Legal name</th><th>Code / GST</th><th>Contract</th><th>Status</th><th>Subscription</th><th>Accounts</th><th>Created</th><th>Actions</th></tr></thead><tbody>{pagedOrganisations.map((organisation) => <tr key={organisation.id}>
          <td data-label="Organisation"><div className="org-table-identity">{organisation.logoUrl ? <img src={organisation.logoUrl} alt="" /> : <span><Building2 size={16} /></span>}<div><strong>{organisation.name}</strong>{organisation.provisioningError && <small className="org-provisioning-error">{organisation.provisioningError}</small>}</div></div></td>
          <td data-label="Legal name">{organisation.legalName || "—"}</td>
          <td data-label="Code / GST">{organisation.slug}<small>{organisation.gstNumber || "GST not provided"}</small></td>
          <td data-label="Contract">{organisation.contractNumber || "—"}<small>{statusLabel(organisation.contractStatus || "UNSPECIFIED")}</small></td>
          <td data-label="Status"><span className={`status-chip ${organisation.status !== "ACTIVE" ? "muted" : ""}`}>{statusLabel(organisation.status)}</span><small className={`status-chip ${organisation.provisioningStatus !== "ACTIVE" ? "muted" : ""}`}>{statusLabel(organisation.provisioningStatus)}</small></td>
          <td data-label="Subscription"><span>{statusLabel(organisation.subscriptionPlanId || "silver")}</span><small className={`status-chip ${["ACTIVE", "TRIAL"].includes(organisation.subscriptionStatus || "ACTIVE") ? "" : "muted"}`}>{statusLabel(organisation.subscriptionStatus || "ACTIVE")}</small></td>
          <td data-label="Accounts">{organisation.accountCount ?? 0}<small>{organisation.managerCount ?? 0} managers · {organisation.userCount ?? 0} users · {organisation.viewerCount ?? 0} viewers</small></td>
          <td data-label="Created">{formatDate(organisation.createdAt)}</td>
          <td data-label="Actions"><div className="org-table-actions"><button className="lx-chip" onClick={() => onNavigate?.(`/admin/organisations/${organisation.id}`)}><Users size={13} /> Details</button>{["ACTIVE", "SUSPENDED", "INACTIVE"].includes(organisation.status) && <button className="lx-chip" onClick={() => changeStatus(organisation)}>{organisation.status === "ACTIVE" ? "Suspend" : "Activate"}</button>}</div></td>
        </tr>)}</tbody></table></div>}
        {visible.length > pageSize && <div className="org-pagination"><span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, visible.length)} of {visible.length}</span><div><button className="lx-icon-btn" disabled={page <= 1} aria-label="Previous organisations" onClick={() => setPage((value) => value - 1)}>‹</button><button className="lx-icon-btn" disabled={page >= pageCount} aria-label="Next organisations" onClick={() => setPage((value) => value + 1)}>›</button></div></div>}
      </Panel>}
    </div>
  );
}

function Field({ label, children }) {
  return <label className="lx-label">{label}{children}</label>;
}

function InfoItem({ label, value }) {
  return <div className="org-info-item"><small>{label}</small><strong>{value || "—"}</strong></div>;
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
