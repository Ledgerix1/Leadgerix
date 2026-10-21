import { createClient } from "npm:@supabase/supabase-js@2";
import postgres from "npm:postgres@3";
import { authEmailForLogin, isActiveTenantIdentity, normalizeOrganisationSlug, tenantRolePermissions, tenantSchemaName } from "../_shared/tenantIdentity.js";
import { getUserPublicRequest, listUserPublicRequests, userRequestGroups } from "../_shared/publicRequestHistory.js";
import { buildAccountRecoveryEmail, buildWelcomeEmail, generateInitialAccountPassword, resolvePrimaryManagerUsername } from "../_shared/organisationAccess.js";
import {
  canChangePrimaryManagerAccount,
  canCreateOrganisationAccountRole,
  canManageOrganisationAccounts as canManageAccounts,
  canManageOrganisationAccountTarget,
  inspectOrganisationLogo,
  validateOrganisationDeactivation,
  validateOrganisationProfile,
} from "../_shared/organisationAdmin.js";
import { MAX_PROFILE_PICTURE_BYTES, normalizeOrganisationUsername, validateMyProfile } from "../_shared/userProfile.js";
import {
  ACCOUNT_CATEGORIES,
  assessProspectiveUsage,
  assessSubscriptionCapacity,
  resolveEffectivePlan,
  subscriptionUsageSummary,
  validateCustomQuantities,
} from "../_shared/subscriptionPlans.js";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const publishableKeys = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const databaseUrl = Deno.env.get("LEDGERIX_DATABASE_URL");
const database = databaseUrl
  ? postgres(databaseUrl, { max: 2, prepare: false, idle_timeout: 20, connect_timeout: 10 })
  : null;

function getDefaultKey(rawKeys: string | undefined) {
  if (!rawKeys) return null;
  try {
    const keys = JSON.parse(rawKeys) as Record<string, string>;
    return keys.default ?? null;
  } catch (error) {
    console.error("Unable to parse Supabase Edge Function API keys:", error);
    return null;
  }
}

const publishableKey = getDefaultKey(publishableKeys);
const secretKey = getDefaultKey(secretKeys);
const supabaseAuth = supabaseUrl && publishableKey
  ? createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  : null;
const supabaseAdmin = supabaseUrl && secretKey
  ? createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  : null;

const allowedOrigins = new Set([
  "http://localhost:5173",
  "https://01harshitshukla.github.io",
  ...(Deno.env.get("APP_ORIGINS") ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
]);

const loginEmail = authEmailForLogin;
const roles = ["MANAGER", "USER", "VIEWER"] as const;

const organisationIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function publicOrganisation(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    provisioningStatus: row.provisioning_status,
    provisioningError: row.provisioning_error,
    contactPerson: row.contact_person,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    description: row.description ?? null,
    logoObjectPath: row.logo_object_path ?? null,
    logoUrl: row.logo_url ?? null,
    gstNumber: row.gst_number ?? null,
    legalName: row.legal_name ?? null,
    registeredAddress: row.registered_address ?? null,
    billingAddress: row.billing_address ?? null,
    contractNumber: row.contract_number ?? null,
    contractStartDate: row.contract_start_date ?? null,
    contractEndDate: row.contract_end_date ?? null,
    contractStatus: row.contract_status ?? "UNSPECIFIED",
    contractNotes: row.contract_notes ?? null,
    subscriptionPlanId: row.subscription_plan_id ?? "silver",
    subscriptionStatus: row.subscription_status ?? "ACTIVE",
    subscriptionEntitlements: row.subscription_entitlements ?? null,
    primaryManagerName: row.primary_manager_name ?? null,
    primaryManagerLoginId: row.primary_manager_login_id ?? null,
    welcomeEmailStatus: row.welcome_email_status ?? "NOT_SENT",
    welcomeEmailLastAttemptAt: row.welcome_email_last_attempt_at ?? null,
    welcomeEmailSentAt: row.welcome_email_sent_at ?? null,
    managerCount: row.manager_count ?? 0,
    userCount: row.user_count ?? 0,
    viewerCount: row.viewer_count ?? 0,
    lastActivityAt: row.last_activity_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deactivatedAt: row.deactivated_at ?? null,
    accountCount: row.account_count,
  };
}

async function transactionFor(authUserId: string, organisationId: string, schemaName: string, callback: (tx: any) => Promise<unknown>) {
  if (!database) throw new Error("Tenant database connection is not configured.");
  if (!/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(schemaName)) {
    throw new Error("Tenant context is invalid.");
  }
  return await database.begin(async (tx: any) => {
    await tx`select set_config('app.auth_user_id', ${authUserId}, true),
      set_config('app.organisation_id', ${organisationId}, true),
      set_config('search_path', ${`pg_catalog, ${schemaName}, public`}, true)`;
    return await callback(tx);
  });
}

async function resolveIdentity(authUserId: string) {
  if (!database) return null;
  return await database.begin(async (tx: any) => {
    await tx`select set_config('app.auth_user_id', ${authUserId}, true)`;
    const platformAdmins = await tx`
      select auth_user_id, name from platform.platform_admins
      where auth_user_id = ${authUserId} and status = 'ACTIVE' limit 1
    `;
    if (platformAdmins.length) return { platformAdmin: platformAdmins[0] };

    const memberships = await tx`
      select organisation_id, user_id, login_id, is_primary_manager
      from platform.organisation_memberships where auth_user_id = ${authUserId} limit 1
    `;
    if (!memberships.length) return null;
    const membership = memberships[0];
    await tx`select set_config('app.organisation_id', ${membership.organisation_id}, true)`;
    const organisations = await tx`
      select id, name, slug, schema_name, status, provisioning_status, description,
        logo_object_path, logo_sha256, created_by, contact_person, contact_email, contact_phone,
        subscription_plan_id, subscription_status, subscription_entitlements
      from platform.organisations where id = ${membership.organisation_id} limit 1
    `;
    if (!organisations.length) return null;
    const organisation = organisations[0];
    if (!/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(organisation.schema_name)) return null;
    await tx`select set_config('search_path', ${`pg_catalog, ${organisation.schema_name}, public`}, true)`;
    const users = await tx`
      select id, auth_user_id, name, login_id, role, status, created_at, updated_at
      from users where id = ${membership.user_id} and auth_user_id = ${authUserId} limit 1
    `;
    if (!users.length) return null;
    return { membership, organisation, actor: users[0] };
  });
}

function validateOrganisationInput(body: Record<string, unknown>) {
  const optionalTextFields = [
    "contactPerson", "contactEmail", "contactPhone", "description", "gstNumber", "legalName",
    "registeredAddress", "billingAddress", "contractNumber", "contractStartDate", "contractEndDate", "contractNotes",
  ];
  if (optionalTextFields.some((key) => body[key] !== undefined && body[key] !== null && typeof body[key] !== "string")) return null;
  if (body.contractStatus !== undefined && typeof body.contractStatus !== "string") return null;
  const subscriptionPlanId = body.subscriptionPlanId === undefined ? "silver" : body.subscriptionPlanId;
  const subscriptionStatus = body.subscriptionStatus === undefined ? "ACTIVE" : body.subscriptionStatus;
  const customEntitlements = body.customEntitlements;
  if (!["silver", "gold", "platinum", "custom"].includes(String(subscriptionPlanId)) ||
    !["ACTIVE", "TRIAL", "SUSPENDED", "EXPIRED", "CANCELLED"].includes(String(subscriptionStatus))) return null;
  if (subscriptionPlanId === "custom") {
    if (Object.keys(validateCustomQuantities(customEntitlements)).length || !resolveEffectivePlan("custom", customEntitlements)) return null;
  } else if (customEntitlements !== undefined && customEntitlements !== null) return null;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const username = resolvePrimaryManagerUsername(body.slug, body.managerLoginId);
  const slug = username?.organisationUsername ?? null;
  const managerName = typeof body.managerName === "string" ? body.managerName.trim() : "";
  const managerLoginId = username?.primaryManagerLoginId ?? "";
  if (name.length < 2 || name.length > 160 || !username || body.managerPassword !== undefined) return null;
  if (!managerName || managerName.length > 120 || !isValidLoginId(managerLoginId)) return null;
  const contactPerson = typeof body.contactPerson === "string" ? body.contactPerson.trim() : "";
  const contactEmail = typeof body.contactEmail === "string" ? body.contactEmail.trim() : "";
  const contactPhone = typeof body.contactPhone === "string" ? body.contactPhone.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const gstNumber = typeof body.gstNumber === "string" ? body.gstNumber.trim().toUpperCase() : "";
  const legalName = typeof body.legalName === "string" ? body.legalName.trim() : "";
  const registeredAddress = typeof body.registeredAddress === "string" ? body.registeredAddress.trim() : "";
  const billingAddress = typeof body.billingAddress === "string" ? body.billingAddress.trim() : "";
  const contractNumber = typeof body.contractNumber === "string" ? body.contractNumber.trim() : "";
  const contractStartDate = typeof body.contractStartDate === "string" ? body.contractStartDate.trim() : "";
  const contractEndDate = typeof body.contractEndDate === "string" ? body.contractEndDate.trim() : "";
  const contractStatus = typeof body.contractStatus === "string" ? body.contractStatus : "UNSPECIFIED";
  const contractNotes = typeof body.contractNotes === "string" ? body.contractNotes.trim() : "";
  if (contactPerson.length > 120 || !contactEmail || contactEmail.length > 254 || contactPhone.length > 40) return null;
  if (description.length > 4_000 || (gstNumber && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstNumber)) ||
    legalName.length < 2 || legalName.length > 200 || registeredAddress.length > 2_000 || billingAddress.length > 2_000 ||
    contractNumber.length > 120 || contractNotes.length > 4_000 ||
    (contractStartDate && !isValidIsoDate(contractStartDate)) ||
    (contractEndDate && !isValidIsoDate(contractEndDate)) ||
    !["UNSPECIFIED", "TRIAL", "ACTIVE", "EXPIRED", "CANCELLED"].includes(contractStatus)) return null;
  if (contractStartDate && contractEndDate && contractEndDate < contractStartDate) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) return null;
  return {
    name, slug, schemaName: tenantSchemaName(slug), managerName, managerLoginId,
    contactPerson, contactEmail, contactPhone, description, gstNumber: gstNumber || null,
    legalName: legalName || null, registeredAddress: registeredAddress || null,
    billingAddress: billingAddress || null, contractNumber: contractNumber || null,
    contractStartDate: contractStartDate || null, contractEndDate: contractEndDate || null,
    contractStatus, contractNotes: contractNotes || null,
    subscriptionPlanId, subscriptionStatus,
    customEntitlements: subscriptionPlanId === "custom" ? customEntitlements : null,
  };
}

async function withPlatformAdmin<T>(authUserId: string, callback: (tx: any) => Promise<T>): Promise<T | null> {
  if (!database) throw new Error("Platform database connection is not configured.");
  return await database.begin(async (tx: any) => {
    await tx`select set_config('app.auth_user_id', ${authUserId}, true)`;
    const admins = await tx`
      select auth_user_id from platform.platform_admins
      where auth_user_id = ${authUserId} and status = 'ACTIVE' limit 1
    `;
    if (!admins.length) return null;
    await tx`select set_config('app.platform_admin', 'true', true)`;
    return await callback(tx);
  });
}

async function recordPlatformAudit(tx: any, actorAuthUserId: string, organisationId: string | null, action: string, entityType: string, entityId: string | null, description: string, metadata: Record<string, unknown> = {}) {
  await tx`insert into platform.audit_logs
    (actor_auth_user_id, organisation_id, action, entity_type, entity_id, description, metadata)
    values (${actorAuthUserId}, ${organisationId}, ${action}, ${entityType}, ${entityId}, ${description}, ${tx.json(metadata)})`;
}

function configuredAppBaseUrl() {
  const raw = Deno.env.get("APP_BASE_URL")?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname))) return null;
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

async function sendOrganisationWelcomeEmail(
  actorAuthUserId: string,
  organisationId: string,
  enforceCooldown = true,
): Promise<{ status: string; deliveryError?: string; retryAfterSeconds?: number }> {
  const context = await withPlatformAdmin(actorAuthUserId, async (tx) => {
    const [organisation] = await tx`select id, name, slug, schema_name, status, provisioning_status,
      contact_email, welcome_email_last_attempt_at
      from platform.organisations where id=${organisationId} for update`;
    if (!organisation) return { error: "NOT_FOUND" };
    if (organisation.status !== "ACTIVE" || organisation.provisioning_status !== "ACTIVE") return { error: "NOT_READY" };
    if (enforceCooldown && organisation.welcome_email_last_attempt_at) {
      const elapsedMs = Date.now() - new Date(organisation.welcome_email_last_attempt_at).getTime();
      if (Number.isFinite(elapsedMs) && elapsedMs < 60_000) {
        return { error: "RATE_LIMITED", retryAfterSeconds: Math.ceil((60_000 - elapsedMs) / 1000) };
      }
    }
    if (!/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(organisation.schema_name)) return { error: "NOT_READY" };
    const [membership] = await tx`select auth_user_id, user_id, login_id from platform.organisation_memberships
      where organisation_id=${organisationId} and is_primary_manager limit 1`;
    if (!membership?.auth_user_id || !membership.login_id) return { error: "MANAGER_NOT_FOUND" };
    await tx`select set_config('app.organisation_id', ${organisationId}, true),
      set_config('search_path', ${`pg_catalog, ${organisation.schema_name}, public`}, true)`;
    const [manager] = await tx`select id, auth_user_id, name, login_id, status from users
      where id=${membership.user_id} and auth_user_id=${membership.auth_user_id} limit 1`;
    if (!manager || manager.status !== "ACTIVE") return { error: "MANAGER_NOT_FOUND" };
    await tx`update platform.organisations set welcome_email_status='PENDING',
      welcome_email_last_attempt_at=now(), updated_at=now() where id=${organisationId}`;
    await recordPlatformAudit(tx, actorAuthUserId, organisationId, "WELCOME_EMAIL_ATTEMPTED", "ORGANISATION", organisationId,
      "Attempted to send a secure primary-manager setup or recovery email.");
    return { organisation, manager };
  });
  if (!context) return { status: "FAILED", deliveryError: "LEADGERIX_ADMIN_REQUIRED" };
  if ("error" in context) return {
    status: "FAILED",
    deliveryError: context.error,
    ...(context.retryAfterSeconds ? { retryAfterSeconds: context.retryAfterSeconds } : {}),
  };

  const finish = async (status: "SENT" | "FAILED", deliveryError?: string) => {
    try {
      await withPlatformAdmin(actorAuthUserId, async (tx) => {
        await tx`update platform.organisations set welcome_email_status=${status},
          welcome_email_sent_at=${status === "SENT" ? new Date() : null}, updated_at=now()
          where id=${organisationId}`;
        await recordPlatformAudit(tx, actorAuthUserId, organisationId,
          status === "SENT" ? "WELCOME_EMAIL_SENT" : "WELCOME_EMAIL_FAILED",
          "ORGANISATION", organisationId,
          status === "SENT" ? "The welcome email provider accepted the secure account setup email." : "The welcome email could not be delivered.",
          { provider: "RESEND", reason: deliveryError ?? null });
      });
    } catch {
      console.error("Unable to update welcome email delivery status.");
      return { status: "PENDING", deliveryError: "STATUS_UPDATE_FAILED" };
    }
    return { status, ...(deliveryError ? { deliveryError } : {}) };
  };

  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const from = Deno.env.get("RESEND_FROM_EMAIL")?.trim();
  const appBaseUrl = configuredAppBaseUrl();
  if (!apiKey || !from || !appBaseUrl) return await finish("FAILED", "EMAIL_PROVIDER_NOT_CONFIGURED");
  if (!context.organisation.contact_email) return await finish("FAILED", "OFFICIAL_EMAIL_MISSING");
  if (!supabaseAdmin) return await finish("FAILED", "AUTH_PROVIDER_NOT_CONFIGURED");

  try {
    const authEmail = loginEmail(context.manager.login_id, context.organisation.slug);
    const { data, error } = await supabaseAdmin.auth.admin.generateLink({
      type: "recovery",
      email: authEmail,
      options: { redirectTo: `${appBaseUrl}/reset-password` },
    });
    const setupUrl = data?.properties?.action_link;
    if (error || !setupUrl) return await finish("FAILED", "SETUP_LINK_GENERATION_FAILED");
    const logoUrl = Deno.env.get("LEADGERIX_LOGO_URL")?.trim() || `${appBaseUrl}/brand/leadgerix-logo-full.png`;
    const email = buildWelcomeEmail({
      organisationName: context.organisation.name,
      loginId: context.manager.login_id,
      organisationCode: context.organisation.slug,
      setupUrl,
      loginUrl: `${appBaseUrl}/login`,
      logoUrl,
    });
    const delivery = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [context.organisation.contact_email], ...email }),
    });
    if (!delivery.ok) return await finish("FAILED", "EMAIL_PROVIDER_REJECTED");
    return await finish("SENT");
  } catch {
    return await finish("FAILED", "EMAIL_PROVIDER_ERROR");
  }
}

async function sendAccountPasswordResetEmail(
  actorAuthUserId: string,
  organisationId: string,
  userId: string,
): Promise<{ status: string; deliveryError?: string; retryAfterSeconds?: number }> {
  const context = await withPlatformAdmin(actorAuthUserId, async (tx) => {
    const [organisation] = await tx`select id, name, slug, schema_name, status, provisioning_status, contact_email
      from platform.organisations where id=${organisationId}`;
    if (!organisation) return { error: "NOT_FOUND" };
    if (organisation.status !== "ACTIVE" || organisation.provisioning_status !== "ACTIVE" ||
      !/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(organisation.schema_name)) return { error: "NOT_READY" };
    await tx`select set_config('app.organisation_id', ${organisationId}, true),
      set_config('search_path', ${`pg_catalog, ${organisation.schema_name}, public`}, true)`;
    const [user] = await tx`select u.id, u.auth_user_id, u.name, u.login_id, u.status, m.is_primary_manager
      from users u join platform.organisation_memberships m
        on m.organisation_id=${organisationId} and m.user_id=u.id
      where u.id=${userId} for update of u`;
    if (!user?.auth_user_id) return { error: "USER_NOT_FOUND" };
    if (user.status !== "ACTIVE") return { error: "USER_INACTIVE" };
    const [recentAttempt] = await tx`select id from platform.audit_logs
      where organisation_id=${organisationId} and entity_type='USER' and entity_id=${userId}
        and action='PASSWORD_RESET_INITIATED' and created_at > now() - interval '60 seconds'
      limit 1`;
    if (recentAttempt) return { error: "RATE_LIMITED", retryAfterSeconds: 60 };
    await recordPlatformAudit(tx, actorAuthUserId, organisationId, "PASSWORD_RESET_INITIATED", "USER", userId,
      "Initiated a secure password recovery email.", { delivery: "RESEND", isPrimaryManager: Boolean(user.is_primary_manager) });
    return { organisation, user };
  });
  if (!context) return { status: "FAILED", deliveryError: "LEADGERIX_ADMIN_REQUIRED" };
  if ("error" in context) return {
    status: "FAILED",
    deliveryError: context.error,
    ...(context.retryAfterSeconds ? { retryAfterSeconds: context.retryAfterSeconds } : {}),
  };

  const finish = async (status: "SENT" | "FAILED", reason?: string) => {
    try {
      await withPlatformAdmin(actorAuthUserId, async (tx) => {
        await recordPlatformAudit(tx, actorAuthUserId, organisationId,
          status === "SENT" ? "PASSWORD_RESET_EMAIL_SENT" : "PASSWORD_RESET_EMAIL_FAILED",
          "USER", userId,
          status === "SENT" ? "The email provider accepted the secure password recovery email." : "The secure password recovery email could not be delivered.",
          { provider: "RESEND", reason: reason ?? null });
      });
    } catch {
      console.error("Unable to record password recovery email delivery status.");
      return { status: "PENDING", deliveryError: "STATUS_UPDATE_FAILED" };
    }
    return { status, ...(reason ? { deliveryError: reason } : {}) };
  };

  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const from = Deno.env.get("RESEND_FROM_EMAIL")?.trim();
  const appBaseUrl = configuredAppBaseUrl();
  if (!apiKey || !from || !appBaseUrl) return await finish("FAILED", "EMAIL_PROVIDER_NOT_CONFIGURED");
  if (!context.organisation.contact_email) return await finish("FAILED", "OFFICIAL_EMAIL_MISSING");
  if (!supabaseAdmin) return await finish("FAILED", "AUTH_PROVIDER_NOT_CONFIGURED");

  try {
    const { data, error } = await supabaseAdmin.auth.admin.generateLink({
      type: "recovery",
      email: loginEmail(context.user.login_id, context.organisation.slug),
      options: { redirectTo: `${appBaseUrl}/reset-password` },
    });
    const setupUrl = data?.properties?.action_link;
    if (error || !setupUrl) return await finish("FAILED", "SETUP_LINK_GENERATION_FAILED");
    const logoUrl = Deno.env.get("LEADGERIX_LOGO_URL")?.trim() || `${appBaseUrl}/brand/leadgerix-logo-full.png`;
    const email = buildAccountRecoveryEmail({
      organisationName: context.organisation.name,
      loginId: context.user.login_id,
      organisationUsername: context.organisation.slug,
      setupUrl,
      loginUrl: `${appBaseUrl}/login`,
      logoUrl,
    });
    const delivery = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [context.organisation.contact_email], ...email }),
    });
    if (!delivery.ok) return await finish("FAILED", "EMAIL_PROVIDER_REJECTED");
    return await finish("SENT");
  } catch {
    return await finish("FAILED", "EMAIL_PROVIDER_ERROR");
  }
}

type AuthIdentitySnapshot = { auth_user_id: string; login_id: string; name: string; slug: string };

async function updateOrganisationAuthIdentities(
  members: Record<string, any>[],
  previousSlug: string,
  nextSlug: string,
  primaryUserId: string,
  nextPrimaryUsername: string,
): Promise<AuthIdentitySnapshot[]> {
  if (!supabaseAdmin) throw new Error("AUTH_PROVIDER_NOT_CONFIGURED");
  const changed: AuthIdentitySnapshot[] = [];
  try {
    for (const member of members) {
      if (!member.auth_user_id) continue;
      const loginId = String(member.id) === primaryUserId ? nextPrimaryUsername : String(member.login_id);
      const result = await supabaseAdmin.auth.admin.updateUserById(member.auth_user_id, {
        email: loginEmail(loginId, nextSlug),
        email_confirm: true,
        user_metadata: { login_id: loginId, name: member.name, organisation_slug: nextSlug },
      });
      if (result.error) throw new Error("AUTH_IDENTITY_UPDATE_FAILED");
      changed.push({ auth_user_id: member.auth_user_id, login_id: String(member.login_id), name: String(member.name), slug: previousSlug });
    }
  } catch (error) {
    await restoreOrganisationAuthIdentities(changed);
    throw error;
  }
  return changed;
}

async function restoreOrganisationAuthIdentities(snapshots: AuthIdentitySnapshot[]) {
  if (!supabaseAdmin) return;
  for (const snapshot of [...snapshots].reverse()) {
    await supabaseAdmin.auth.admin.updateUserById(snapshot.auth_user_id, {
      email: loginEmail(snapshot.login_id, snapshot.slug),
      email_confirm: true,
      user_metadata: { login_id: snapshot.login_id, name: snapshot.name, organisation_slug: snapshot.slug },
    }).catch(() => undefined);
  }
}

function publicNotification(row: Record<string, any>) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    message: row.message,
    link: row.link ?? null,
    entityType: row.entity_type ?? null,
    entityId: row.entity_id ?? null,
    createdAt: row.created_at,
    readAt: row.read_at ?? null,
    metadata: row.metadata ?? {},
  };
}

async function notifyOrganisationCreatorOfProfileUpdate(
  tx: any,
  organisation: Record<string, any>,
  eventFields: string[],
) {
  if (!organisation.created_by) return;
  await tx`insert into platform.notifications
    (recipient_auth_user_id, recipient_scope, organisation_id, type, title, message,
      entity_type, entity_id, link, event_key, metadata)
    values (${organisation.created_by}, 'PLATFORM', ${organisation.id}, 'ORGANISATION_PROFILE_UPDATED',
      'Organisation Profile Updated', ${`${organisation.name} updated its organisation profile.`},
      'ORGANISATION', ${organisation.id}, '/admin/organisations', ${crypto.randomUUID()},
      ${tx.json({ fields: eventFields })})
    on conflict (recipient_auth_user_id, event_key) do nothing`;
}

async function handleNotificationApi(request: Request, authUserId: string, identity: Record<string, any>, path: string) {
  const isPlatform = Boolean(identity.platformAdmin);
  const scope = isPlatform ? "PLATFORM" : "TENANT";
  const organisationId = isPlatform ? null : String(identity.organisation.id);
  const method = request.method;
  const readPath = path.match(/^\/notifications\/([0-9a-f-]{36})\/read$/i);
  if (readPath && !organisationIdPattern.test(readPath[1])) return failure(request, 400, "Invalid notification identifier.");
  if (!((path === "/notifications" && method === "GET") ||
      (path === "/notifications/read-all" && method === "PATCH") ||
      (readPath && method === "PATCH"))) return failure(request, 404, "Notification route not found.");
  try {
    const run = async (tx: any) => {
      if (method === "GET") {
        const rows = await tx`select id, type, title, message, link, entity_type, entity_id, metadata, created_at, read_at
          from platform.notifications
          where recipient_auth_user_id=${authUserId} and recipient_scope=${scope}
            and (${organisationId}::uuid IS NULL OR organisation_id=${organisationId}::uuid)
          order by created_at desc, id desc limit 30`;
        const [count] = await tx`select count(*)::integer as unread_count from platform.notifications
          where recipient_auth_user_id=${authUserId} and recipient_scope=${scope} and read_at IS NULL
            and (${organisationId}::uuid IS NULL OR organisation_id=${organisationId}::uuid)`;
        return { notifications: rows.map(publicNotification), unreadCount: Number(count?.unread_count ?? 0) };
      }
      if (path === "/notifications/read-all") {
        const rows = await tx`update platform.notifications set read_at=now()
          where recipient_auth_user_id=${authUserId} and recipient_scope=${scope} and read_at IS NULL
            and (${organisationId}::uuid IS NULL OR organisation_id=${organisationId}::uuid)
          returning id`;
        return { updated: rows.length };
      }
      const [row] = await tx`update platform.notifications set read_at=coalesce(read_at, now())
        where id=${readPath![1]} and recipient_auth_user_id=${authUserId} and recipient_scope=${scope}
          and (${organisationId}::uuid IS NULL OR organisation_id=${organisationId}::uuid)
        returning id`;
      return row ? { updated: 1 } : { notFound: true };
    };
    const result = isPlatform
      ? await withPlatformAdmin(authUserId, run)
      : await transactionFor(authUserId, organisationId!, identity.organisation.schema_name, run);
    if (!result) return failure(request, 403, "Notification access is not available for this account.");
    if (result.notFound) return failure(request, 404, "Notification not found.");
    return response(request, result);
  } catch {
    return failure(request, 500, "Unable to load or update notifications.");
  }
}

function response(request: Request, data: unknown, status = 200) {
  const origin = request.headers.get("Origin") ?? "";
  const headers = new Headers({
    "Content-Type": "application/json",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, idempotency-key",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    Vary: "Origin",
  });
  if (allowedOrigins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers });
}

function failure(request: Request, status: number, error: string, details: Record<string, unknown> = {}) {
  return response(request, { error, ...details }, status);
}

async function activeAccountUsage(tx: any) {
  const [counts] = await tx`
    select count(*) filter (where status::text='ACTIVE' and role::text='MANAGER')::integer as managers,
      count(*) filter (where status::text='ACTIVE' and role::text='USER')::integer as users,
      count(*) filter (where status::text='ACTIVE' and role::text='VIEWER')::integer as viewers
    from users
  `;
  return { managers: Number(counts?.managers ?? 0), users: Number(counts?.users ?? 0), viewers: Number(counts?.viewers ?? 0) };
}

function publicSubscription(organisation: Record<string, any>, usage: Record<string, number>) {
  const planId = String(organisation.subscription_plan_id ?? "silver");
  const subscriptionStatus = String(organisation.subscription_status ?? "ACTIVE");
  const customEntitlements = organisation.subscription_entitlements ?? undefined;
  const summary = subscriptionUsageSummary({ planId, customEntitlements, subscriptionStatus, usage });
  return {
    planId,
    planName: summary.plan?.name ?? "Unconfigured",
    status: subscriptionStatus,
    limits: summary.plan ? Object.fromEntries(ACCOUNT_CATEGORIES.map((category) => [category, summary.plan[category]])) : null,
    usage: Object.fromEntries(ACCOUNT_CATEGORIES.map((category) => [category, summary.categories?.[category]?.used ?? 0])),
    remaining: Object.fromEntries(ACCOUNT_CATEGORIES.map((category) => [category, summary.categories?.[category]?.remaining ?? 0])),
    overLimit: !summary.withinLimits,
    overLimitCategories: summary.overLimitCategories,
    canCreateAccounts: summary.withinLimits && ["ACTIVE", "TRIAL"].includes(subscriptionStatus),
  };
}

function subscriptionFailure(request: Request, assessment: Record<string, any>) {
  return failure(request, 409, String(assessment.message ?? "This account change exceeds the current subscription."), {
    code: assessment.code,
    ...(assessment.category ? { category: assessment.category } : {}),
    ...(Number.isInteger(assessment.limit) ? { limit: assessment.limit } : {}),
    ...(Number.isInteger(assessment.current) ? { current: assessment.current } : {}),
    ...(Number.isInteger(assessment.remaining) ? { remaining: assessment.remaining } : {}),
    ...(assessment.planId ? { planId: assessment.planId } : {}),
    ...(assessment.subscriptionStatus ? { subscriptionStatus: assessment.subscriptionStatus } : {}),
  });
}

function publicUser(user: Record<string, unknown>) {
  return {
    id: user.id,
    name: user.name,
    loginId: user.login_id,
    role: user.role,
    status: user.status,
    isPrimaryManager: Boolean(user.is_primary_manager ?? user.isPrimaryManager),
    createdAt: user.created_at,
    updatedAt: user.updated_at,
  };
}

function publicRequestSummary(request: Record<string, unknown>) {
  return {
    id: request.id,
    referenceCode: request.reference_code,
    type: request.request_type,
    category: request.category,
    name: request.name,
    subject: request.subject,
    status: request.status,
    createdAt: request.created_at,
    updatedAt: request.updated_at,
  };
}

function publicRequestDetails(request: Record<string, unknown>) {
  return {
    ...publicRequestSummary(request),
    email: request.email,
    organisation: request.organisation,
    phone: request.phone,
    message: request.message,
    relatedReference: request.related_reference,
    satisfaction: request.satisfaction,
  };
}

async function handleMyPublicRequestHistory(request: Request, authUserId: string, url: URL, path: string) {
  const requestMatch = path.match(/^\/my-public-requests\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  if (path === "/my-public-requests") {
    if (request.method !== "GET") return failure(request, 405, "Method not allowed.");
    const group = (url.searchParams.get("group") ?? "") as keyof typeof userRequestGroups;
    if (!Object.hasOwn(userRequestGroups, group)) return failure(request, 400, "Choose a valid request history group.");

    const limitRaw = url.searchParams.get("limit");
    const offsetRaw = url.searchParams.get("offset");
    const limit = limitRaw === null ? 10 : Number(limitRaw);
    const offset = offsetRaw === null ? 0 : Number(offsetRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 10_000) {
      return failure(request, 400, "Choose a valid history page.");
    }

    const { data, error } = await listUserPublicRequests(supabaseAdmin!, authUserId, group, offset, limit);
    if (error) {
      console.error("Unable to load user request history:", error.message);
      return failure(request, 500, "Unable to load your request history.");
    }
    return response(request, data);
  }

  if (requestMatch) {
    if (request.method !== "GET") return failure(request, 405, "Method not allowed.");
    const { data, error } = await getUserPublicRequest(supabaseAdmin!, authUserId, requestMatch[1]);
    if (error) return failure(request, 500, "Unable to load request details.");
    if (!data) return failure(request, 404, "Request not found.");
    return response(request, { request: data });
  }

  return failure(request, 404, "Request not found.");
}

function isValidLoginId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9._-]{3,60}$/i.test(value.trim());
}

function isValidIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function readLimitedText(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function readLimitedBytes(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function readJsonObject(request: Request, maxBytes = 12_000): Promise<Record<string, unknown> | null> {
  const raw = await readLimitedText(request, maxBytes);
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function myProfileResponse(row: Record<string, any>, identity: Record<string, any>, profilePictureUrl: string | null) {
  const isPlatformAdmin = Boolean(identity.platformAdmin);
  const organisation = identity.organisation;
  const isPrimaryManager = Boolean(identity.membership?.is_primary_manager);
  return {
    id: isPlatformAdmin ? row.auth_user_id : row.id,
    name: row.name,
    loginId: isPlatformAdmin ? null : row.login_id,
    role: isPlatformAdmin ? "ADMIN" : row.role,
    isLeadgerixAdmin: isPlatformAdmin,
    status: row.status ?? "ACTIVE",
    isPrimaryManager,
    canChangeLoginId: !isPlatformAdmin && !isPrimaryManager,
    createdAt: row.created_at,
    phoneNumber: row.phone_number ?? null,
    address: row.address ?? null,
    designation: row.designation ?? null,
    profilePictureUrl,
    email: null,
    emailNote: "A personal email address is not stored for this account. Your username is used to sign in.",
    organisation: organisation ? { id: organisation.id, name: organisation.name, slug: organisation.slug } : null,
  };
}

async function profileTransaction(authUserId: string, identity: Record<string, any>, callback: (tx: any) => Promise<unknown>): Promise<any> {
  if (identity.platformAdmin) return await withPlatformAdmin(authUserId, callback);
  return await transactionFor(authUserId, identity.organisation.id, identity.organisation.schema_name, callback);
}

async function issueProfilePictureUrl(path: string | null, authUserId: string) {
  if (!path || !path.startsWith(`${authUserId}/`) || !supabaseAdmin) return null;
  const { data, error } = await supabaseAdmin.storage.from("profile-pictures").createSignedUrl(path, 3600);
  return error ? null : data?.signedUrl ?? null;
}

async function removeProfilePictureObject(path: string | null, authUserId: string) {
  if (!path || !path.startsWith(`${authUserId}/`) || !supabaseAdmin) return true;
  const { error } = await supabaseAdmin.storage.from("profile-pictures").remove([path]);
  return !error;
}

async function handleMyProfile(
  request: Request,
  authUserId: string,
  identity: Record<string, any>,
  path: string,
) {
  const isPlatformAdmin = Boolean(identity.platformAdmin);
  const method = request.method;
  const getCurrentRow = async (tx: any, lock = false) => {
    if (isPlatformAdmin) {
      const rows = lock
        ? await tx`select auth_user_id, name, status, created_at, phone_number, address, designation, profile_picture_object_path
          from platform.platform_admins where auth_user_id=${authUserId} and status='ACTIVE' for update`
        : await tx`select auth_user_id, name, status, created_at, phone_number, address, designation, profile_picture_object_path
          from platform.platform_admins where auth_user_id=${authUserId} and status='ACTIVE' limit 1`;
      return rows[0] ?? null;
    }
    const actorId = identity.actor.id;
    const rows = lock
      ? await tx`select id, auth_user_id, name, login_id, role, status, created_at, phone_number, address, designation, profile_picture_object_path
        from users where id=${actorId} and auth_user_id=${authUserId} and status='ACTIVE' for update`
      : await tx`select id, auth_user_id, name, login_id, role, status, created_at, phone_number, address, designation, profile_picture_object_path
        from users where id=${actorId} and auth_user_id=${authUserId} and status='ACTIVE' limit 1`;
    return rows[0] ?? null;
  };

  if (path === "/me" && method === "GET") {
    try {
      const row = await profileTransaction(authUserId, identity, (tx) => getCurrentRow(tx));
      if (!row) return failure(request, 403, "Your profile is not available for this account.");
      const pictureUrl = await issueProfilePictureUrl(row.profile_picture_object_path, authUserId);
      return response(request, { user: myProfileResponse(row, identity, pictureUrl) });
    } catch {
      return failure(request, 500, "Unable to load your profile.");
    }
  }

  if (path === "/me" && method === "PATCH") {
    const body = await readJsonObject(request, 8_000);
    if (!body) return failure(request, 400, "Enter valid profile information.", { fieldErrors: { form: "Enter valid profile information." } });
    const validation = validateMyProfile(body);
    if (!validation.changes) return failure(request, 400, "Check the profile fields and try again.", { fieldErrors: validation.fieldErrors });
    if (isPlatformAdmin && validation.changes.loginId !== undefined) {
      return failure(request, 400, "The Leadgerix Admin sign-in ID cannot be changed here.", { fieldErrors: { loginId: "This sign-in ID is managed by the Leadgerix authentication setup." } });
    }
    let authSnapshot: { loginId: string; name: string; slug: string } | null = null;
    try {
      const result = await profileTransaction(authUserId, identity, async (tx) => {
        const current = await getCurrentRow(tx, true);
        if (!current) return { missing: true };
        const changes = validation.changes;
        if (isPlatformAdmin) {
          const [row] = await tx`update platform.platform_admins set
            name=${changes.name === undefined ? current.name : changes.name},
            phone_number=${changes.phoneNumber === undefined ? current.phone_number : changes.phoneNumber},
            address=${changes.address === undefined ? current.address : changes.address},
            designation=${changes.designation === undefined ? current.designation : changes.designation},
            updated_at=now()
            where auth_user_id=${authUserId} and status='ACTIVE'
            returning auth_user_id, name, status, created_at, phone_number, address, designation, profile_picture_object_path`;
          return row ? { row } : { missing: true };
        }
        const nextLoginId = changes.loginId === undefined ? current.login_id : changes.loginId;
        const changingLoginId = nextLoginId !== current.login_id;
        if (changingLoginId && identity.membership?.is_primary_manager) return { protectedLoginId: true };
        if (changingLoginId) {
          const [conflict] = await tx`select id from users where lower(login_id)=${nextLoginId} and id<>${identity.actor.id} limit 1`;
          if (conflict) return { loginConflict: true };
          if (!supabaseAdmin) return { authUnavailable: true };
          const nextName = changes.name === undefined ? current.name : changes.name;
          const { error: authUpdateError } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
            email: loginEmail(nextLoginId, identity.organisation.slug),
            email_confirm: true,
            user_metadata: { login_id: nextLoginId, name: nextName, organisation_slug: identity.organisation.slug },
          });
          if (authUpdateError) return { authConflict: true };
          authSnapshot = { loginId: current.login_id, name: current.name, slug: identity.organisation.slug };
        }
        const [row] = await tx`update users set
          name=${changes.name === undefined ? current.name : changes.name},
          login_id=${nextLoginId},
          phone_number=${changes.phoneNumber === undefined ? current.phone_number : changes.phoneNumber},
          address=${changes.address === undefined ? current.address : changes.address},
          designation=${changes.designation === undefined ? current.designation : changes.designation}
          where id=${identity.actor.id} and auth_user_id=${authUserId} and status='ACTIVE'
          returning id, auth_user_id, name, login_id, role, status, created_at, phone_number, address, designation, profile_picture_object_path`;
        if (!row) return { missing: true };
        if (changingLoginId) {
          await tx`update platform.organisation_memberships set login_id=${nextLoginId}
            where auth_user_id=${authUserId} and organisation_id=${identity.organisation.id}`;
          await tx`insert into activity_logs (user_id, action, entity_type, entity_id, description)
            values (${identity.actor.id}, 'USERNAME_UPDATED', 'USER', ${identity.actor.id}, 'Changed their own login username.')`;
        }
        return { row };
      });
      if (!result) return failure(request, 403, "Your profile is not available for this account.");
      if (result.missing) {
        if (authSnapshot && supabaseAdmin) await supabaseAdmin.auth.admin.updateUserById(authUserId, {
          email: loginEmail(authSnapshot.loginId, authSnapshot.slug),
          email_confirm: true,
          user_metadata: { login_id: authSnapshot.loginId, name: authSnapshot.name, organisation_slug: authSnapshot.slug },
        });
        return failure(request, 403, "Your profile is not available for this account.");
      }
      if (result.protectedLoginId) return failure(request, 403, "The primary manager login ID cannot be changed through self-service.", { fieldErrors: { loginId: "The organisation code is managed separately from the primary manager login ID." } });
      if (result.loginConflict || result.authConflict) return failure(request, 409, "That username is already used in this organisation.", { fieldErrors: { loginId: "Choose a different username." } });
      if (result.authUnavailable) return failure(request, 503, "Username changes are temporarily unavailable.");
      const updated = result.row;
      if (!updated) return failure(request, 500, "Unable to save your profile.");
      return response(request, { user: myProfileResponse(updated, identity, await issueProfilePictureUrl(updated.profile_picture_object_path, authUserId)) });
    } catch {
      // If the Auth identifier changed but the tenant transaction did not commit,
      // restore the old synthetic login address so the user remains able to sign in.
      if (authSnapshot && supabaseAdmin) {
        await supabaseAdmin.auth.admin.updateUserById(authUserId, {
          email: loginEmail(authSnapshot.loginId, authSnapshot.slug),
          email_confirm: true,
          user_metadata: { login_id: authSnapshot.loginId, name: authSnapshot.name, organisation_slug: authSnapshot.slug },
        }).catch(() => undefined);
      }
      return failure(request, 500, "Unable to save your profile.");
    }
  }

  if (path === "/me/profile-picture" && method === "POST") {
    if (!supabaseAdmin) return failure(request, 503, "Profile picture storage is not configured.");
    const bytes = await readLimitedBytes(request, MAX_PROFILE_PICTURE_BYTES);
    if (!bytes) return failure(request, 413, "Profile pictures must be no larger than 2 MiB.");
    const inspected = inspectOrganisationLogo(bytes, request.headers.get("Content-Type"));
    if (!inspected.valid) return failure(request, 400, inspected.error);
    const objectPath = `${authUserId}/${crypto.randomUUID()}.${inspected.extension}`;
    const { error: uploadError } = await supabaseAdmin.storage.from("profile-pictures").upload(objectPath, bytes, {
      contentType: inspected.mimeType,
      upsert: false,
    });
    if (uploadError) return failure(request, 500, "Unable to upload your profile picture.");

    let previousPath: string | null = null;
    try {
      const saved = await profileTransaction(authUserId, identity, async (tx) => {
        const current = await getCurrentRow(tx, true);
        if (!current) return null;
        previousPath = current.profile_picture_object_path ?? null;
        if (isPlatformAdmin) {
          const [row] = await tx`update platform.platform_admins set profile_picture_object_path=${objectPath}, updated_at=now()
            where auth_user_id=${authUserId} and status='ACTIVE'
            returning auth_user_id, name, status, created_at, phone_number, address, designation, profile_picture_object_path`;
          return row ?? null;
        }
        const [row] = await tx`update users set profile_picture_object_path=${objectPath}
          where id=${identity.actor.id} and auth_user_id=${authUserId} and status='ACTIVE'
          returning id, auth_user_id, name, login_id, role, status, created_at, phone_number, address, designation, profile_picture_object_path`;
        return row ?? null;
      });
      if (!saved) {
        await removeProfilePictureObject(objectPath, authUserId);
        return failure(request, 403, "Your profile is not available for this account.");
      }
      if (previousPath && previousPath !== objectPath && !(await removeProfilePictureObject(previousPath, authUserId))) {
        await profileTransaction(authUserId, identity, async (tx) => {
          if (isPlatformAdmin) {
            await tx`update platform.platform_admins set profile_picture_object_path=${previousPath}, updated_at=now()
              where auth_user_id=${authUserId} and profile_picture_object_path=${objectPath}`;
          } else {
            await tx`update users set profile_picture_object_path=${previousPath}
              where id=${identity.actor.id} and auth_user_id=${authUserId} and profile_picture_object_path=${objectPath}`;
          }
        });
        await removeProfilePictureObject(objectPath, authUserId);
        return failure(request, 500, "Unable to replace the saved profile picture. Your previous picture was kept.");
      }
      return response(request, { profilePictureUrl: await issueProfilePictureUrl(objectPath, authUserId) });
    } catch {
      await removeProfilePictureObject(objectPath, authUserId);
      return failure(request, 500, "Unable to save your profile picture.");
    }
  }

  if (path === "/me/profile-picture" && method === "DELETE") {
    try {
      const result = await profileTransaction(authUserId, identity, async (tx) => {
        const current = await getCurrentRow(tx, true);
        if (!current) return { missing: true, previousPath: null };
        if (isPlatformAdmin) {
          await tx`update platform.platform_admins set profile_picture_object_path=null, updated_at=now()
            where auth_user_id=${authUserId} and status='ACTIVE'`;
        } else {
          await tx`update users set profile_picture_object_path=null
            where id=${identity.actor.id} and auth_user_id=${authUserId} and status='ACTIVE'`;
        }
        return { missing: false, previousPath: current.profile_picture_object_path ?? null };
      });
      if (!result || result.missing) return failure(request, 403, "Your profile is not available for this account.");
      const previousPath = result.previousPath;
      if (previousPath === null) return response(request, { profilePictureUrl: null });
      if (!(await removeProfilePictureObject(previousPath, authUserId))) {
        await profileTransaction(authUserId, identity, async (tx) => {
          if (isPlatformAdmin) {
            await tx`update platform.platform_admins set profile_picture_object_path=${previousPath}, updated_at=now()
              where auth_user_id=${authUserId} and status='ACTIVE' and profile_picture_object_path is null`;
          } else {
            await tx`update users set profile_picture_object_path=${previousPath}
              where id=${identity.actor.id} and auth_user_id=${authUserId} and profile_picture_object_path is null`;
          }
        });
        return failure(request, 500, "Unable to remove your saved profile picture.");
      }
      return response(request, { profilePictureUrl: null });
    } catch {
      return failure(request, 500, "Unable to remove your profile picture.");
    }
  }

  return failure(request, 404, "Profile route not found.");
}

async function handlePlatformAdmin(request: Request, authUserId: string, url: URL, path: string) {
  const method = request.method;
  if (!database) return failure(request, 503, "Leadgerix Admin services are temporarily unavailable.");

  if (path === "/me" && method === "GET") {
    const [admin] = await withPlatformAdmin(authUserId, async (tx) => await tx`
      select auth_user_id, name from platform.platform_admins where auth_user_id=${authUserId} and status='ACTIVE' limit 1
    `) ?? [];
    if (!admin) return failure(request, 403, "Leadgerix Admin access is required.");
    return response(request, { user: { id: admin.auth_user_id, name: admin.name, loginId: "", role: "ADMIN", isLeadgerixAdmin: true } });
  }

  if (path === "/organisations" && method === "GET") {
    try {
      const organisations = await withPlatformAdmin(authUserId, async (tx) => {
        const rows = await tx`
          select o.*, pm.user_id AS primary_manager_user_id, pm.login_id AS primary_manager_login_id,
            (select count(*)::integer from platform.organisation_memberships m where m.organisation_id = o.id) as account_count
          from platform.organisations o
          left join platform.organisation_memberships pm on pm.organisation_id=o.id and pm.is_primary_manager
          order by o.created_at desc
        `;
        for (const organisation of rows) {
          if (!/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(organisation.schema_name)) continue;
          const [tenantTables] = await tx`select
            to_regclass(${`${organisation.schema_name}.users`}) as users_table,
            to_regclass(${`${organisation.schema_name}.activity_logs`}) as activity_logs_table`;
          organisation.manager_count = 0;
          organisation.user_count = 0;
          organisation.viewer_count = 0;
          organisation.last_activity_at = null;
          if (!tenantTables?.users_table) continue;
          await tx`select set_config('app.organisation_id', ${organisation.id}, true),
            set_config('search_path', ${`pg_catalog, ${organisation.schema_name}, public`}, true)`;
          const [summary] = await tx`
            select count(*) FILTER (WHERE status::text='ACTIVE')::integer AS total,
              count(*) FILTER (WHERE status::text='ACTIVE' AND role::text='MANAGER')::integer AS managers,
              count(*) FILTER (WHERE status::text='ACTIVE' AND role::text='USER')::integer AS users,
              count(*) FILTER (WHERE status::text='ACTIVE' AND role::text='VIEWER')::integer AS viewers
            from users
          `;
          if (organisation.primary_manager_user_id) {
            const [manager] = await tx`select name from users where id=${organisation.primary_manager_user_id}`;
            organisation.primary_manager_name = manager?.name ?? null;
          }
          organisation.manager_count = summary?.managers ?? 0;
          organisation.user_count = summary?.users ?? 0;
          organisation.viewer_count = summary?.viewers ?? 0;
          if (tenantTables.activity_logs_table) {
            const [activity] = await tx`select max(created_at) AS last_activity_at from activity_logs`;
            organisation.last_activity_at = activity?.last_activity_at ?? null;
          }
        }
        return rows;
      });
      if (!organisations) return failure(request, 403, "Leadgerix Admin access is required.");
      for (const organisation of organisations) {
        if (organisation.logo_object_path) {
          const { data } = await supabaseAdmin!.storage.from("organisation-logos")
            .createSignedUrl(organisation.logo_object_path, 3600);
          organisation.logo_url = data?.signedUrl ?? null;
        }
      }
      return response(request, { organisations: organisations.map(publicOrganisation) });
    } catch {
      return failure(request, 500, "Unable to load organisations.");
    }
  }

  if (path === "/activity" && method === "GET") {
    const organisationId = url.searchParams.get("organisationId") ?? "";
    if (organisationId && !organisationIdPattern.test(organisationId)) return failure(request, 400, "Invalid organisation filter.");
    const action = (url.searchParams.get("action") ?? "").trim().slice(0, 80);
    const actor = (url.searchParams.get("actor") ?? "").trim().slice(0, 120);
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";
    const cursorRaw = url.searchParams.get("cursor") ?? "";
    const limitValue = Number(url.searchParams.get("limit") ?? 50);
    const limit = Number.isInteger(limitValue) ? Math.max(1, Math.min(limitValue, 100)) : 50;
    if ((from && Number.isNaN(Date.parse(from))) || (to && Number.isNaN(Date.parse(to)))) return failure(request, 400, "Choose a valid activity date range.");
    if (from && to && Date.parse(from) > Date.parse(to)) return failure(request, 400, "The activity date range is invalid.");
    let cursor: { createdAt: string; id: string } | null = null;
    if (cursorRaw) {
      try {
        const parsed = JSON.parse(atob(cursorRaw)) as { createdAt?: unknown; id?: unknown };
        if (typeof parsed.createdAt !== "string" || Number.isNaN(Date.parse(parsed.createdAt)) || typeof parsed.id !== "string" || !organisationIdPattern.test(parsed.id)) throw new Error("invalid");
        cursor = { createdAt: parsed.createdAt, id: parsed.id };
      } catch {
        return failure(request, 400, "Invalid activity page cursor.");
      }
    }
    try {
      const events = await withPlatformAdmin(authUserId, async (tx) => {
        const organisations = await tx`select id, name, schema_name from platform.organisations
          where (${organisationId || null}::uuid IS NULL OR id=${organisationId || null}::uuid)
          order by id`;
        const collected: Record<string, any>[] = [];
        for (const org of organisations) {
          if (!/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(org.schema_name)) continue;
          const [tenantTables] = await tx`select
            to_regclass(${`${org.schema_name}.users`}) as users_table,
            to_regclass(${`${org.schema_name}.activity_logs`}) as activity_logs_table`;
          if (!tenantTables?.users_table || !tenantTables?.activity_logs_table) continue;
          await tx`select set_config('app.organisation_id', ${org.id}, true),
            set_config('search_path', ${`pg_catalog, ${org.schema_name}, public`}, true)`;
          const tenantEvents = await tx`
            select a.id, a.created_at, a.action, a.entity_type, a.entity_id, a.description,
              a.user_id AS actor_id, coalesce(u.name, u.login_id, 'Former user') AS actor_name,
              u.role::text AS actor_role
            from activity_logs a left join users u on u.id=a.user_id
            where (${action}='' or a.action ilike ${`%${action}%`})
              and (${actor}='' or coalesce(u.name,'') ilike ${`%${actor}%`} or coalesce(u.login_id,'') ilike ${`%${actor}%`})
              and (nullif(${from},'') IS NULL or a.created_at >= nullif(${from},'')::timestamptz)
              and (nullif(${to},'') IS NULL or a.created_at < (nullif(${to},'')::date + INTERVAL '1 day'))
              and (${cursor?.createdAt ?? null}::timestamptz IS NULL OR (a.created_at, a.id) < (${cursor?.createdAt ?? null}::timestamptz, ${cursor?.id ?? null}::uuid))
            order by a.created_at desc, a.id desc limit ${limit + 1}
          `;
          collected.push(...tenantEvents.map((event: Record<string, unknown>) => ({
            ...event, organisation_id: org.id, organisation_name: org.name, source: "TENANT",
          })));
        }
        const platformEvents = await tx`
          select a.id, a.created_at, a.action, a.entity_type, a.entity_id, a.description,
            a.actor_auth_user_id AS actor_id, coalesce(p.name, m.login_id, 'Former user') AS actor_name,
            case when p.auth_user_id is not null then 'ADMIN'
              when m.auth_user_id is not null then 'ORGANISATION_MEMBER' else 'SYSTEM' end::text AS actor_role,
            a.organisation_id, o.name AS organisation_name,
            'PLATFORM'::text AS source
          from platform.audit_logs a
          left join platform.organisations o on o.id=a.organisation_id
          left join platform.platform_admins p on p.auth_user_id=a.actor_auth_user_id
          left join platform.organisation_memberships m on m.organisation_id=a.organisation_id and m.auth_user_id=a.actor_auth_user_id
          where (${organisationId || null}::uuid IS NULL OR a.organisation_id=${organisationId || null}::uuid)
            and (${action}='' or a.action ilike ${`%${action}%`})
            and (${actor}='' or coalesce(p.name,m.login_id,'') ilike ${`%${actor}%`})
            and (nullif(${from},'') IS NULL or a.created_at >= nullif(${from},'')::timestamptz)
            and (nullif(${to},'') IS NULL or a.created_at < (nullif(${to},'')::date + INTERVAL '1 day'))
            and (${cursor?.createdAt ?? null}::timestamptz IS NULL OR (a.created_at, a.id) < (${cursor?.createdAt ?? null}::timestamptz, ${cursor?.id ?? null}::uuid))
          order by a.created_at desc, a.id desc limit ${limit + 1}
        `;
        collected.push(...platformEvents);
        collected.sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime() || String(right.id).localeCompare(String(left.id)));
        const page = collected.slice(0, limit);
        const hasMore = collected.length > limit;
        const last = page.at(-1);
        const nextCursor = hasMore && last ? btoa(JSON.stringify({ createdAt: last.created_at, id: last.id })) : null;
        return { events: page, nextCursor };
      });
      if (!events) return failure(request, 403, "Leadgerix Admin access is required.");
      return response(request, events);
    } catch {
      return failure(request, 500, "Unable to load organisation activity.");
    }
  }

  if (path === "/public-requests" && method === "GET") {
    const groups: Record<string, string[]> = {
      "complaints-feedback": ["complaint", "feedback"],
      enquiries: ["contact", "support"],
    };
    const types = groups[url.searchParams.get("group") ?? ""];
    if (!types) return failure(request, 400, "Choose a valid request group.");
    const { data, error } = await supabaseAdmin!.from("public_requests")
      .select("id, reference_code, request_type, category, name, subject, status, created_at, updated_at")
      .in("request_type", types).order("created_at", { ascending: false }).limit(100);
    if (error) return failure(request, 500, "Unable to load public requests.");
    return response(request, { requests: data.map(publicRequestSummary) });
  }

  const publicRequestMatch = path.match(/^\/public-requests\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  if (publicRequestMatch && method === "GET") {
    const { data, error } = await supabaseAdmin!.from("public_requests")
      .select("id, reference_code, request_type, category, name, email, organisation, phone, subject, message, related_reference, satisfaction, status, created_at, updated_at")
      .eq("id", publicRequestMatch[1]).maybeSingle();
    if (error) return failure(request, 500, "Unable to load request details.");
    if (!data) return failure(request, 404, "Request not found.");
    return response(request, { request: publicRequestDetails(data) });
  }
  if (publicRequestMatch && method === "PATCH") {
    const body = await readJsonObject(request, 2_000);
    const status = String(body?.status ?? "");
    if (!["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"].includes(status)) return failure(request, 400, "Choose a valid request status.");
    const { data: updatedId, error: updateError } = await supabaseAdmin!.rpc("update_public_request_status", {
      p_request_id: publicRequestMatch[1],
      p_status: status,
      p_actor_auth_user_id: authUserId,
    });
    if (updateError) return failure(request, 400, "Unable to update request status.");
    if (!updatedId) return failure(request, 404, "Request not found.");
    const { data, error } = await supabaseAdmin!.from("public_requests")
      .select("id, reference_code, request_type, category, name, email, organisation, phone, subject, message, related_reference, satisfaction, status, created_at, updated_at")
      .eq("id", updatedId)
      .maybeSingle();
    if (error || !data) return failure(request, 500, "Unable to reload the updated request.");
    return response(request, { request: publicRequestDetails(data) });
  }

  if (["/organisations/code-availability", "/organisations/username-availability"].includes(path) && method === "GET") {
    const username = normalizeOrganisationUsername(url.searchParams.get("code") ?? url.searchParams.get("username"));
    if (!username) return failure(request, 400, "Enter a valid organisation code.");
    const rawOrganisationId = url.searchParams.get("organisationId") ?? "";
    if (rawOrganisationId && !organisationIdPattern.test(rawOrganisationId)) return failure(request, 400, "Invalid organisation ID.");
    try {
      const result = await withPlatformAdmin(authUserId, async (tx) => {
        const [limit] = await tx`
          insert into platform.username_availability_limits (auth_user_id, window_started_at, check_count)
          values (${authUserId}, now(), 1)
          on conflict (auth_user_id) do update set
            check_count = case
              when platform.username_availability_limits.window_started_at < now() - interval '1 minute' then 1
              else platform.username_availability_limits.check_count + 1
            end,
            window_started_at = case
              when platform.username_availability_limits.window_started_at < now() - interval '1 minute' then now()
              else platform.username_availability_limits.window_started_at
            end
          returning check_count
        `;
        if (Number(limit?.check_count ?? 0) > 30) return { rateLimited: true };

        const [claimed] = rawOrganisationId
          ? await tx`select id, slug, schema_name from platform.organisations where id=${rawOrganisationId} limit 1`
          : [];
        if (rawOrganisationId && !claimed) return { notFound: true };
        const [organisationConflict] = await tx`select id from platform.organisations
          where slug=${username} and (nullif(${rawOrganisationId}, '') is null
            or id<>nullif(${rawOrganisationId}, '')::uuid) limit 1`;
        if (organisationConflict) return { available: false, unchanged: false };

        if (!claimed) return { available: true, unchanged: false };
        if (!/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(claimed.schema_name)) return { invalidState: true };
        await tx`select set_config('app.organisation_id', ${rawOrganisationId}, true),
          set_config('search_path', ${`pg_catalog, ${claimed.schema_name}, public`}, true)`;
        const [primary] = await tx`select user_id from platform.organisation_memberships
          where organisation_id=${rawOrganisationId} and is_primary_manager limit 1`;
        if (!primary) return { noPrimaryManager: true };
        return { available: true, unchanged: claimed.slug === username };
      });
      if (!result) return failure(request, 403, "Leadgerix Admin access is required.");
      if (result.rateLimited) return failure(request, 429, "Too many organisation code checks. Please wait a minute and try again.", { retryAfterSeconds: 60 });
      if (result.notFound) return failure(request, 404, "Organisation not found.");
      if (result.invalidState || result.noPrimaryManager) return failure(request, 409, "The organisation is not ready for an organisation code check.");
      return response(request, { available: Boolean(result.available), unchanged: Boolean(result.unchanged) });
    } catch {
      return failure(request, 500, "Unable to check organisation code availability.");
    }
  }

  if (path === "/organisations" && method === "POST") {
    const body = await readJsonObject(request, 16_000);
    const legalName = typeof body?.legalName === "string" ? body.legalName.trim() : "";
    if (body) {
      const fieldErrors: Record<string, string> = {};
      if (legalName.length < 2 || legalName.length > 200) fieldErrors.legalName = "Legal name is required and must be 2 to 200 characters.";
      const gstNumber = typeof body.gstNumber === "string" ? body.gstNumber.trim().toUpperCase() : "";
      if (gstNumber && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstNumber)) fieldErrors.gstNumber = "Enter a valid 15 character GSTIN.";
      const contractStartDate = typeof body.contractStartDate === "string" ? body.contractStartDate.trim() : "";
      const contractEndDate = typeof body.contractEndDate === "string" ? body.contractEndDate.trim() : "";
      if (contractStartDate && !isValidIsoDate(contractStartDate)) fieldErrors.contractStartDate = "Choose a valid contract start date.";
      if (contractEndDate && !isValidIsoDate(contractEndDate)) fieldErrors.contractEndDate = "Choose a valid contract end date.";
      if (contractStartDate && contractEndDate && contractEndDate < contractStartDate) fieldErrors.contractEndDate = "End date must not precede the start date.";
      if (Object.keys(fieldErrors).length) return failure(request, 400, "Check the highlighted organisation fields.", { fieldErrors });
    }
    const input = body && validateOrganisationInput(body);
    if (!input) return failure(request, 400, "Check the organisation, contact, GST, contract, and primary manager fields.", {
      fieldErrors: { form: "Check required fields, organisation code availability, GST format, contract dates, and contact email." },
    });
    const managerCapacity = assessSubscriptionCapacity({
      planId: String(input.subscriptionPlanId),
      customEntitlements: input.customEntitlements ?? undefined,
      subscriptionStatus: String(input.subscriptionStatus),
      usage: { managers: 0, users: 0, viewers: 0 },
      role: "MANAGER",
    });
    if (!managerCapacity.allowed) return subscriptionFailure(request, managerCapacity);

    let organisation: Record<string, unknown> | null = null;
    try {
      const result = await withPlatformAdmin(authUserId, async (tx) => {
        const existing = await tx`select * from platform.organisations where slug = ${input.slug} limit 1`;
        if (existing.length) {
          const row = existing[0];
          if (row.provisioning_status === "ACTIVE") return { row, idempotent: true };
          if (row.provisioning_status !== "FAILED") return { conflict: true };
          if (row.schema_name !== input.schemaName) return { conflict: true };
          const [updated] = await tx`
            update platform.organisations set name=${input.name}, status='PENDING',
              provisioning_status='PROVISIONING', provisioning_error=null,
              contact_person=${input.contactPerson || null}, contact_email=${input.contactEmail || null},
              contact_phone=${input.contactPhone || null}, description=${input.description || null},
              gst_number=${input.gstNumber}, legal_name=${input.legalName},
              registered_address=${input.registeredAddress}, billing_address=${input.billingAddress},
              contract_number=${input.contractNumber}, contract_start_date=${input.contractStartDate},
              contract_end_date=${input.contractEndDate}, contract_status=${input.contractStatus},
              contract_notes=${input.contractNotes}, subscription_plan_id=${input.subscriptionPlanId},
              subscription_status=${input.subscriptionStatus},
              subscription_entitlements=${input.customEntitlements ? tx.json(input.customEntitlements) : null},
              updated_by=${authUserId}, updated_at=now()
            where id=${row.id} returning *
          `;
          await recordPlatformAudit(tx, authUserId, row.id, "ORGANISATION_PROVISIONING_RETRIED", "ORGANISATION", row.id, "Retried organisation provisioning.");
          return { row: updated, idempotent: false };
        }
        const [created] = await tx`
          insert into platform.organisations
            (name, slug, schema_name, contact_person, contact_email, contact_phone,
             description, gst_number, legal_name, registered_address, billing_address,
             contract_number, contract_start_date, contract_end_date, contract_status, contract_notes,
             subscription_plan_id, subscription_status, subscription_entitlements,
             created_by, updated_by, status, provisioning_status)
          values (${input.name}, ${input.slug}, ${input.schemaName}, ${input.contactPerson || null},
            ${input.contactEmail || null}, ${input.contactPhone || null}, ${input.description || null},
            ${input.gstNumber}, ${input.legalName}, ${input.registeredAddress}, ${input.billingAddress},
            ${input.contractNumber}, ${input.contractStartDate}, ${input.contractEndDate},
            ${input.contractStatus}, ${input.contractNotes}, ${input.subscriptionPlanId}, ${input.subscriptionStatus},
            ${input.customEntitlements ? tx.json(input.customEntitlements) : null},
            ${authUserId}, ${authUserId}, 'PENDING', 'PROVISIONING')
          returning *
        `;
        await recordPlatformAudit(tx, authUserId, created.id, "ORGANISATION_CREATED", "ORGANISATION", created.id, "Created organisation and started provisioning.", { slug: input.slug });
        return { row: created, idempotent: false };
      });
      if (!result) return failure(request, 403, "Leadgerix Admin access is required.");
      if (result.conflict) return failure(request, 409, "Organisation provisioning is already in progress.");
      organisation = result.row;
      if (result.idempotent) return response(request, { organisation: publicOrganisation(organisation), idempotent: true }, 200);
    } catch (error) {
      const pgError = error as { code?: string };
      return failure(request, pgError.code === "23505" ? 409 : 500, pgError.code === "23505" ? "Organisation code already exists." : "Unable to start organisation provisioning.");
    }

    let authUserIdForManager: string | null = null;
    try {
      const provisionResult = await withPlatformAdmin(authUserId, async (tx) => {
        await tx`select platform.provision_tenant_schema(${input.schemaName}, ${organisation!.id})`;
        await tx`select platform.add_tenant_profile_columns(${input.schemaName})`;
        await tx`update platform.organisations set schema_version=1, updated_at=now() where id=${organisation!.id}`;
        return true;
      });
      if (!provisionResult) throw new Error("Leadgerix Admin access is required.");

      const { data: authResult, error: authError } = await supabaseAdmin!.auth.admin.createUser({
        email: loginEmail(input.managerLoginId, input.slug),
        password: generateInitialAccountPassword(),
        email_confirm: true,
        user_metadata: { login_id: input.managerLoginId, name: input.managerName, organisation_slug: input.slug },
      });
      if (authError || !authResult.user) throw new Error("Unable to provision the initial manager account.");
      authUserIdForManager = authResult.user.id;

      await database.begin(async (tx: any) => {
        await tx`select set_config('app.auth_user_id', ${authUserId}, true),
          set_config('app.platform_admin', 'true', true),
          set_config('app.organisation_id', ${organisation!.id}, true),
          set_config('search_path', ${`pg_catalog, ${input.schemaName}, public`}, true)`;
        const [user] = await tx`
          insert into users (auth_user_id, name, login_id, role, status, password_hash)
          values (${authUserIdForManager}, ${input.managerName}, ${input.managerLoginId}, 'MANAGER', 'ACTIVE', null)
          returning id
        `;
        await tx`insert into platform.organisation_memberships
          (auth_user_id, organisation_id, user_id, login_id, is_primary_manager)
          values (${authUserIdForManager}, ${organisation!.id}, ${user.id}, ${input.managerLoginId}, true)`;
        await tx`update platform.organisations set status='ACTIVE', provisioning_status='ACTIVE',
          provisioning_error=null, schema_version=1, updated_at=now() where id=${organisation!.id}`;
        await recordPlatformAudit(tx, authUserId, String(organisation!.id), "INITIAL_MANAGER_CREATED", "USER", user.id, "Provisioned the initial organisation manager.", { role: "MANAGER" });
        await recordPlatformAudit(tx, authUserId, String(organisation!.id), "TENANT_SCHEMA_PROVISIONED", "ORGANISATION", String(organisation!.id), "Provisioned tenant schema version 1.");
      });

      const completed = {
        ...organisation!,
        status: "ACTIVE",
        provisioning_status: "ACTIVE",
        provisioning_error: null,
        schema_version: 1,
        account_count: 1,
        primary_manager_name: input.managerName,
        primary_manager_login_id: input.managerLoginId,
      };
      let welcomeEmail: { status: string; deliveryError?: string };
      try {
        welcomeEmail = await sendOrganisationWelcomeEmail(authUserId, String(organisation!.id), false);
      } catch {
        // Email delivery is a separate step; a transient mail/status failure must not undo a provisioned tenant.
        welcomeEmail = { status: "FAILED", deliveryError: "EMAIL_PROVIDER_ERROR" };
      }
      completed.welcome_email_status = welcomeEmail.status;
      completed.welcome_email_last_attempt_at = new Date().toISOString();
      completed.welcome_email_sent_at = welcomeEmail.status === "SENT" ? new Date().toISOString() : null;
      return response(request, {
        organisation: publicOrganisation(completed),
        welcomeEmailDeliveryError: welcomeEmail.deliveryError ?? null,
      }, 201);
    } catch (error) {
      if (authUserIdForManager) {
        await supabaseAdmin!.auth.admin.deleteUser(authUserIdForManager).catch(() => undefined);
      }
      try {
        await withPlatformAdmin(authUserId, async (tx) => {
          await tx`update platform.organisations set status='PENDING', provisioning_status='FAILED',
            provisioning_error='Provisioning failed. Correct the account details or database configuration and retry.', updated_at=now()
            where id=${organisation!.id}`;
          await recordPlatformAudit(tx, authUserId, String(organisation!.id), "ORGANISATION_PROVISIONING_FAILED", "ORGANISATION", String(organisation!.id), "Organisation provisioning failed; safe retry is available.");
        });
      } catch {
        // Keep the original client response generic; the registry remains recoverable by an operator.
      }
      console.error("Organisation provisioning failed.", error instanceof Error ? error.name : "unknown");
      return failure(request, 500, "Organisation provisioning failed. Review the provisioning status and retry.");
    }
  }

  const organisationAuditMatch = path.match(/^\/organisations\/([0-9a-f-]{36})\/audit$/i);
  if (organisationAuditMatch && method === "GET") {
    const organisationId = organisationAuditMatch[1];
    if (!organisationIdPattern.test(organisationId)) return failure(request, 400, "Invalid organisation ID.");
    try {
      const events = await withPlatformAdmin(authUserId, async (tx) => await tx`
        select a.id, a.organisation_id, a.action, a.entity_type, a.entity_id,
          a.description, a.metadata, a.created_at, a.actor_auth_user_id,
          coalesce(p.name, 'Former Leadgerix Admin') as actor_name
        from platform.audit_logs a
        left join platform.platform_admins p on p.auth_user_id=a.actor_auth_user_id
        where a.organisation_id=${organisationId}
        order by a.created_at desc, a.id desc
        limit 100
      `);
      if (!events) return failure(request, 403, "Leadgerix Admin access is required.");
      return response(request, { events: events.map((event: Record<string, any>) => {
        const rawMetadata = event.metadata && typeof event.metadata === "object" ? event.metadata : {};
        return {
          id: event.id,
          organisationId: event.organisation_id,
          action: event.action,
          entityType: event.entity_type,
          entityId: event.entity_id,
          description: event.description,
          actorId: event.actor_auth_user_id,
          actorName: event.actor_name,
          metadata: {
            operation: rawMetadata.operation,
            reason: typeof rawMetadata.reason === "string" ? rawMetadata.reason : undefined,
            previousCode: typeof rawMetadata.previousCode === "string" ? rawMetadata.previousCode : undefined,
            code: typeof rawMetadata.code === "string" ? rawMetadata.code : undefined,
            legalNameSnapshot: rawMetadata.legalNameSnapshot,
            priorStatus: rawMetadata.priorStatus,
            resultingStatus: rawMetadata.resultingStatus,
            outcome: rawMetadata.outcome,
            errorCode: rawMetadata.errorCode,
            fields: Array.isArray(rawMetadata.fields) ? rawMetadata.fields.filter((field: unknown) => typeof field === "string").slice(0, 30) : undefined,
            role: rawMetadata.role,
            status: rawMetadata.status,
            subscriptionPlanId: rawMetadata.subscriptionPlanId,
            subscriptionStatus: rawMetadata.subscriptionStatus,
          },
          createdAt: event.created_at,
        };
      }) });
    } catch {
      return failure(request, 500, "Unable to load organisation audit history.");
    }
  }

  const deactivationMatch = path.match(/^\/organisations\/([0-9a-f-]{36})\/deactivation$/i);
  if (deactivationMatch && method === "POST") {
    const organisationId = deactivationMatch[1];
    if (!organisationIdPattern.test(organisationId)) return failure(request, 400, "Invalid organisation ID.");
    const body = await readJsonObject(request, 4_000);
    const validation = validateOrganisationDeactivation(body);
    if (!validation.valid) return failure(request, 400, "Check the operation, reason, and final confirmation.", {
      fieldErrors: validation.fieldErrors,
    });
    const { operation, reason, confirmationName } = validation;
    const recordFailedDeactivation = async (legalNameSnapshot: string | null, priorStatus: string | null, errorCode: string) => {
      try {
        await withPlatformAdmin(authUserId, async (tx) => {
          const [current] = await tx`select id, name, legal_name, status from platform.organisations where id=${organisationId}`;
          if (!current) return;
          await recordPlatformAudit(tx, authUserId, organisationId, "ORGANISATION_DEACTIVATION_FAILED",
            "ORGANISATION", organisationId, "Organisation deactivation did not complete.", {
              operation,
              reason,
              legalNameSnapshot: legalNameSnapshot || String(current.legal_name || current.name).trim(),
              priorStatus: priorStatus || current.status,
              outcome: "FAILED",
              errorCode,
            });
        });
      } catch {
        console.error("Unable to save the failed organisation deactivation audit event.");
      }
    };
    try {
      const result = await withPlatformAdmin(authUserId, async (tx) => {
        const [current] = await tx`select id, name, legal_name, status, provisioning_status
          from platform.organisations where id=${organisationId} for update`;
        if (!current) return { missing: true };
        const legalName = String(current.legal_name || current.name).trim();
        const finalValidation = validateOrganisationDeactivation({ operation, reason, confirmationName }, legalName);
        if (!finalValidation.valid) return { confirmationMismatch: true };
        if (current.status === "INACTIVE") {
          await recordPlatformAudit(tx, authUserId, organisationId, "ORGANISATION_DEACTIVATION_FAILED",
            "ORGANISATION", organisationId, "Organisation deactivation did not complete because it was already inactive.", {
              operation, reason, legalNameSnapshot: legalName, priorStatus: current.status,
              outcome: "FAILED", errorCode: "ALREADY_INACTIVE",
            });
          return { alreadyInactive: true };
        }
        if (!["ACTIVE", "SUSPENDED"].includes(String(current.status)) || current.provisioning_status !== "ACTIVE") {
          await recordPlatformAudit(tx, authUserId, organisationId, "ORGANISATION_DEACTIVATION_FAILED",
            "ORGANISATION", organisationId, "Organisation deactivation did not complete because its state is not eligible.", {
              operation, reason, legalNameSnapshot: legalName, priorStatus: current.status,
              outcome: "FAILED", errorCode: "INVALID_STATE",
            });
          return { invalidState: true };
        }
        const [updated] = await tx`update platform.organisations set status='INACTIVE',
          deactivated_at=coalesce(deactivated_at, now()), updated_by=${authUserId}, updated_at=now()
          where id=${organisationId} returning *`;
        await recordPlatformAudit(tx, authUserId, organisationId, "ORGANISATION_DEACTIVATED",
          "ORGANISATION", organisationId, "Deactivated organisation access while preserving tenant data.", {
            operation: "DEACTIVATE",
            reason: finalValidation.reason,
            legalNameSnapshot: legalName,
            priorStatus: current.status,
            resultingStatus: "INACTIVE",
          });
        return { organisation: updated };
      });
      if (!result) return failure(request, 403, "Leadgerix Admin access is required.");
      if (result.missing) return failure(request, 404, "Organisation not found.");
      if (result.confirmationMismatch) return failure(request, 400, "The confirmation text does not match the organisation's legal name.", {
        fieldErrors: { confirmationName: "Enter the exact legal name shown above." },
      });
      if (result.alreadyInactive) return failure(request, 409, "This organisation is already inactive.");
      if (result.invalidState) return failure(request, 409, "This organisation cannot be deactivated in its current state.");
      return response(request, { organisation: publicOrganisation(result.organisation) });
    } catch {
      await recordFailedDeactivation(null, null, "OPERATION_FAILED");
      return failure(request, 500, "Unable to deactivate the organisation. No success was recorded.");
    }
  }

  const adminLogoMatch = path.match(/^\/organisations\/([0-9a-f-]{36})\/logo$/i);
  if (adminLogoMatch && (method === "POST" || method === "DELETE")) {
    const organisationId = adminLogoMatch[1];
    if (!organisationIdPattern.test(organisationId)) return failure(request, 400, "Invalid organisation ID.");
    if (!supabaseAdmin) return failure(request, 503, "Organisation image storage is not configured.");
    if (method === "DELETE") {
      try {
        const result = await withPlatformAdmin(authUserId, async (tx) => {
          const [current] = await tx`select id, name, logo_object_path from platform.organisations
            where id=${organisationId} for update`;
          if (!current) return { missing: true, oldPath: null, changed: false };
          if (!current.logo_object_path) return { oldPath: null, changed: false };
          await tx`update platform.organisations set logo_object_path=null, logo_sha256=null,
            updated_by=${authUserId}, updated_at=now() where id=${organisationId}`;
          await recordPlatformAudit(tx, authUserId, organisationId, "ORGANISATION_LOGO_REMOVED",
            "ORGANISATION", organisationId, "Removed the organisation profile picture.");
          return { oldPath: current.logo_object_path, changed: true };
        });
        if (!result) return failure(request, 403, "Leadgerix Admin access is required.");
        if (result.missing) return failure(request, 404, "Organisation not found.");
        if (result.oldPath?.startsWith(`${organisationId}/`)) {
          await supabaseAdmin.storage.from("organisation-logos").remove([result.oldPath]);
        }
        return response(request, { ok: true, logoUrl: null, unchanged: !result.changed });
      } catch {
        return failure(request, 500, "Unable to remove the organisation profile picture.");
      }
    }

    const declaredLength = Number(request.headers.get("Content-Length") ?? 0);
    if (declaredLength > 2 * 1024 * 1024) return failure(request, 413, "Image files must be no larger than 2 MiB.");
    const bytes = await readLimitedBytes(request, 2 * 1024 * 1024);
    if (!bytes) return failure(request, 413, "Image files must be no larger than 2 MiB.");
    const image = inspectOrganisationLogo(bytes, request.headers.get("Content-Type"));
    if (!image.valid) return failure(request, 400, image.error);
    const adminStillActive = await withPlatformAdmin(authUserId, async () => true);
    if (!adminStillActive) return failure(request, 403, "Leadgerix Admin access is required.");
    const digestBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const digest = [...digestBytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const objectPath = `${organisationId}/${crypto.randomUUID()}.${image.extension}`;
    const { error: uploadError } = await supabaseAdmin.storage.from("organisation-logos")
      .upload(objectPath, bytes, { contentType: image.mimeType, upsert: false });
    if (uploadError) return failure(request, 400, "Unable to store the organisation profile picture.");
    try {
      const result = await withPlatformAdmin(authUserId, async (tx) => {
        const [current] = await tx`select id, logo_object_path, logo_sha256 from platform.organisations
          where id=${organisationId} for update`;
        if (!current) return { missing: true, oldPath: null, objectPath: null, unchanged: false };
        if (current.logo_sha256 === digest && current.logo_object_path) {
          return { missing: false, oldPath: null, objectPath: current.logo_object_path, unchanged: true };
        }
        await tx`update platform.organisations set logo_object_path=${objectPath}, logo_sha256=${digest},
          updated_by=${authUserId}, updated_at=now() where id=${organisationId}`;
        await recordPlatformAudit(tx, authUserId, organisationId, "ORGANISATION_LOGO_UPDATED",
          "ORGANISATION", organisationId, "Updated the organisation profile picture.",
          { mimeType: image.mimeType, byteLength: bytes.byteLength });
        return { missing: false, oldPath: current.logo_object_path, objectPath, unchanged: false };
      });
      if (!result) {
        await supabaseAdmin.storage.from("organisation-logos").remove([objectPath]);
        return failure(request, 403, "Leadgerix Admin access is required.");
      }
      if (result.unchanged || result.missing) {
        await supabaseAdmin.storage.from("organisation-logos").remove([objectPath]);
        if (result.missing) return failure(request, 404, "Organisation not found.");
        const { data, error } = await supabaseAdmin.storage.from("organisation-logos").createSignedUrl(result.objectPath, 3600);
        return response(request, { ok: true, logoUrl: error ? null : data?.signedUrl ?? null, unchanged: true });
      }
      if (result.oldPath?.startsWith(`${organisationId}/`)) {
        await supabaseAdmin.storage.from("organisation-logos").remove([result.oldPath]);
      }
      const { data, error } = await supabaseAdmin.storage.from("organisation-logos").createSignedUrl(objectPath, 3600);
      return response(request, { ok: true, logoUrl: error ? null : data?.signedUrl ?? null, unchanged: false });
    } catch {
      await supabaseAdmin.storage.from("organisation-logos").remove([objectPath]);
      return failure(request, 500, "Unable to save the organisation profile picture.");
    }
  }

  const usernameMatch = path.match(/^\/organisations\/([0-9a-f-]{36})\/(?:code|username)$/i);
  if (usernameMatch && method === "PATCH") {
    const organisationId = usernameMatch[1];
    if (!organisationIdPattern.test(organisationId)) return failure(request, 400, "Invalid organisation ID.");
    const body = await readJsonObject(request, 2_000);
    const username = resolvePrimaryManagerUsername(body?.code ?? body?.username)?.organisationUsername;
    if (!username) return failure(request, 400, "Use 3–48 lowercase letters or numbers separated by single dashes for the organisation code.");
    let authSnapshots: AuthIdentitySnapshot[] = [];
    try {
      const result = await withPlatformAdmin(authUserId, async (tx) => {
        const [organisation] = await tx`select id, name, slug, schema_name, status, provisioning_status
          from platform.organisations where id=${organisationId} for update`;
        if (!organisation) return { notFound: true };
        if (!/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(organisation.schema_name) ||
          organisation.status !== "ACTIVE" || organisation.provisioning_status !== "ACTIVE") return { invalidState: true };
        await tx`select set_config('app.organisation_id', ${organisationId}, true),
          set_config('search_path', ${`pg_catalog, ${organisation.schema_name}, public`}, true)`;
        const [primary] = await tx`select user_id, auth_user_id from platform.organisation_memberships
          where organisation_id=${organisationId} and is_primary_manager limit 1`;
        if (!primary) return { noPrimaryManager: true };
        const members = await tx`select u.id, u.auth_user_id, u.name, u.login_id
          from users u join platform.organisation_memberships m
            on m.organisation_id=${organisationId} and m.user_id=u.id
          order by u.id for update of u`;
        const manager = members.find((member: Record<string, any>) => String(member.id) === String(primary.user_id));
        if (!manager?.auth_user_id || String(primary.auth_user_id) !== String(manager.auth_user_id)) return { noPrimaryManager: true };
        const [slugConflict] = await tx`select id from platform.organisations where slug=${username} and id<>${organisationId} limit 1`;
        if (slugConflict) return { usernameConflict: true };
        if (organisation.slug === username) {
          return { organisation, manager, unchanged: true };
        }
        authSnapshots = await updateOrganisationAuthIdentities(members, organisation.slug, username, String(manager.id), String(manager.login_id));
        const [updated] = await tx`update platform.organisations set slug=${username},
          welcome_email_status='NOT_SENT', welcome_email_sent_at=null, updated_at=now()
          where id=${organisationId} returning *`;
        await recordPlatformAudit(tx, authUserId, organisationId, "ORGANISATION_CODE_CHANGED", "ORGANISATION", organisationId,
          "Changed the organisation code and synchronized sign-in addresses while preserving account login IDs.",
          { previousCode: organisation.slug, code: username, tenantSchema: organisation.schema_name });
        updated.primary_manager_name = manager.name;
        updated.primary_manager_login_id = manager.login_id;
        return { organisation: updated, manager, unchanged: false };
      });
      if (!result) return failure(request, 403, "Leadgerix Admin access is required.");
      if (result.notFound) return failure(request, 404, "Organisation not found.");
      if (result.invalidState) return failure(request, 409, "Only an active, provisioned organisation can change its code.");
      if (result.noPrimaryManager) return failure(request, 409, "Assign an active primary manager before changing the organisation code.");
      if (result.usernameConflict) return failure(request, 409, "That organisation code is already registered.");
      return response(request, {
        organisation: publicOrganisation(result.organisation),
        unchanged: Boolean(result.unchanged),
      });
    } catch (error) {
      await restoreOrganisationAuthIdentities(authSnapshots);
      const pgError = error as { code?: string };
      return failure(request, pgError.code === "23505" ? 409 : 500,
        pgError.code === "23505" ? "That organisation code is already registered." : "Unable to update the organisation code.");
    }
  }

  const welcomeEmailMatch = path.match(/^\/organisations\/([0-9a-f-]{36})\/welcome-email$/i);
  if (welcomeEmailMatch && method === "POST") {
    const organisationId = welcomeEmailMatch[1];
    if (!organisationIdPattern.test(organisationId)) return failure(request, 400, "Invalid organisation ID.");
    try {
      const result = await sendOrganisationWelcomeEmail(authUserId, organisationId);
      if (result.deliveryError === "LEADGERIX_ADMIN_REQUIRED") return failure(request, 403, "Leadgerix Admin access is required.");
      if (result.deliveryError === "NOT_FOUND") return failure(request, 404, "Organisation not found.");
      if (result.deliveryError === "RATE_LIMITED") {
        return response(request, { error: "Please wait before sending another access email.", retryAfterSeconds: result.retryAfterSeconds }, 429);
      }
      if (result.deliveryError === "NOT_READY" || result.deliveryError === "MANAGER_NOT_FOUND") {
        return failure(request, 409, "The organisation and primary manager must be active before sending account access.");
      }
      return response(request, {
        welcomeEmailStatus: result.status,
        deliveryError: result.deliveryError ?? null,
      });
    } catch {
      return failure(request, 500, "Unable to send the organisation access email.");
    }
  }

  const primaryManagerMatch = path.match(/^\/organisations\/([0-9a-f-]{36})\/primary-manager$/i);
  if (primaryManagerMatch && method === "PATCH") {
    const organisationId = primaryManagerMatch[1];
    if (!organisationIdPattern.test(organisationId)) return failure(request, 400, "Invalid organisation ID.");
    const body = await readJsonObject(request, 2_000);
    const userId = typeof body?.userId === "string" ? body.userId : "";
    if (!organisationIdPattern.test(userId)) return failure(request, 400, "Choose an eligible organisation manager.");
    try {
      const result = await withPlatformAdmin(authUserId, async (tx) => {
        const [org] = await tx`select id, slug, schema_name, status, provisioning_status
          from platform.organisations where id=${organisationId} for update`;
        if (!org || !/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(org.schema_name)) return null;
        if (org.status !== "ACTIVE" || org.provisioning_status !== "ACTIVE") return { inactive: true };
        await tx`select set_config('app.organisation_id', ${organisationId}, true),
          set_config('search_path', ${`pg_catalog, ${org.schema_name}, public`}, true)`;
        const [target] = await tx`select u.id, u.name, u.role::text AS role, u.status::text AS status,
          u.login_id, m.auth_user_id from users u join platform.organisation_memberships m
          on m.organisation_id=${organisationId} and m.user_id=u.id
          where u.id=${userId} limit 1`;
        if (!target || target.status !== "ACTIVE" || target.role !== "MANAGER") return { invalid: true };
        if (!isValidLoginId(target.login_id)) return { invalidLoginId: true };
        const [current] = await tx`select user_id from platform.organisation_memberships
          where organisation_id=${organisationId} and is_primary_manager limit 1`;
        if (current?.user_id === target.id) return { manager: target, unchanged: true };
        await tx`update platform.organisations set welcome_email_status='NOT_SENT',
          welcome_email_sent_at=null, updated_at=now() where id=${organisationId}`;
        await tx`update platform.organisation_memberships set is_primary_manager=false
          where organisation_id=${organisationId} and is_primary_manager`;
        await tx`update platform.organisation_memberships set is_primary_manager=true
          where organisation_id=${organisationId} and user_id=${target.id}`;
        await recordPlatformAudit(tx, authUserId, organisationId, "PRIMARY_MANAGER_TRANSFERRED", "USER", target.id,
          "Leadgerix Admin assigned the primary manager while preserving the organisation code and account login IDs.",
          { previousUserId: current?.user_id ?? null, userId: target.id, organisationCode: org.slug, loginId: target.login_id });
        return { manager: target, unchanged: false };
      });
      if (!result) return failure(request, 404, "Organisation not found.");
      if (result.inactive) return failure(request, 409, "Only an active, provisioned organisation can transfer its primary manager.");
      if (result.invalid) return failure(request, 400, "Choose an active MANAGER account in this organisation.");
      if (result.invalidLoginId) return failure(request, 400, "The selected manager's login ID is invalid.");
      return response(request, {
        user: { id: result.manager.id, name: result.manager.name, role: result.manager.role },
        username: result.manager.login_id,
        unchanged: result.unchanged,
      });
    } catch (error) {
      const pgError = error as { code?: string };
      return failure(request, pgError.code === "23505" ? 409 : 500,
        pgError.code === "23505" ? "The primary manager was changed concurrently. Refresh and try again." : "Unable to assign the primary manager.");
    }
  }

  const organisationMatch = path.match(/^\/organisations\/([0-9a-f-]{36})(?:\/(users))?$/i);
  if (organisationMatch) {
    const organisationId = organisationMatch[1];
    if (!organisationIdPattern.test(organisationId)) return failure(request, 400, "Invalid organisation ID.");
    const accountRoute = Boolean(organisationMatch[2]);
    try {
      if (!accountRoute && method === "GET") {
        const [row] = await withPlatformAdmin(authUserId, async (tx) => await tx`
          select o.*, pm.user_id AS primary_manager_user_id, pm.login_id AS primary_manager_login_id,
            (select count(*)::integer from platform.organisation_memberships m where m.organisation_id=o.id) as account_count
          from platform.organisations o
          left join platform.organisation_memberships pm on pm.organisation_id=o.id and pm.is_primary_manager
          where o.id=${organisationId}
        `) ?? [];
        if (!row) return failure(request, 404, "Organisation not found.");
        if (row.logo_object_path && supabaseAdmin) {
          const { data } = await supabaseAdmin.storage.from("organisation-logos")
            .createSignedUrl(row.logo_object_path, 3600);
          row.logo_url = data?.signedUrl ?? null;
        }
        if (row.primary_manager_user_id) {
          const manager = await withPlatformAdmin(authUserId, async (tx) => {
            const [org] = await tx`select schema_name from platform.organisations where id=${organisationId}`;
            if (!org || !/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(org.schema_name)) return null;
            await tx`select set_config('app.organisation_id', ${organisationId}, true),
              set_config('search_path', ${`pg_catalog, ${org.schema_name}, public`}, true)`;
            const [user] = await tx`select name from users where id=${row.primary_manager_user_id}`;
            return user ?? null;
          });
          row.primary_manager_name = manager?.name ?? null;
        }
        return response(request, { organisation: publicOrganisation(row) });
      }
      if (!accountRoute && method === "PATCH") {
        const body = await readJsonObject(request, 12_000);
        if (!body) return failure(request, 400, "Invalid organisation update.");
        const permitted = ["name", "contactPerson", "contactEmail", "contactPhone", "status", "description", "gstNumber", "legalName", "registeredAddress", "billingAddress", "contractNumber", "contractStartDate", "contractEndDate", "contractStatus", "contractNotes", "subscriptionPlanId", "subscriptionStatus", "customEntitlements"] as const;
        if (!permitted.some((key) => body[key] !== undefined)) return failure(request, 400, "No organisation changes provided.");
        const result = await withPlatformAdmin(authUserId, async (tx) => {
          const [current] = await tx`select * from platform.organisations where id=${organisationId} for update`;
          if (!current) return null;
          const text = (key: string, old: unknown, max: number) => {
            if (body[key] === undefined) return old;
            if (body[key] === null) return null;
            if (typeof body[key] !== "string") return undefined;
            const value = body[key].trim();
            return value.length <= max ? (value || null) : undefined;
          };
          const name = body.name === undefined ? current.name : typeof body.name === "string" ? body.name.trim() : "";
          const contactPerson = text("contactPerson", current.contact_person, 120);
          const contactEmail = text("contactEmail", current.contact_email, 254);
          const contactPhone = text("contactPhone", current.contact_phone, 40);
          const description = text("description", current.description, 4_000);
          const gstNumberRaw = text("gstNumber", current.gst_number, 15);
          const gstNumber = typeof gstNumberRaw === "string" ? gstNumberRaw.toUpperCase() : gstNumberRaw;
          const legalName = text("legalName", current.legal_name, 200);
          const registeredAddress = text("registeredAddress", current.registered_address, 2_000);
          const billingAddress = text("billingAddress", current.billing_address, 2_000);
          const contractNumber = text("contractNumber", current.contract_number, 120);
          const contractNotes = text("contractNotes", current.contract_notes, 4_000);
          const date = (key: string, old: unknown) => {
            if (body[key] === undefined) return old;
            if (body[key] === null || body[key] === "") return null;
            if (typeof body[key] !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body[key])) return undefined;
            const value = new Date(`${body[key]}T00:00:00.000Z`);
            return !Number.isNaN(value.getTime()) && value.toISOString().slice(0, 10) === body[key] ? body[key] : undefined;
          };
          const contractStartDate = date("contractStartDate", current.contract_start_date);
          const contractEndDate = date("contractEndDate", current.contract_end_date);
          const contractStatus = body.contractStatus === undefined ? current.contract_status : body.contractStatus;
          const status = body.status === undefined ? current.status : body.status;
          const subscriptionPlanId = body.subscriptionPlanId === undefined ? current.subscription_plan_id : body.subscriptionPlanId;
          const subscriptionStatus = body.subscriptionStatus === undefined ? current.subscription_status : body.subscriptionStatus;
          const customEntitlements = subscriptionPlanId === "custom"
            ? body.customEntitlements === undefined ? current.subscription_entitlements : body.customEntitlements
            : null;
          const effectivePlan = resolveEffectivePlan(String(subscriptionPlanId), customEntitlements ?? undefined);
          const fieldErrors: Record<string, string> = {};
          if (body.legalName !== undefined && (String(legalName || "").length < 2 || String(legalName || "").length > 200)) fieldErrors.legalName = "Legal name is required and must be 2 to 200 characters.";
          if (gstNumber && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(gstNumber))) fieldErrors.gstNumber = "Enter a valid 15 character GSTIN.";
          if (body.contractStartDate !== undefined && contractStartDate === undefined) fieldErrors.contractStartDate = "Choose a valid contract start date.";
          if (body.contractEndDate !== undefined && contractEndDate === undefined) fieldErrors.contractEndDate = "Choose a valid contract end date.";
          if (contractStartDate && contractEndDate && String(contractEndDate) < String(contractStartDate)) fieldErrors.contractEndDate = "End date must not precede the start date.";
          if (typeof name !== "string" || name.length < 2 || name.length > 160 ||
            [contactPerson, contactEmail, contactPhone, description, gstNumber, legalName, registeredAddress, billingAddress, contractNumber, contractNotes, contractStartDate, contractEndDate].some((value) => value === undefined) ||
            (body.legalName !== undefined && (String(legalName || "").length < 2 || String(legalName || "").length > 200)) ||
            (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(contactEmail))) ||
            (gstNumber && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(gstNumber))) ||
            !["UNSPECIFIED", "TRIAL", "ACTIVE", "EXPIRED", "CANCELLED"].includes(String(contractStatus)) ||
            !["silver", "gold", "platinum", "custom"].includes(String(subscriptionPlanId)) ||
            !["ACTIVE", "TRIAL", "SUSPENDED", "EXPIRED", "CANCELLED"].includes(String(subscriptionStatus)) ||
            (subscriptionPlanId === "custom" && (Object.keys(validateCustomQuantities(customEntitlements)).length > 0 || !effectivePlan)) ||
            (subscriptionPlanId !== "custom" && body.customEntitlements !== undefined && body.customEntitlements !== null) ||
            (contractStartDate && contractEndDate && String(contractEndDate) < String(contractStartDate)) ||
            !["PENDING", "ACTIVE", "SUSPENDED", "INACTIVE"].includes(String(status)) ||
            (status === "ACTIVE" && current.provisioning_status !== "ACTIVE")) return { invalid: true, fieldErrors };
          if (status === "INACTIVE" && current.status !== "INACTIVE") return { deactivationRequired: true };
          const [updated] = await tx`update platform.organisations set name=${name}, contact_person=${contactPerson},
            contact_email=${contactEmail}, contact_phone=${contactPhone}, description=${description},
            gst_number=${gstNumber}, legal_name=${legalName}, registered_address=${registeredAddress},
            billing_address=${billingAddress}, contract_number=${contractNumber},
            contract_start_date=${contractStartDate}, contract_end_date=${contractEndDate},
            contract_status=${contractStatus}, contract_notes=${contractNotes}, status=${status},
            subscription_plan_id=${subscriptionPlanId}, subscription_status=${subscriptionStatus},
            subscription_entitlements=${customEntitlements ? tx.json(customEntitlements) : null},
            deactivated_at=${status === "INACTIVE" ? current.deactivated_at ?? new Date() : null},
            updated_by=${authUserId}, updated_at=now()
            where id=${organisationId} returning *`;
          const action = status !== current.status ? `ORGANISATION_${status}` : "ORGANISATION_UPDATED";
          await recordPlatformAudit(tx, authUserId, organisationId, action, "ORGANISATION", organisationId, "Updated organisation details.", {
            fields: permitted.filter((key) => body[key] !== undefined), subscriptionPlanId, subscriptionStatus,
          });
          return updated;
        });
        if (!result) return failure(request, 404, "Organisation not found.");
        if (result.deactivationRequired) return failure(request, 400, "Use the confirmed deactivation workflow and provide an audit reason.");
        if (result.invalid) return failure(request, 400, "Check the organisation details and provisioning status.", {
          fieldErrors: Object.keys(result.fieldErrors || {}).length ? result.fieldErrors : { form: "Check the organisation details and provisioning status." },
        });
        return response(request, { organisation: publicOrganisation(result) });
      }
      if (accountRoute && method === "GET") {
        const result = await withPlatformAdmin(authUserId, async (tx) => {
          const [org] = await tx`select id, schema_name, status, provisioning_status, subscription_plan_id,
            subscription_status, subscription_entitlements from platform.organisations where id=${organisationId}`;
          if (!org) return null;
          if (!/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(org.schema_name)) return { ready: false, users: [] };
          const [tenantTables] = await tx`select to_regclass(${`${org.schema_name}.users`}) as users_table`;
          if (!tenantTables?.users_table || org.provisioning_status !== "ACTIVE") return { ready: false, users: [] };
          await tx`select set_config('app.organisation_id', ${organisationId}, true),
            set_config('search_path', ${`pg_catalog, ${org.schema_name}, public`}, true)`;
          const users = await tx`select u.id, u.name, u.login_id, u.role, u.status, u.created_at, u.updated_at,
            m.is_primary_manager from users u left join platform.organisation_memberships m
            on m.organisation_id=${organisationId} and m.user_id=u.id order by u.name`;
          return { ready: true, users, subscription: publicSubscription(org, await activeAccountUsage(tx)) };
        });
        if (!result) return failure(request, 404, "Organisation not found.");
        if (!result.ready) return failure(request, 409, "Organisation account data is not provisioned yet.");
        return response(request, { users: result.users.map(publicUser), subscription: result.subscription });
      }
      if (accountRoute && method === "POST") {
        const body = await readJsonObject(request, 4_000);
        const loginId = typeof body?.loginId === "string" ? body.loginId.trim().toLowerCase() : "";
        const name = typeof body?.name === "string" ? body.name.trim() : "";
        const password = typeof body?.password === "string" ? body.password : "";
        const role = body?.role;
        if (!isValidLoginId(loginId) || !name || name.length > 120 || password.length < 12 || !["MANAGER", "USER", "VIEWER"].includes(String(role))) {
          return failure(request, 400, "Provide a valid name, login ID, permitted organisation role, and password of at least 12 characters.");
        }
        const [org] = await withPlatformAdmin(authUserId, async (tx) => await tx`select id, slug, schema_name, status, provisioning_status from platform.organisations where id=${organisationId}`) ?? [];
        if (!org) return failure(request, 404, "Organisation not found.");
        if (!/^(public|ledgerix|tenant_[a-z0-9_]{1,48})$/.test(org.schema_name) || org.status !== "ACTIVE" || org.provisioning_status !== "ACTIVE") {
          return failure(request, 409, "Organisation account data is not active and provisioned.");
        }
        const { data: authResult, error: authError } = await supabaseAdmin!.auth.admin.createUser({
          email: loginEmail(loginId, org.slug), password, email_confirm: true,
          user_metadata: { login_id: loginId, name, organisation_slug: org.slug },
        });
        if (authError || !authResult.user) return failure(request, 409, "Unable to create account. Check that the login ID is unique within this organisation.");
        try {
          const result = await database!.begin(async (tx: any) => {
            await tx`select set_config('app.auth_user_id', ${authUserId}, true), set_config('app.platform_admin', 'true', true),
              set_config('app.organisation_id', ${organisationId}, true), set_config('search_path', ${`pg_catalog, ${org.schema_name}, public`}, true)`;
            const [lockedOrg] = await tx`select id, status, provisioning_status, subscription_plan_id,
              subscription_status, subscription_entitlements from platform.organisations where id=${organisationId} for update`;
            if (!lockedOrg || lockedOrg.status !== "ACTIVE" || lockedOrg.provisioning_status !== "ACTIVE") {
              return { denied: { code: "ORGANISATION_INACTIVE", message: "Organisation account data is not active and provisioned." } };
            }
            const usage = await activeAccountUsage(tx);
            const capacity = assessSubscriptionCapacity({
              planId: lockedOrg.subscription_plan_id,
              customEntitlements: lockedOrg.subscription_entitlements ?? undefined,
              subscriptionStatus: lockedOrg.subscription_status,
              usage,
              role: String(role),
            });
            if (!capacity.allowed) return { denied: capacity };
            const [created] = await tx`insert into users (auth_user_id, name, login_id, role, status, password_hash)
              values (${authResult.user.id}, ${name}, ${loginId}, ${role}, 'ACTIVE', null) returning id, name, login_id, role, status, created_at, updated_at`;
            await tx`insert into platform.organisation_memberships(auth_user_id, organisation_id, user_id, login_id)
              values (${authResult.user.id}, ${organisationId}, ${created.id}, ${loginId})`;
            await recordPlatformAudit(tx, authUserId, organisationId, "ACCOUNT_CREATED", "USER", created.id, "Created organisation account.", { role });
            return { user: created };
          });
          if (result.denied) {
            await supabaseAdmin!.auth.admin.deleteUser(authResult.user.id).catch(() => undefined);
            if (String(result.denied.code).startsWith("SUBSCRIPTION_")) return subscriptionFailure(request, result.denied);
            return failure(request, 409, result.denied.message);
          }
          return response(request, { user: publicUser(result.user) }, 201);
        } catch (error) {
          await supabaseAdmin!.auth.admin.deleteUser(authResult.user.id).catch(() => undefined);
          const pgError = error as { code?: string };
          return failure(request, pgError.code === "23505" ? 409 : 500, pgError.code === "23505" ? "Login ID already exists in this organisation." : "Unable to save the account.");
        }
      }
      return failure(request, 405, "Method not allowed.");
    } catch {
      return failure(request, 500, "Unable to process organisation administration request.");
    }
  }

  const accountMatch = path.match(/^\/organisations\/([0-9a-f-]{36})\/users\/([0-9a-f-]{36})$/i);
  const resetMatch = path.match(/^\/organisations\/([0-9a-f-]{36})\/users\/([0-9a-f-]{36})\/password-reset$/i);
  if (resetMatch && method === "POST") {
    if (!organisationIdPattern.test(resetMatch[1]) || !organisationIdPattern.test(resetMatch[2])) return failure(request, 400, "Invalid account identifier.");
    try {
      const result = await sendAccountPasswordResetEmail(authUserId, resetMatch[1], resetMatch[2]);
      if (result.deliveryError === "LEADGERIX_ADMIN_REQUIRED") return failure(request, 403, "Leadgerix Admin access is required.");
      if (result.deliveryError === "NOT_FOUND") return failure(request, 404, "Organisation not found.");
      if (result.deliveryError === "USER_NOT_FOUND") return failure(request, 404, "User not found or not linked to authentication.");
      if (result.deliveryError === "USER_INACTIVE" || result.deliveryError === "NOT_READY") return failure(request, 409, "Only active accounts in a provisioned organisation can receive a recovery email.");
      if (result.deliveryError === "RATE_LIMITED") {
        return response(request, { error: "Please wait before sending another recovery email.", retryAfterSeconds: result.retryAfterSeconds }, 429);
      }
      return response(request, { deliveryStatus: result.status, deliveryError: result.deliveryError ?? null });
    } catch {
      return failure(request, 500, "Unable to initiate password recovery.");
    }
  }
  if (accountMatch && method === "PATCH") {
    if (!organisationIdPattern.test(accountMatch[1]) || !organisationIdPattern.test(accountMatch[2])) return failure(request, 400, "Invalid account identifier.");
    const body = await readJsonObject(request, 4_000);
    if (!body || Object.keys(body).some((key) => !["name", "loginId", "role", "status"].includes(key))) return failure(request, 400, "Invalid account update.");
    let authRevert: Record<string, any> | null = null;
    let slugForRevert = "";
    try {
      const [org] = await withPlatformAdmin(authUserId, async (tx) => await tx`select id, slug, schema_name from platform.organisations where id=${accountMatch[1]}`) ?? [];
      if (!org) return failure(request, 404, "Organisation not found.");
      slugForRevert = org.slug;
      const result = await withPlatformAdmin(authUserId, async (tx) => {
        const [lockedOrg] = await tx`select id, slug, schema_name, status, provisioning_status,
          subscription_plan_id, subscription_status, subscription_entitlements
          from platform.organisations where id=${org.id} for update`;
        if (!lockedOrg) return { error: { status: 404, message: "Organisation not found." } };
        await tx`select set_config('app.organisation_id', ${org.id}, true), set_config('search_path', ${`pg_catalog, ${org.schema_name}, public`}, true)`;
        const [target] = await tx`select u.id, u.auth_user_id, u.name, u.login_id, u.role, u.status,
          m.is_primary_manager from users u left join platform.organisation_memberships m
          on m.organisation_id=${org.id} and m.user_id=u.id where u.id=${accountMatch[2]} for update of u`;
        if (!target?.auth_user_id) return { error: { status: 404, message: "User not found or not linked to authentication." } };
        const nextRole = String(body.role ?? target.role);
        const nextStatus = String(body.status ?? target.status);
        const name = body.name === undefined ? target.name : typeof body.name === "string" ? body.name.trim() : "";
        const loginId = body.loginId === undefined ? target.login_id : typeof body.loginId === "string" ? body.loginId.trim().toLowerCase() : "";
        if (!roles.includes(nextRole as typeof roles[number]) || !["ACTIVE", "INACTIVE"].includes(nextStatus)) return { error: { status: 400, message: "Invalid tenant role or status." } };
        if (target.is_primary_manager && body.loginId !== undefined) {
          return { error: { status: 400, message: "The primary manager login ID cannot be changed through this account workflow." } };
        }
        if (!canChangePrimaryManagerAccount(target, nextRole, nextStatus)) {
          return { error: { status: 400, message: "The primary manager cannot be demoted or deactivated through account administration. Transfer the primary-manager designation first." } };
        }
        if (!name || name.length > 120 || !isValidLoginId(loginId)) return { error: { status: 400, message: "Name and login ID must be valid." } };
        if (lockedOrg.status !== "ACTIVE" || lockedOrg.provisioning_status !== "ACTIVE") {
          return { error: { status: 409, message: "This organisation is not active for account changes." } };
        }
        if (target.role === "MANAGER" && target.status === "ACTIVE" && (nextRole !== "MANAGER" || nextStatus !== "ACTIVE")) {
          const [activeManagers] = await tx`select count(*)::integer as count from users where role='MANAGER' and status='ACTIVE' and auth_user_id is not null`;
          if ((activeManagers?.count ?? 0) <= 1) return { error: { status: 400, message: "The final active organisation manager must remain active." } };
        }
        const seatChange = (target.status !== "ACTIVE" && nextStatus === "ACTIVE") ||
          (target.status === "ACTIVE" && nextStatus === "ACTIVE" && nextRole !== target.role);
        if (seatChange) {
          const usage = await activeAccountUsage(tx);
          if (target.status === "ACTIVE") {
            const previousCategory = target.role === "MANAGER" ? "managers" : target.role === "USER" ? "users" : "viewers";
            usage[previousCategory] = Math.max(0, usage[previousCategory] - 1);
          }
          if (nextStatus === "ACTIVE") {
            const nextCategory = nextRole === "MANAGER" ? "managers" : nextRole === "USER" ? "users" : "viewers";
            usage[nextCategory] += 1;
          }
          const capacity = assessProspectiveUsage({ planId: lockedOrg.subscription_plan_id, customEntitlements: lockedOrg.subscription_entitlements ?? undefined, subscriptionStatus: lockedOrg.subscription_status, usage });
          if (!capacity.allowed) return { denied: capacity };
        }
        const authUpdate = await supabaseAdmin!.auth.admin.updateUserById(target.auth_user_id, {
          email: loginEmail(loginId, org.slug),
          ban_duration: nextStatus === "ACTIVE" ? "none" : "876000h",
          user_metadata: { login_id: loginId, name, organisation_slug: org.slug },
        });
        if (authUpdate.error) return { error: { status: 400, message: "Unable to update the authentication account." } };
        authRevert = target;
        const [user] = await tx`update users set name=${name}, login_id=${loginId}, role=${nextRole}, status=${nextStatus}
          where id=${target.id} returning id, name, login_id, role, status, created_at, updated_at`;
        await tx`update platform.organisation_memberships set login_id=${loginId}
          where organisation_id=${org.id} and user_id=${target.id}`;
        const action = nextStatus !== target.status ? `ACCOUNT_${nextStatus}` : nextRole !== target.role ? "ACCOUNT_ROLE_CHANGED" : "ACCOUNT_UPDATED";
        await recordPlatformAudit(tx, authUserId, org.id, action, "USER", user.id, "Updated organisation account.", { role: nextRole, status: nextStatus });
        return { user };
      });
      if (!result) return failure(request, 403, "Leadgerix Admin access is required.");
      if (result.error) return failure(request, result.error.status, result.error.message);
      if (result.denied) return subscriptionFailure(request, result.denied);
      return response(request, { user: publicUser(result.user) });
    } catch (error) {
      if (authRevert) await supabaseAdmin!.auth.admin.updateUserById(authRevert.auth_user_id, {
        email: loginEmail(authRevert.login_id, slugForRevert),
        ban_duration: authRevert.status === "ACTIVE" ? "none" : "876000h",
        user_metadata: { login_id: authRevert.login_id, name: authRevert.name, organisation_slug: slugForRevert },
      });
      const pgError = error as { code?: string };
      return failure(request, pgError.code === "23505" ? 409 : 500, pgError.code === "23505" ? "Login ID already exists in this organisation." : "Unable to update the account.");
    }
  }

  return failure(request, 404, "Leadgerix Admin route not found.");
}

async function handleTenantApi(
  request: Request,
  authUserId: string,
  identity: Record<string, any>,
  url: URL,
  path: string,
) {
  if (!database) return failure(request, 503, "Tenant database connection is not configured.");
  const { actor, organisation, membership } = identity;
  const rolePermissions = tenantRolePermissions(actor.role);
  const canManageTenant = rolePermissions.manageCatalog && rolePermissions.manageAccounts;
  const canCount = rolePermissions.createOrEditCounts;
  const method = request.method;
  const tenant = (callback: (tx: any) => Promise<unknown>) =>
    transactionFor(authUserId, organisation.id, organisation.schema_name, callback);
  const log = async (tx: any, action: string, entityType: string, entityId: string | null, description: string) => {
    await tx`insert into activity_logs (user_id, action, entity_type, entity_id, description)
      values (${actor.id}, ${action}, ${entityType}, ${entityId}, ${description})`;
  };
  const canManageOrganisationAccounts = canManageAccounts(membership, actor.role);

  if (path === "/organisation/profile" && method === "GET") {
    if (!canManageOrganisationAccounts) return failure(request, 403, "Organisation manager access is required.");
    try {
      const [profile] = await tenant(async (tx) => await tx`
        select id, name, slug, description, logo_object_path, contact_person, contact_email, contact_phone,
          gst_number, legal_name, registered_address, billing_address, contract_number,
          contract_start_date, contract_end_date, contract_status
        from platform.organisations where id=${organisation.id}
      `);
      if (!profile) return failure(request, 404, "Organisation profile not found.");
      let logoUrl: string | null = null;
      if (profile.logo_object_path) {
        const { data, error } = await supabaseAdmin!.storage.from("organisation-logos")
          .createSignedUrl(profile.logo_object_path, 3600);
        if (!error) logoUrl = data?.signedUrl ?? null;
      }
      return response(request, { profile: {
        id: profile.id, name: profile.name, slug: profile.slug, description: profile.description,
        contactPerson: profile.contact_person, contactEmail: profile.contact_email, contactPhone: profile.contact_phone,
        gstNumber: profile.gst_number, legalName: profile.legal_name, registeredAddress: profile.registered_address,
        billingAddress: profile.billing_address, contractNumber: profile.contract_number,
        contractStartDate: profile.contract_start_date, contractEndDate: profile.contract_end_date,
        contractStatus: profile.contract_status, logoUrl,
      } });
    } catch {
      return failure(request, 500, "Unable to load the organisation profile.");
    }
  }

  if (path === "/organisation/profile" && method === "PATCH") {
    if (!canManageOrganisationAccounts) return failure(request, 403, "Organisation manager access is required.");
    const body = await readJsonObject(request, 8_000);
    const allowed = new Set(["name", "description", "contactPerson", "contactEmail", "contactPhone"]);
    if (!body || Object.keys(body).some((key) => !allowed.has(key))) return failure(request, 400, "Only organisation profile fields can be changed here.");
    const changes = validateOrganisationProfile(body);
    if (!changes) return failure(request, 400, "Check the organisation profile fields and try again.");
    try {
      const result = await tenant(async (tx) => {
        const [current] = await tx`select id, name, slug, description, contact_person, contact_email, contact_phone, created_by
          from platform.organisations where id=${organisation.id} for update`;
        if (!current) return { missing: true };
        const columns: Record<string, string> = {
          name: "name", description: "description", contactPerson: "contact_person",
          contactEmail: "contact_email", contactPhone: "contact_phone",
        };
        const fields = Object.keys(columns).filter((key) => changes[key] !== undefined &&
          (changes[key] ?? null) !== (current[columns[key]] ?? null));
        if (!fields.length) return { row: current, unchanged: true };
        const [row] = await tx`update platform.organisations set
          name=${changes.name === undefined ? current.name : changes.name},
          description=${changes.description === undefined ? current.description : changes.description},
          contact_person=${changes.contactPerson === undefined ? current.contact_person : changes.contactPerson},
          contact_email=${changes.contactEmail === undefined ? current.contact_email : changes.contactEmail},
          contact_phone=${changes.contactPhone === undefined ? current.contact_phone : changes.contactPhone},
          updated_by=${authUserId}, updated_at=now()
          where id=${organisation.id} returning id, name, slug, description, contact_person, contact_email, contact_phone, created_by`;
        await log(tx, "ORGANISATION_PROFILE_UPDATED", "ORGANISATION", organisation.id, "Updated organisation profile information.");
        await recordPlatformAudit(tx, authUserId, organisation.id, "ORGANISATION_PROFILE_UPDATED", "ORGANISATION", organisation.id,
          "Updated organisation profile information.", { fields });
        await notifyOrganisationCreatorOfProfileUpdate(tx, row, fields);
        return { row, unchanged: false };
      });
      if (result.missing) return failure(request, 404, "Organisation profile not found.");
      const updated = result.row;
      return response(request, { profile: {
        id: updated.id, name: updated.name, slug: updated.slug, description: updated.description,
        contactPerson: updated.contact_person, contactEmail: updated.contact_email, contactPhone: updated.contact_phone,
        unchanged: result.unchanged,
      } });
    } catch {
      return failure(request, 500, "Unable to save the organisation profile.");
    }
  }

  if (path === "/organisation/logo" && (method === "POST" || method === "DELETE")) {
    if (!canManageOrganisationAccounts) return failure(request, 403, "Organisation manager access is required.");
    if (method === "DELETE") {
      try {
        const result = await tenant(async (tx) => {
          const [current] = await tx`select id, name, logo_object_path, created_by from platform.organisations
            where id=${organisation.id} for update`;
          if (!current?.logo_object_path) return { oldPath: null, changed: false };
          await tx`update platform.organisations set logo_object_path=null, logo_sha256=null,
            updated_by=${authUserId}, updated_at=now() where id=${organisation.id}`;
          await log(tx, "ORGANISATION_LOGO_REMOVED", "ORGANISATION", organisation.id, "Removed the organisation logo.");
          await recordPlatformAudit(tx, authUserId, organisation.id, "ORGANISATION_LOGO_REMOVED", "ORGANISATION", organisation.id, "Removed the organisation logo.");
          await notifyOrganisationCreatorOfProfileUpdate(tx, current, ["logo"]);
          return { oldPath: current.logo_object_path, changed: true };
        });
        if (result.oldPath?.startsWith(`${organisation.id}/`)) await supabaseAdmin!.storage.from("organisation-logos").remove([result.oldPath]);
        return response(request, { ok: true, logoUrl: null, unchanged: !result.changed });
      } catch {
        return failure(request, 500, "Unable to remove the organisation logo.");
      }
    }
    const declaredLength = Number(request.headers.get("Content-Length") ?? 0);
    if (declaredLength > 2 * 1024 * 1024) return failure(request, 413, "Logo files must be no larger than 2 MiB.");
    const bytes = await readLimitedBytes(request, 2 * 1024 * 1024);
    if (!bytes) return failure(request, 413, "Logo files must be no larger than 2 MiB.");
    const image = inspectOrganisationLogo(bytes, request.headers.get("Content-Type"));
    if (!image.valid) return failure(request, 400, image.error);
    const digestBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const digest = [...digestBytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const objectPath = `${organisation.id}/${crypto.randomUUID()}.${image.extension}`;
    const { error: uploadError } = await supabaseAdmin!.storage.from("organisation-logos")
      .upload(objectPath, bytes, { contentType: image.mimeType, upsert: false });
    if (uploadError) return failure(request, 400, "Unable to store the organisation logo.");
    try {
      const result = await tenant(async (tx) => {
        const [current] = await tx`select id, name, logo_object_path, logo_sha256, created_by from platform.organisations
          where id=${organisation.id} for update`;
        if (!current) return { missing: true, oldPath: null, objectPath: null, unchanged: false };
        if (current.logo_sha256 === digest && current.logo_object_path) {
          return { missing: false, oldPath: null, objectPath: current.logo_object_path, unchanged: true };
        }
        await tx`update platform.organisations set logo_object_path=${objectPath}, logo_sha256=${digest},
          updated_by=${authUserId}, updated_at=now() where id=${organisation.id}`;
        await log(tx, "ORGANISATION_LOGO_UPDATED", "ORGANISATION", organisation.id, "Replaced the organisation logo.");
        await recordPlatformAudit(tx, authUserId, organisation.id, "ORGANISATION_LOGO_UPDATED", "ORGANISATION", organisation.id,
          "Replaced the organisation logo.", { mimeType: image.mimeType, byteLength: bytes.byteLength });
        await notifyOrganisationCreatorOfProfileUpdate(tx, current, ["logo"]);
        return { missing: false, oldPath: current.logo_object_path, objectPath, unchanged: false };
      });
      if (result.unchanged || result.missing) {
        await supabaseAdmin!.storage.from("organisation-logos").remove([objectPath]);
        if (result.missing) return failure(request, 404, "Organisation profile not found.");
        const { data: existingSigned, error: existingSignedError } = await supabaseAdmin!.storage.from("organisation-logos")
          .createSignedUrl(result.objectPath, 3600);
        return response(request, { ok: true, logoUrl: existingSignedError ? null : existingSigned?.signedUrl ?? null, unchanged: true });
      }
      if (result.oldPath && result.oldPath.startsWith(`${organisation.id}/`)) {
        await supabaseAdmin!.storage.from("organisation-logos").remove([result.oldPath]);
      }
      const { data: signed, error: signedError } = await supabaseAdmin!.storage.from("organisation-logos").createSignedUrl(objectPath, 3600);
      return response(request, { ok: true, logoUrl: signedError ? null : signed?.signedUrl ?? null, unchanged: false });
    } catch {
      await supabaseAdmin!.storage.from("organisation-logos").remove([objectPath]);
      return failure(request, 500, "Unable to save the organisation logo.");
    }
  }

  if (path === "/organisation/users" && method === "GET") {
    if (!canManageOrganisationAccounts) return failure(request, 403, "Organisation user-management access is required.");
    const search = (url.searchParams.get("search") ?? "").trim().slice(0, 120);
    const role = url.searchParams.get("role") ?? "";
    const status = url.searchParams.get("status") ?? "";
    const pageValue = Number(url.searchParams.get("page") ?? 1);
    const limitValue = Number(url.searchParams.get("limit") ?? 25);
    const page = Number.isInteger(pageValue) ? Math.max(1, Math.min(pageValue, 100_000)) : 1;
    const limit = Number.isInteger(limitValue) ? Math.max(1, Math.min(limitValue, 100)) : 25;
    if ((role && !roles.includes(role as typeof roles[number])) || (status && !["ACTIVE", "INACTIVE"].includes(status))) return failure(request, 400, "Invalid account filter.");
    try {
      const result = await tenant(async (tx) => {
        const users = await tx`
          select u.id, u.auth_user_id, u.name, u.login_id, u.role, u.status, u.created_at, u.updated_at, m.is_primary_manager
          from users u left join platform.organisation_memberships m
            on m.organisation_id=${organisation.id} and m.user_id=u.id
          where (${search}='' or u.name ilike ${`%${search}%`} or u.login_id ilike ${`%${search}%`})
            and (${role}='' or u.role::text=${role}) and (${status}='' or u.status::text=${status})
          order by m.is_primary_manager desc, u.name, u.id limit ${limit} offset ${(page - 1) * limit}
        `;
        const [count] = await tx`select count(*)::integer as total from users u
          where (${search}='' or u.name ilike ${`%${search}%`} or u.login_id ilike ${`%${search}%`})
            and (${role}='' or u.role::text=${role}) and (${status}='' or u.status::text=${status})`;
        const [subscription] = await tx`select subscription_plan_id, subscription_status, subscription_entitlements
          from platform.organisations where id=${organisation.id}`;
        return { users, total: count.total, subscription: publicSubscription(subscription, await activeAccountUsage(tx)) };
      });
      return response(request, { users: result.users.map(publicUser), total: result.total, page, limit, subscription: result.subscription });
    } catch {
      return failure(request, 500, "Unable to load organisation accounts.");
    }
  }

  if (path === "/organisation/users" && method === "POST") {
    if (!canManageOrganisationAccounts) return failure(request, 403, "Organisation user-management access is required.");
    const body = await readJsonObject(request, 8_000);
    const loginId = typeof body?.loginId === "string" ? body.loginId.trim().toLowerCase() : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const role = String(body?.role ?? "");
    const allowedRole = canCreateOrganisationAccountRole(membership, role);
    if (!allowedRole || !isValidLoginId(loginId) || !name || name.length > 120 || password.length < 12) {
      return failure(request, 400, "Provide a valid name, login ID, permitted role, and password of at least 12 characters.");
    }
    const { data: authResult, error: authError } = await supabaseAdmin!.auth.admin.createUser({
      email: loginEmail(loginId, organisation.slug), password, email_confirm: true,
      user_metadata: { login_id: loginId, name, organisation_slug: organisation.slug },
    });
    if (authError || !authResult.user) return failure(request, 409, "Unable to create account. Check that the login ID is unique within this organisation.");
    try {
      const result = await tenant(async (tx) => {
        const [lockedOrg] = await tx`select status, provisioning_status, subscription_plan_id, subscription_status,
          subscription_entitlements from platform.organisations where id=${organisation.id} for update`;
        if (!lockedOrg || lockedOrg.status !== "ACTIVE" || lockedOrg.provisioning_status !== "ACTIVE") {
          return { denied: { code: "ORGANISATION_INACTIVE", message: "This organisation is not active for account provisioning." } };
        }
        const usage = await activeAccountUsage(tx);
        const capacity = assessSubscriptionCapacity({
          planId: lockedOrg.subscription_plan_id,
          customEntitlements: lockedOrg.subscription_entitlements ?? undefined,
          subscriptionStatus: lockedOrg.subscription_status,
          usage,
          role,
        });
        if (!capacity.allowed) return { denied: capacity };
        const [created] = await tx`insert into users(auth_user_id,name,login_id,role,status,password_hash)
          values(${authResult.user.id},${name},${loginId},${role},'ACTIVE',null)
          returning id,name,login_id,role,status,created_at,updated_at`;
        await tx`select set_config('app.provisioned_auth_user_id', ${authResult.user.id}, true)`;
        await tx`insert into platform.organisation_memberships(auth_user_id,organisation_id,user_id,login_id)
          values(${authResult.user.id},${organisation.id},${created.id},${loginId})`;
        await log(tx, "USER_CREATED", "USER", created.id, `Created ${role.toLowerCase()} account ${loginId}.`);
        await recordPlatformAudit(tx, authUserId, organisation.id, "ACCOUNT_CREATED", "USER", created.id,
          "Created an organisation account.", { role });
        return { user: created };
      });
      if (result.denied) {
        await supabaseAdmin!.auth.admin.deleteUser(authResult.user.id).catch(() => undefined);
        if (String(result.denied.code).startsWith("SUBSCRIPTION_")) return subscriptionFailure(request, result.denied);
        return failure(request, 409, result.denied.message);
      }
      return response(request, { user: publicUser(result.user) }, 201);
    } catch (error) {
      await supabaseAdmin!.auth.admin.deleteUser(authResult.user.id).catch(() => undefined);
      const pgError = error as { code?: string };
      return failure(request, pgError.code === "23505" ? 409 : 500, pgError.code === "23505" ? "Login ID already exists in this organisation." : "Unable to save the account.");
    }
  }

  if (path === "/organisation/activity" && method === "GET") {
    if (!canManageOrganisationAccounts) return failure(request, 403, "Organisation activity access is required.");
    const search = (url.searchParams.get("search") ?? "").trim().slice(0, 120);
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";
    const pageValue = Number(url.searchParams.get("page") ?? 1);
    const limitValue = Number(url.searchParams.get("limit") ?? 50);
    const page = Number.isInteger(pageValue) ? Math.max(1, Math.min(pageValue, 100_000)) : 1;
    const limit = Number.isInteger(limitValue) ? Math.max(1, Math.min(limitValue, 100)) : 50;
    if ((from && Number.isNaN(Date.parse(from))) || (to && Number.isNaN(Date.parse(to)))) return failure(request, 400, "Choose a valid activity date range.");
    if (from && to && Date.parse(from) > Date.parse(to)) return failure(request, 400, "The activity date range is invalid.");
    try {
      const result = await tenant(async (tx) => {
        const events = await tx`
          select a.id, a.action, a.entity_type, a.entity_id, a.description, a.created_at,
            a.user_id AS actor_id, coalesce(u.name, u.login_id, 'Former user') AS actor_name, u.role::text AS actor_role
          from activity_logs a left join users u on u.id=a.user_id
          where (${search}='' or a.action ilike ${`%${search}%`} or a.entity_type ilike ${`%${search}%`}
            or a.description ilike ${`%${search}%`} or coalesce(u.name,'') ilike ${`%${search}%`}
            or coalesce(u.login_id,'') ilike ${`%${search}%`})
            and (nullif(${from},'') IS NULL or a.created_at >= nullif(${from},'')::timestamptz)
            and (nullif(${to},'') IS NULL or a.created_at < (nullif(${to},'')::date + INTERVAL '1 day'))
          order by a.created_at desc, a.id desc limit ${limit} offset ${(page - 1) * limit}
        `;
        const [count] = await tx`select count(*)::integer AS total from activity_logs a left join users u on u.id=a.user_id
          where (${search}='' or a.action ilike ${`%${search}%`} or a.entity_type ilike ${`%${search}%`}
            or a.description ilike ${`%${search}%`} or coalesce(u.name,'') ilike ${`%${search}%`}
            or coalesce(u.login_id,'') ilike ${`%${search}%`})
            and (nullif(${from},'') IS NULL or a.created_at >= nullif(${from},'')::timestamptz)
            and (nullif(${to},'') IS NULL or a.created_at < (nullif(${to},'')::date + INTERVAL '1 day'))`;
        return { events, total: count.total };
      });
      return response(request, { ...result, page, limit });
    } catch {
      return failure(request, 500, "Unable to load organisation activity.");
    }
  }

  const organisationUserMatch = path.match(/^\/organisation\/users\/([0-9a-f-]{36})$/i);
  if (organisationUserMatch && (method === "PATCH" || method === "DELETE")) {
    if (!canManageOrganisationAccounts) return failure(request, 403, "Organisation user-management access is required.");
    if (!organisationIdPattern.test(organisationUserMatch[1])) return failure(request, 400, "Invalid account identifier.");
    const target = await tenant(async (tx) => {
      const [user] = await tx`select u.id,u.auth_user_id,u.name,u.login_id,u.role,u.status,m.is_primary_manager
        from users u left join platform.organisation_memberships m on m.organisation_id=${organisation.id} and m.user_id=u.id
        where u.id=${organisationUserMatch[1]}`;
      return user ?? null;
    }).catch(() => null);
    if (!target?.auth_user_id) return failure(request, 404, "Account not found or not linked to authentication.");
    if (target.is_primary_manager) return failure(request, 400, "The primary manager is protected from organisation-level account changes.");
    if (target.auth_user_id === authUserId) return failure(request, 400, "You cannot deactivate your own account.");
    if (!canManageOrganisationAccountTarget(membership, actor.role, target, String(target.role))) {
      return failure(request, 403, "Only the primary manager can manage another manager account.");
    }
    if (method === "DELETE") {
      const authUpdate = await supabaseAdmin!.auth.admin.updateUserById(target.auth_user_id, { ban_duration: "876000h" });
      if (authUpdate.error) return failure(request, 400, "Unable to deactivate the authentication account.");
      try {
        await tenant(async (tx) => {
          await tx`update users set status='INACTIVE' where id=${target.id}`;
          await log(tx, "USER_DEACTIVATED", "USER", target.id, `Deactivated account ${target.login_id}.`);
          await recordPlatformAudit(tx, authUserId, organisation.id, "ACCOUNT_INACTIVE", "USER", target.id, "Deactivated an organisation account.");
        });
        return response(request, { ok: true });
      } catch {
        await supabaseAdmin!.auth.admin.updateUserById(target.auth_user_id, { ban_duration: "none" });
        return failure(request, 500, "Unable to deactivate the account.");
      }
    }
    const body = await readJsonObject(request, 6_000);
    const allowed = new Set(["name", "loginId", "role", "status"]);
    if (!body || Object.keys(body).some((key) => !allowed.has(key))) return failure(request, 400, "Invalid account update.");
    const name = body.name === undefined ? target.name : typeof body.name === "string" ? body.name.trim() : "";
    const loginId = body.loginId === undefined ? target.login_id : typeof body.loginId === "string" ? body.loginId.trim().toLowerCase() : "";
    const nextRole = String(body.role ?? target.role);
    const nextStatus = String(body.status ?? target.status);
    const roleAllowed = roles.includes(nextRole as typeof roles[number]) &&
      canManageOrganisationAccountTarget(membership, actor.role, target, nextRole);
    if (!name || name.length > 120 || !isValidLoginId(loginId) || !roleAllowed || !["ACTIVE", "INACTIVE"].includes(nextStatus)) return failure(request, 400, "Check the account name, login ID, role, and status.");
    if (!membership.is_primary_manager && (target.role === "MANAGER" || nextRole === "MANAGER")) return failure(request, 403, "Only the primary manager may change manager accounts or roles.");
    let authRevert: Record<string, any> | null = null;
    try {
      const result = await tenant(async (tx) => {
        const [lockedOrg] = await tx`select status, provisioning_status, subscription_plan_id, subscription_status,
          subscription_entitlements from platform.organisations where id=${organisation.id} for update`;
        if (!lockedOrg || lockedOrg.status !== "ACTIVE" || lockedOrg.provisioning_status !== "ACTIVE") {
          return { error: { status: 409, message: "This organisation is not active for account changes." } };
        }
        const [lockedTarget] = await tx`select u.id,u.auth_user_id,u.name,u.login_id,u.role,u.status,m.is_primary_manager
          from users u left join platform.organisation_memberships m on m.organisation_id=${organisation.id} and m.user_id=u.id
          where u.id=${target.id} for update of u`;
        if (!lockedTarget?.auth_user_id) return { error: { status: 404, message: "Account not found or not linked to authentication." } };
        if (lockedTarget.is_primary_manager) return { error: { status: 400, message: "The primary manager is protected from organisation-level account changes." } };
        if (lockedTarget.auth_user_id === authUserId) return { error: { status: 400, message: "You cannot deactivate your own account." } };
        const lockedRole = String(body.role ?? lockedTarget.role);
        const lockedStatus = String(body.status ?? lockedTarget.status);
        const lockedName = body.name === undefined ? lockedTarget.name : typeof body.name === "string" ? body.name.trim() : "";
        const lockedLoginId = body.loginId === undefined ? lockedTarget.login_id : typeof body.loginId === "string" ? body.loginId.trim().toLowerCase() : "";
        const lockedRoleAllowed = roles.includes(lockedRole as typeof roles[number]) &&
          canManageOrganisationAccountTarget(membership, actor.role, lockedTarget, lockedRole);
        if (!lockedName || lockedName.length > 120 || !isValidLoginId(lockedLoginId) || !lockedRoleAllowed || !["ACTIVE", "INACTIVE"].includes(lockedStatus)) {
          return { error: { status: 400, message: "Check the account name, login ID, role, and status." } };
        }
        if (!membership.is_primary_manager && (lockedTarget.role === "MANAGER" || lockedRole === "MANAGER")) {
          return { error: { status: 403, message: "Only the primary manager may change manager accounts or roles." } };
        }
        const seatChange = (lockedTarget.status !== "ACTIVE" && lockedStatus === "ACTIVE") ||
          (lockedTarget.status === "ACTIVE" && lockedStatus === "ACTIVE" && lockedRole !== lockedTarget.role);
        if (seatChange) {
          const usage = await activeAccountUsage(tx);
          if (lockedTarget.status === "ACTIVE") {
            const previousCategory = lockedTarget.role === "MANAGER" ? "managers" : lockedTarget.role === "USER" ? "users" : "viewers";
            usage[previousCategory] = Math.max(0, usage[previousCategory] - 1);
          }
          if (lockedStatus === "ACTIVE") {
            const nextCategory = lockedRole === "MANAGER" ? "managers" : lockedRole === "USER" ? "users" : "viewers";
            usage[nextCategory] += 1;
          }
          const assessment = assessProspectiveUsage({
            planId: lockedOrg.subscription_plan_id,
            customEntitlements: lockedOrg.subscription_entitlements ?? undefined,
            subscriptionStatus: lockedOrg.subscription_status,
            usage,
          });
          if (!assessment.allowed) return { denied: assessment };
        }
        const authUpdate = await supabaseAdmin!.auth.admin.updateUserById(lockedTarget.auth_user_id, {
          email: loginEmail(lockedLoginId, organisation.slug),
          ban_duration: lockedStatus === "ACTIVE" ? "none" : "876000h",
          user_metadata: { login_id: lockedLoginId, name: lockedName, organisation_slug: organisation.slug },
        });
        if (authUpdate.error) return { error: { status: 400, message: "Unable to update the authentication account." } };
        authRevert = lockedTarget;
        const [user] = await tx`update users set name=${lockedName},login_id=${lockedLoginId},role=${lockedRole},status=${lockedStatus}
          where id=${lockedTarget.id} returning id,name,login_id,role,status,created_at,updated_at`;
        await tx`update platform.organisation_memberships set login_id=${lockedLoginId}
          where organisation_id=${organisation.id} and user_id=${lockedTarget.id}`;
        const action = lockedStatus !== lockedTarget.status ? `USER_${lockedStatus}` : lockedRole !== lockedTarget.role ? "ROLE_CHANGED" : "USER_UPDATED";
        await log(tx, action, "USER", lockedTarget.id, `Updated account ${lockedLoginId}.`);
        await recordPlatformAudit(tx, authUserId, organisation.id, action, "USER", lockedTarget.id, "Updated an organisation account.", { role: lockedRole, status: lockedStatus });
        return { user };
      });
      if (result.error) return failure(request, result.error.status, result.error.message);
      if (result.denied) return subscriptionFailure(request, result.denied);
      return response(request, { user: publicUser(result.user) });
    } catch (error) {
      if (authRevert) await supabaseAdmin!.auth.admin.updateUserById(authRevert.auth_user_id, {
        email: loginEmail(authRevert.login_id, organisation.slug),
        ban_duration: authRevert.status === "ACTIVE" ? "none" : "876000h",
        user_metadata: { login_id: authRevert.login_id, name: authRevert.name, organisation_slug: organisation.slug },
      });
      const pgError = error as { code?: string };
      return failure(request, pgError.code === "23505" ? 409 : 500, pgError.code === "23505" ? "Login ID already exists in this organisation." : "Unable to update the account.");
    }
  }

  if (path === "/me" && method === "GET") {
    return response(request, {
      user: {
        ...publicUser(actor),
        isPrimaryManager: Boolean(membership.is_primary_manager),
        organisation: { id: organisation.id, name: organisation.name, slug: organisation.slug },
      },
    });
  }

  if (path === "/inventory" && method === "GET") {
    try {
      const result = await tenant(async (tx) => {
        const [parts, records] = await Promise.all([
          tx`select id, part_number, description, unit_price from parts where status='ACTIVE' order by part_number`,
          tx`select r.id, r.part_number, r.part_description, r.quantity, r.unit_price, r.remarks, r.created_at,
            r.counted_by_name, l.code as location_code, u.name as counter_name, u.login_id as counter_login
            from counting_records r join locations l on l.id=r.location_id
            left join users u on u.id=r.counted_by order by r.created_at desc`,
        ]);
        return { parts, records };
      }) as { parts: Record<string, any>[]; records: Record<string, any>[] };
      return response(request, {
        parts: result.parts.map((part) => ({ id: part.id, partNumber: part.part_number, description: part.description, price: Number(part.unit_price) })),
        records: result.records.map((record) => ({
          id: record.id, part: record.part_number, description: record.part_description, location: record.location_code,
          qty: Number(record.quantity), price: Number(record.unit_price), value: Number(record.quantity) * Number(record.unit_price),
          remarks: record.remarks, user: record.counted_by_name || record.counter_name || record.counter_login || "",
          time: new Date(record.created_at).toLocaleString("en-IN"),
        })),
      });
    } catch {
      return failure(request, 500, "Unable to load tenant inventory.");
    }
  }

  if (path === "/parts" && method === "POST") {
    if (!canManageTenant) return failure(request, 403, "Organisation manager access is required.");
    const body = await readJsonObject(request, 20_000);
    if (!body) return failure(request, 400, "Invalid part details.");
    const partNumber = String(body.partNumber ?? "").trim().toUpperCase();
    const description = String(body.description ?? "").trim();
    const price = Number(body.price);
    if (!partNumber || partNumber.length > 120 || !description || description.length > 500 || !Number.isFinite(price) || price < 0) {
      return failure(request, 400, "Part number, description, and a non-negative price are required.");
    }
    try {
      const id = await tenant(async (tx) => {
        const [part] = await tx`insert into parts (part_number, description, unit_price, created_by)
          values (${partNumber}, ${description}, ${price}, ${actor.id}) returning id`;
        await log(tx, "PART_CREATED", "PART", part.id, `Created part ${partNumber}.`);
        return part.id;
      });
      return response(request, { id }, 201);
    } catch (error) {
      const pgError = error as { code?: string };
      return failure(request, pgError.code === "23505" ? 409 : 400, pgError.code === "23505" ? "Part number already exists." : "Unable to add part.");
    }
  }

  const partMatch = path.match(/^\/parts\/([0-9a-f-]+)$/i);
  if (partMatch && method === "PATCH") {
    if (!canManageTenant) return failure(request, 403, "Organisation manager access is required.");
    const body = await readJsonObject(request, 4_000);
    if (!body) return failure(request, 400, "Invalid part update.");
    const updates: { description?: string; unit_price?: number } = {};
    if (body.description !== undefined) {
      const description = String(body.description).trim();
      if (!description || description.length > 500) return failure(request, 400, "Description is required.");
      updates.description = description;
    }
    if (body.price !== undefined) {
      const price = Number(body.price);
      if (!Number.isFinite(price) || price < 0) return failure(request, 400, "Price must be non-negative.");
      updates.unit_price = price;
    }
    if (!Object.keys(updates).length) return failure(request, 400, "No part changes provided.");
    try {
      const count = await tenant(async (tx) => {
        const result = await tx`update parts set ${tx(updates)} where id=${partMatch[1]} returning id`;
        if (result.length) await log(tx, "PART_UPDATED", "PART", partMatch[1], "Updated part details.");
        return result.length;
      });
      return count ? response(request, { ok: true }) : failure(request, 404, "Part not found.");
    } catch {
      return failure(request, 400, "Unable to update part.");
    }
  }
  if (partMatch && method === "DELETE") {
    if (!canManageTenant) return failure(request, 403, "Organisation manager access is required.");
    const count = await tenant(async (tx) => {
      const result = await tx`update parts set status='INACTIVE' where id=${partMatch[1]} returning id`;
      if (result.length) await log(tx, "PART_DEACTIVATED", "PART", partMatch[1], "Deactivated part.");
      return result.length;
    }).catch(() => 0);
    return count ? response(request, { ok: true }) : failure(request, 404, "Part not found.");
  }

  if (path === "/parts/import" && method === "POST") {
    if (!canManageTenant) return failure(request, 403, "Organisation manager access is required.");
    const body = await readJsonObject(request, 4_000_000);
    if (!Array.isArray(body?.parts) || body.parts.length > 5_000) return failure(request, 400, "Invalid part import.");
    const rows = body.parts.map((part: Record<string, unknown>) => ({
      part_number: String(part.partNumber ?? "").trim().toUpperCase(),
      description: String(part.description ?? "").trim(),
      unit_price: Number(part.price ?? 0),
      created_by: actor.id,
    }));
    if (rows.some((part: Record<string, any>) => !part.part_number || part.part_number.length > 120 || !part.description || part.description.length > 500 || !Number.isFinite(part.unit_price) || part.unit_price < 0)) {
      return failure(request, 400, "Imported parts contain invalid values.");
    }
    try {
      await tenant(async (tx) => {
        if (rows.length) await tx`insert into parts ${tx(rows)} on conflict (part_number) do nothing`;
        await log(tx, "PARTS_IMPORTED", "PART", null, `Imported ${rows.length} catalog rows.`);
      });
      return response(request, { ok: true });
    } catch {
      return failure(request, 400, "Unable to import parts.");
    }
  }

  if (path === "/records" && method === "POST") {
    if (!canCount) return failure(request, 403, "Your role cannot create counting entries.");
    const body = await readJsonObject(request, 8_000);
    if (!body) return failure(request, 400, "Invalid counting entry.");
    const partNumber = String(body.part ?? "").trim().toUpperCase();
    const locationCode = String(body.location ?? "").trim().toUpperCase();
    const quantity = Number(body.qty);
    if (!partNumber || !locationCode || !Number.isFinite(quantity) || quantity < 0) return failure(request, 400, "Part, location, and a non-negative quantity are required.");
    try {
      await tenant(async (tx) => {
        const [part] = await tx`select id, description, unit_price from parts where part_number=${partNumber} and status='ACTIVE' limit 1`;
        const [location] = await tx`insert into locations(code,name) values(${locationCode},${locationCode})
          on conflict(code) do update set name=excluded.name returning id`;
        await tx`insert into counting_records(part_id,part_number,part_description,location_id,quantity,unit_price,remarks,counted_by,counted_by_name)
          values(${part?.id ?? null},${partNumber},${part?.description ?? "PART NOT IN MASTER"},${location.id},${quantity},${part ? part.unit_price : 0},
            ${String(body.remarks ?? "").trim().slice(0,2000)},${actor.id},${actor.name})`;
        await log(tx, "COUNT_CREATED", "COUNTING_RECORD", null, `Recorded a count for ${partNumber}.`);
      });
      return response(request, { ok: true }, 201);
    } catch {
      return failure(request, 400, "Unable to create counting entry.");
    }
  }

  const recordMatch = path.match(/^\/records\/([0-9a-f-]+)$/i);
  if (recordMatch && method === "PATCH") {
    if (!canCount) return failure(request, 403, "Your role cannot edit counting entries.");
    const body = await readJsonObject(request, 8_000);
    if (!body) return failure(request, 400, "Invalid counting entry update.");
    try {
      const changed = await tenant(async (tx) => {
        const updates: Record<string, unknown> = {};
        if (body.qty !== undefined) {
          const quantity = Number(body.qty);
          if (!Number.isFinite(quantity) || quantity < 0) return false;
          updates.quantity = quantity;
        }
        if (body.remarks !== undefined) updates.remarks = String(body.remarks).trim().slice(0, 2_000);
        if (body.location !== undefined) {
          const code = String(body.location).trim().toUpperCase();
          if (!code) return false;
          const [location] = await tx`insert into locations(code,name) values(${code},${code}) on conflict(code) do update set name=excluded.name returning id`;
          updates.location_id = location.id;
        }
        if (!Object.keys(updates).length) return false;
        const result = await tx`update counting_records set ${tx(updates)} where id=${recordMatch[1]} returning id`;
        if (result.length) await log(tx, "COUNT_UPDATED", "COUNTING_RECORD", recordMatch[1], "Updated counting entry.");
        return result.length > 0;
      });
      return changed ? response(request, { ok: true }) : failure(request, 404, "Counting entry not found or update is invalid.");
    } catch {
      return failure(request, 400, "Unable to update counting entry.");
    }
  }
  if (recordMatch && method === "DELETE") {
    if (!canManageTenant) return failure(request, 403, "Organisation manager access is required.");
    const count = await tenant(async (tx) => {
      const result = await tx`delete from counting_records where id=${recordMatch[1]} returning id`;
      if (result.length) await log(tx, "COUNT_DELETED", "COUNTING_RECORD", recordMatch[1], "Deleted counting entry.");
      return result.length;
    }).catch(() => 0);
    return count ? response(request, { ok: true }) : failure(request, 404, "Counting entry not found.");
  }

  if (path === "/backup/restore" && method === "POST") {
    if (!canManageTenant) return failure(request, 403, "Organisation manager access is required.");
    const body = await readJsonObject(request, 8_000_000);
    if (!Array.isArray(body?.parts) || !Array.isArray(body?.records) || body.parts.length > 20_000 || body.records.length > 100_000) return failure(request, 400, "Invalid Leadgerix backup.");
    if (body.parts.some((part: Record<string, unknown>) => typeof part.partNumber !== "string" || !part.partNumber.trim() || typeof part.description !== "string" || !part.description.trim() || !Number.isFinite(Number(part.price ?? 0)) || Number(part.price ?? 0) < 0) ||
      body.records.some((record: Record<string, unknown>) => typeof record.part !== "string" || !record.part.trim() || typeof record.location !== "string" || !record.location.trim() || !Number.isFinite(Number(record.qty)) || Number(record.qty) < 0 || !Number.isFinite(Number(record.price ?? 0)) || Number(record.price ?? 0) < 0)) {
      return failure(request, 400, "Backup contains invalid parts or counting entries.");
    }
    try {
      await tenant(async (tx) => {
        await tx`delete from counting_records`;
        await tx`delete from parts`;
        await tx`delete from locations`;
        const uniqueParts = new Map<string, Record<string, unknown>>();
        for (const item of body.parts as Record<string, unknown>[]) {
          const number = String(item.partNumber).trim().toUpperCase();
          if (!uniqueParts.has(number)) uniqueParts.set(number, item);
        }
        const partRows = [...uniqueParts.entries()].map(([number, item]) => ({ part_number: number, description: String(item.description).trim(), unit_price: Number(item.price ?? 0), created_by: actor.id }));
        if (partRows.length) await tx`insert into parts ${tx(partRows)}`;
        const locationCodes = [...new Set((body.records as Record<string, unknown>[]).map((item) => String(item.location).trim().toUpperCase()))];
        if (locationCodes.length) await tx`insert into locations ${tx(locationCodes.map((code) => ({ code, name: code })))}`;
        const parts = await tx`select id, part_number, description, unit_price from parts`;
        const locations = await tx`select id, code from locations`;
        const partsByNumber = new Map(parts.map((part: Record<string, any>) => [part.part_number.toUpperCase(), part]));
        const locationsByCode = new Map(locations.map((location: Record<string, any>) => [location.code.toUpperCase(), location.id]));
        const records = (body.records as Record<string, unknown>[]).map((item) => {
          const number = String(item.part).trim().toUpperCase();
          const part = partsByNumber.get(number) as Record<string, any> | undefined;
          const locCode = String(item.location).trim().toUpperCase();
          return {
            part_id: part?.id ?? null, part_number: number,
            part_description: String(item.description ?? part?.description ?? "PART NOT IN MASTER"),
            location_id: locationsByCode.get(locCode), quantity: Number(item.qty),
            unit_price: Number(item.price ?? part?.unit_price ?? 0), remarks: String(item.remarks ?? ""),
            counted_by: actor.id, counted_by_name: String(item.user ?? actor.name),
          };
        });
        for (let i = 0; i < records.length; i += 1_000) await tx`insert into counting_records ${tx(records.slice(i, i + 1_000))}`;
        await log(tx, "BACKUP_RESTORED", "INVENTORY", null, "Restored inventory from a backup.");
      });
      return response(request, { ok: true });
    } catch {
      return failure(request, 400, "Unable to restore backup.");
    }
  }

  if (path === "/users" && method === "GET") {
    if (!canManageTenant) return failure(request, 403, "Organisation manager access is required.");
    const search = (url.searchParams.get("search") ?? "").trim().slice(0, 120);
    const role = url.searchParams.get("role") ?? "";
    const status = url.searchParams.get("status") ?? "";
    if ((role && !roles.includes(role as typeof roles[number])) || (status && !["ACTIVE", "INACTIVE"].includes(status))) return failure(request, 400, "Invalid user filter.");
    try {
      const users = await tenant(async (tx) => await tx`
        select id, name, login_id, role, status, created_at, updated_at from users
        where (${search} = '' or name ilike ${`%${search}%`} or login_id ilike ${`%${search}%`})
          and (${role} = '' or role::text=${role}) and (${status} = '' or status::text=${status}) order by name
      `);
      return response(request, { users: users.map(publicUser) });
    } catch {
      return failure(request, 500, "Unable to list users.");
    }
  }
  if (path === "/users" && method === "POST") {
    if (!canManageTenant) return failure(request, 403, "Organisation manager access is required.");
    const body = await readJsonObject(request, 8_000);
    const loginId = typeof body?.loginId === "string" ? body.loginId.trim().toLowerCase() : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const role = body?.role;
    const requestedStatus = body?.status === "INACTIVE" ? "INACTIVE" : "ACTIVE";
    if (!isValidLoginId(loginId) || !name || name.length > 120 || password.length < 8 || !roles.includes(role as typeof roles[number]) || (body?.status !== undefined && !["ACTIVE", "INACTIVE"].includes(String(body.status)))) return failure(request, 400, "Provide a valid name, login ID, tenant role, and password of at least 8 characters.");
    const { data: authResult, error: authError } = await supabaseAdmin!.auth.admin.createUser({ email: loginEmail(loginId, organisation.slug), password, email_confirm: true, user_metadata: { login_id: loginId, name, organisation_slug: organisation.slug } });
    if (authError || !authResult.user) return failure(request, 409, "Unable to create account. Check that the login ID is unique.");
    try {
      if (requestedStatus === "INACTIVE") {
        const banResult = await supabaseAdmin!.auth.admin.updateUserById(authResult.user.id, { ban_duration: "876000h" });
        if (banResult.error) throw new Error("Unable to deactivate authentication account.");
      }
      const result = await tenant(async (tx) => {
        const [lockedOrg] = await tx`select status, provisioning_status, subscription_plan_id, subscription_status,
          subscription_entitlements from platform.organisations where id=${organisation.id} for update`;
        if (!lockedOrg || lockedOrg.status !== "ACTIVE" || lockedOrg.provisioning_status !== "ACTIVE") {
          return { denied: { code: "ORGANISATION_INACTIVE", message: "This organisation is not active for account provisioning." } };
        }
        const usage = await activeAccountUsage(tx);
        const assessment = requestedStatus === "ACTIVE"
          ? assessSubscriptionCapacity({ planId: lockedOrg.subscription_plan_id, customEntitlements: lockedOrg.subscription_entitlements ?? undefined, subscriptionStatus: lockedOrg.subscription_status, usage, role: String(role) })
          : assessProspectiveUsage({ planId: lockedOrg.subscription_plan_id, customEntitlements: lockedOrg.subscription_entitlements ?? undefined, subscriptionStatus: lockedOrg.subscription_status, usage });
        if (!assessment.allowed) return { denied: assessment };
        const [created] = await tx`insert into users(auth_user_id,name,login_id,role,status,password_hash)
          values(${authResult.user.id},${name},${loginId},${role},${requestedStatus},null)
          returning id,name,login_id,role,status,created_at,updated_at`;
        await tx`select set_config('app.provisioned_auth_user_id', ${authResult.user.id}, true)`;
        await tx`insert into platform.organisation_memberships(auth_user_id,organisation_id,user_id,login_id)
          values(${authResult.user.id},${organisation.id},${created.id},${loginId})`;
        await log(tx, "USER_CREATED", "USER", created.id, `Created user ${loginId}.`);
        return { user: created };
      });
      if (result.denied) {
        await supabaseAdmin!.auth.admin.deleteUser(authResult.user.id).catch(() => undefined);
        if (String(result.denied.code).startsWith("SUBSCRIPTION_")) return subscriptionFailure(request, result.denied);
        return failure(request, 409, result.denied.message);
      }
      return response(request, { user: publicUser(result.user) }, 201);
    } catch (error) {
      await supabaseAdmin!.auth.admin.deleteUser(authResult.user.id).catch(() => undefined);
      const pgError = error as { code?: string };
      return failure(request, pgError.code === "23505" ? 409 : 500, pgError.code === "23505" ? "Login ID already exists." : "Unable to create user.");
    }
  }

  const userMatch = path.match(/^\/users\/([0-9a-f-]{36})$/i);
  if (userMatch && method === "PATCH") {
    if (!canManageTenant) return failure(request, 403, "Organisation manager access is required.");
    const body = await readJsonObject(request, 8_000);
    if (!body) return failure(request, 400, "Invalid user update.");
    let authRevert: Record<string, any> | null = null;
    try {
      const outcome = await tenant(async (tx) => {
        const [lockedOrg] = await tx`select status, provisioning_status, subscription_plan_id, subscription_status,
          subscription_entitlements from platform.organisations where id=${organisation.id} for update`;
        if (!lockedOrg || lockedOrg.status !== "ACTIVE" || lockedOrg.provisioning_status !== "ACTIVE") {
          return { error: { status: 409, message: "This organisation is not active for account changes." } };
        }
        const [target] = await tx`select u.id,u.auth_user_id,u.name,u.login_id,u.role,u.status,m.is_primary_manager
          from users u left join platform.organisation_memberships m on m.organisation_id=${organisation.id} and m.user_id=u.id
          where u.id=${userMatch[1]} for update of u`;
        if (!target?.auth_user_id) return { error: { status: 404, message: "User not found or not linked to authentication." } };
        if (target.is_primary_manager) return { error: { status: 400, message: "The primary manager is protected from organisation-level account changes." } };
        const nextRole = String(body.role ?? target.role);
        const nextStatus = String(body.status ?? target.status);
        if (!roles.includes(nextRole as typeof roles[number]) || !["ACTIVE", "INACTIVE"].includes(nextStatus)) return { error: { status: 400, message: "Invalid role or status." } };
        if (target.auth_user_id === authUserId && (nextRole !== "MANAGER" || nextStatus !== "ACTIVE")) return { error: { status: 400, message: "You cannot disable or remove your own manager access." } };
        if (target.role === "MANAGER" && target.status === "ACTIVE" && (nextRole !== "MANAGER" || nextStatus !== "ACTIVE")) {
          const [count] = await tx`select count(*)::integer as count from users where role='MANAGER' and status='ACTIVE' and auth_user_id is not null`;
          if (count.count <= 1) return { error: { status: 400, message: "The final active organisation manager must remain active." } };
        }
        const loginId = body.loginId === undefined ? target.login_id : String(body.loginId).trim().toLowerCase();
        const name = body.name === undefined ? target.name : String(body.name).trim();
        const password = body.password === undefined ? null : String(body.password);
        if (!isValidLoginId(loginId) || !name || name.length > 120 || (password !== null && password.length < 8)) return { error: { status: 400, message: "Check the account name, login ID, and password." } };
        const seatChange = (target.status !== "ACTIVE" && nextStatus === "ACTIVE") ||
          (target.status === "ACTIVE" && nextStatus === "ACTIVE" && nextRole !== target.role);
        if (seatChange) {
          const usage = await activeAccountUsage(tx);
          if (target.status === "ACTIVE") {
            const previousCategory = target.role === "MANAGER" ? "managers" : target.role === "USER" ? "users" : "viewers";
            usage[previousCategory] = Math.max(0, usage[previousCategory] - 1);
          }
          if (nextStatus === "ACTIVE") {
            const nextCategory = nextRole === "MANAGER" ? "managers" : nextRole === "USER" ? "users" : "viewers";
            usage[nextCategory] += 1;
          }
          const capacity = assessProspectiveUsage({ planId: lockedOrg.subscription_plan_id, customEntitlements: lockedOrg.subscription_entitlements ?? undefined, subscriptionStatus: lockedOrg.subscription_status, usage });
          if (!capacity.allowed) return { denied: capacity };
        }
        const authUpdates: Record<string, unknown> = { email: loginEmail(loginId, organisation.slug), ban_duration: nextStatus === "ACTIVE" ? "none" : "876000h", user_metadata: { login_id: loginId, name, organisation_slug: organisation.slug } };
        if (password !== null) authUpdates.password = password;
        const authUpdate = await supabaseAdmin!.auth.admin.updateUserById(target.auth_user_id, authUpdates);
        if (authUpdate.error) return { error: { status: 400, message: "Unable to update authentication account." } };
        authRevert = target;
        const [updated] = await tx`update users set name=${name}, login_id=${loginId}, role=${nextRole}, status=${nextStatus}
          where id=${target.id} returning id,name,login_id,role,status,created_at,updated_at`;
        await tx`update platform.organisation_memberships set login_id=${loginId} where auth_user_id=${target.auth_user_id}`;
        const action = nextStatus !== target.status ? `USER_${nextStatus}` : nextRole !== target.role ? "ROLE_CHANGED" : password ? "PASSWORD_CHANGED" : "USER_UPDATED";
        await log(tx, action, "USER", target.id, `Updated user ${loginId}.`);
        return { user: updated };
      });
      if (outcome.error) return failure(request, outcome.error.status, outcome.error.message);
      if (outcome.denied) return subscriptionFailure(request, outcome.denied);
      return response(request, { user: publicUser(outcome.user) });
    } catch (error) {
      if (authRevert) await supabaseAdmin!.auth.admin.updateUserById(authRevert.auth_user_id, {
        email: loginEmail(authRevert.login_id, organisation.slug),
        ban_duration: authRevert.status === "ACTIVE" ? "none" : "876000h",
        user_metadata: { login_id: authRevert.login_id, name: authRevert.name, organisation_slug: organisation.slug },
      });
      const pgError = error as { code?: string };
      if (pgError.code === "23505") return failure(request, 409, "Login ID already exists in this organisation.");
      return failure(request, 400, "Unable to update user.");
    }
  }
  if (userMatch && method === "DELETE") {
    if (!canManageTenant) return failure(request, 403, "Organisation manager access is required.");
    const target = await tenant(async (tx) => {
      const [user] = await tx`select u.id,u.auth_user_id,u.role,u.status,u.login_id,m.is_primary_manager
        from users u left join platform.organisation_memberships m
          on m.organisation_id=${organisation.id} and m.user_id=u.id where u.id=${userMatch[1]}`;
      return user ?? null;
    }).catch(() => null);
    if (!target) return failure(request, 404, "User not found.");
    if (target.is_primary_manager) return failure(request, 400, "The primary manager is protected from organisation-level deletion or deactivation.");
    if (target.auth_user_id === authUserId) return failure(request, 400, "You cannot deactivate your own account.");
    if (target.role === "MANAGER" && target.status === "ACTIVE") {
      const [count] = await tenant(async (tx) => await tx`select count(*)::integer as count from users where role='MANAGER' and status='ACTIVE' and auth_user_id is not null`);
      if (count.count <= 1) return failure(request, 400, "The final active organisation manager cannot be deactivated.");
    }
    const authUpdate = await supabaseAdmin!.auth.admin.updateUserById(target.auth_user_id, { ban_duration: "876000h" });
    if (authUpdate.error) return failure(request, 400, "Unable to deactivate authentication account.");
    await tenant(async (tx) => {
      await tx`update users set status='INACTIVE' where id=${target.id}`;
      await log(tx, "USER_DEACTIVATED", "USER", target.id, `Deactivated user ${target.login_id}.`);
    });
    return response(request, { ok: true });
  }

  return failure(request, 404, "API route not found.");
}

async function main(request: Request) {
  const origin = request.headers.get("Origin") ?? "";
  if (origin && !allowedOrigins.has(origin)) return failure(request, 403, "Origin is not allowed.");
  if (request.method === "OPTIONS") return response(request, {}, 204);
  if (!supabaseAuth || !supabaseAdmin) {
    console.error("Missing Supabase URL or injected publishable/secret API keys.");
    return failure(request, 500, "Server configuration error. Check the Edge Function secrets.");
  }

  const url = new URL(request.url);
  const path = url.pathname
    .replace(/^\/functions\/v1\/ledgerix-api(?=\/|$)/, "")
    .replace(/^\/ledgerix-api(?=\/|$)/, "") || "/";

  if (path === "/public-requests" && request.method === "POST") {
    const contentLength = Number(request.headers.get("Content-Length") ?? 0);
    if (contentLength > 12_000) return failure(request, 413, "Request is too large.");
    let body: Record<string, unknown>;
    try {
      const rawBody = await readLimitedText(request, 12_000);
      if (rawBody === null) return failure(request, 413, "Request is too large.");
      body = JSON.parse(rawBody);
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body.");
    } catch {
      return failure(request, 400, "Please check the form fields and try again.");
    }

    if (typeof body.website === "string" && body.website.trim()) {
      return failure(request, 400, "Unable to submit this request.");
    }
    const allowedCategories: Record<string, string[]> = {
      contact: ["General enquiry", "Request a demo", "Subscription plans", "Product information", "Other"],
      support: ["Account & login", "Part master", "Counting & audit records", "Locations", "Permissions", "Other"],
      complaint: ["Product or service", "Privacy", "Billing", "Other"],
      feedback: ["General feedback", "Feature suggestion", "Usability feedback", "Bug report", "Other"],
    };
    const textField = (key: string, max: number, required = false) => {
      const rawValue = body[key];
      const value = typeof rawValue === "string" ? rawValue.trim() : "";
      if ((required && !value) || value.length > max) return null;
      return value || null;
    };
    const type = typeof body.type === "string" ? body.type : "";
    const category = typeof body.category === "string" ? body.category : "";
    const name = textField("name", 120, true);
    const email = textField("email", 254, true);
    const organisation = textField("organisation", 160);
    const phone = textField("phone", 40);
    const subject = textField("subject", 180, true);
    const message = textField("message", 5000, true);
    const relatedReference = textField("relatedReference", 80);
    const rawSatisfaction = body.satisfaction;
    if (rawSatisfaction !== null && rawSatisfaction !== undefined &&
      (typeof rawSatisfaction !== "number" || !Number.isInteger(rawSatisfaction) || rawSatisfaction < 1 || rawSatisfaction > 5)) {
      return failure(request, 400, "Please check the required fields, email address, and rating.");
    }
    const satisfaction: number | null = typeof rawSatisfaction === "number" ? rawSatisfaction : null;
    if (
      !allowedCategories[type]?.includes(category) || !name || !email || !subject || !message ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return failure(request, 400, "Please check the required fields, email address, and rating.");
    }
    const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const clientIp = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip") ?? forwardedIp;
    if (!clientIp?.trim() || clientIp.length > 64) return failure(request, 503, "Secure request protection is temporarily unavailable. Please email Leadgerix.");
    const ipMaterial = new TextEncoder().encode(`${secretKey}:${clientIp.trim()}`);
    const digest = await crypto.subtle.digest("SHA-256", ipMaterial);
    const ipHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");

    let submitterUserId: string | null = null;
    let submitterAuthUserId: string | null = null;
    const authorization = request.headers.get("Authorization");
    const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (accessToken) {
      const { data: authResult, error: authError } = await supabaseAuth.auth.getUser(accessToken);
      if (authError || !authResult.user) return failure(request, 401, "Your session has expired. Please sign in again.");
      submitterAuthUserId = authResult.user.id;
      const identity = await resolveIdentity(authResult.user.id).catch(() => null);
      if (database && !identity) return failure(request, 403, "This account has no active organisation membership.");
      if (identity?.platformAdmin) {
        // The Leadgerix owner can submit and track requests without a tenant membership.
      } else if (identity?.actor) {
        if (!isActiveTenantIdentity(identity)) {
          return failure(request, 403, "This account or organisation is not active.");
        }
        if (identity.organisation.schema_name === "public") submitterUserId = identity.actor.id;
      } else if (database) {
        return failure(request, 403, "This account has no active organisation membership.");
      }
      if (!database) {
        const { data: actor, error: actorError } = await supabaseAdmin
          .from("users")
          .select("id, status")
          .eq("auth_user_id", authResult.user.id)
          .maybeSingle();
        if (actorError) return failure(request, 500, "Unable to verify your account.");
        if (!actor || actor.status !== "ACTIVE") return failure(request, 403, "This account is not active.");
        submitterUserId = actor.id;
      }
    }

    const { data, error } = await supabaseAdmin.rpc("submit_public_request_with_identity", {
      p_ip_hash: ipHash,
      p_request_type: type,
      p_category: category,
      p_name: name,
      p_email: email,
      p_organisation: organisation,
      p_phone: phone,
      p_subject: subject,
      p_message: message,
      p_related_reference: relatedReference,
      p_satisfaction: satisfaction,
      p_submitter_user_id: submitterUserId,
      p_submitter_auth_user_id: submitterAuthUserId,
      p_daily_limit: 5,
    });
    if (error) {
      console.error("Unable to save public request:", error.message);
      return failure(request, 500, "We couldn’t save your request. Please email Leadgerix and try again later.");
    }
    const result = Array.isArray(data) ? data[0] : data;
    if (result?.rate_limited) return failure(request, 429, "The daily submission limit has been reached. Please try again tomorrow or email Leadgerix.");
    if (!result?.reference_code) return failure(request, 500, "We couldn’t confirm your request. Please email Leadgerix and try again later.");
    return response(request, { referenceCode: result.reference_code }, 201);
  }

  const authorization = request.headers.get("Authorization");
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return failure(request, 401, "Authentication required.");

  const { data: authResult, error: authError } = await supabaseAuth.auth.getUser(accessToken);
  if (authError || !authResult.user) {
    if (authError) console.warn("Supabase access token validation failed:", authError.message);
    return failure(request, 401, "Authentication required.");
  }

  if (!database) return failure(request, 503, "Tenant identity service is not configured.");

  let identity: Record<string, any> | null = null;
  try {
    identity = await resolveIdentity(authResult.user.id) as Record<string, any> | null;
  } catch (error) {
    const databaseError = error as { name?: unknown; code?: unknown };
    console.error("Unable to establish organisation context.", {
      errorName: typeof databaseError?.name === "string" ? databaseError.name : "UnknownError",
      errorCode: typeof databaseError?.code === "string" ? databaseError.code : "UNKNOWN",
    });
    return failure(request, 503, "Unable to establish the organisation context.");
  }
  if (path === "/my-public-requests" || path.startsWith("/my-public-requests/")) {
    if (!identity?.platformAdmin && (!identity?.actor || !isActiveTenantIdentity(identity))) {
      return failure(request, 403, "This account has no active organisation membership.");
    }
    return await handleMyPublicRequestHistory(request, authResult.user.id, url, path);
  }
  if (path === "/me" || path === "/me/profile-picture") {
    if (identity?.platformAdmin) return await handleMyProfile(request, authResult.user.id, identity, path);
    if (!identity?.actor) return failure(request, 403, "This account has no active organisation membership.");
    if (!isActiveTenantIdentity(identity)) return failure(request, 403, "This account or organisation is not active.");
    return await handleMyProfile(request, authResult.user.id, identity, path);
  }
  if (["/organisations/code-availability", "/organisations/username-availability"].includes(path) && !identity?.platformAdmin) {
    return failure(request, 403, "Leadgerix Admin access is required.");
  }
  if (identity?.platformAdmin) {
    if (path.startsWith("/notifications")) return await handleNotificationApi(request, authResult.user.id, identity, path);
    return await handlePlatformAdmin(request, authResult.user.id, url, path);
  }
  if (!identity?.actor) return failure(request, 403, "This account has no active organisation membership.");
  if (identity?.actor) {
    if (!isActiveTenantIdentity(identity)) {
      return failure(request, 403, "This account or organisation is not active.");
    }
    if (path.startsWith("/notifications")) return await handleNotificationApi(request, authResult.user.id, identity, path);
    if (path.startsWith("/organisation/")) {
      return await handleTenantApi(request, authResult.user.id, identity, url, path);
    }
    if (path === "/users" || path.startsWith("/users/")) {
      return await handleTenantApi(request, authResult.user.id, identity, url, path);
    }
    if (identity.organisation.schema_name !== "public") {
      return await handleTenantApi(request, authResult.user.id, identity, url, path);
    }
    if (path === "/me" && request.method === "GET") {
      return response(request, {
        user: {
          ...publicUser(identity.actor),
          isPrimaryManager: Boolean(identity.membership.is_primary_manager),
          organisation: { id: identity.organisation.id, name: identity.organisation.name, slug: identity.organisation.slug },
        },
      });
    }
  }

  const { data: actor, error: actorError } = await supabaseAdmin
    .from("users")
    .select("id, auth_user_id, name, login_id, role, status, created_at, updated_at")
    .eq("auth_user_id", authResult.user.id)
    .maybeSingle();

  if (actorError) {
    console.error("Unable to load user profile:", actorError.message);
    return failure(request, 500, "Unable to load user profile.");
  }
  if (!actor || actor.status !== "ACTIVE") {
    return failure(request, 403, "This account is not active or has not been provisioned.");
  }

  const method = request.method;
  const isManager = actor.role === "MANAGER";
  const canCount = ["MANAGER", "USER"].includes(actor.role);
  const canEditRecords = canCount;

  if (path === "/public-requests" || path.startsWith("/public-requests/")) {
    return failure(request, 403, "Leadgerix Admin access is required.");
  }

  if (path === "/public-requests") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    if (method !== "GET") return failure(request, 405, "Method not allowed.");
    const requestGroups: Record<string, string[]> = {
      "complaints-feedback": ["complaint", "feedback"],
      enquiries: ["contact", "support"],
    };
    const group = url.searchParams.get("group") ?? "";
    const requestTypes = requestGroups[group];
    if (!requestTypes) return failure(request, 400, "Choose a valid request group.");
    const { data, error } = await supabaseAdmin
      .from("public_requests")
      .select("id, reference_code, request_type, category, name, subject, status, created_at, updated_at")
      .in("request_type", requestTypes)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      console.error("Unable to load public requests:", error.message);
      return failure(request, 500, "Unable to load public requests.");
    }
    return response(request, { requests: data.map(publicRequestSummary) });
  }

  const publicRequestMatch = path.match(/^\/public-requests\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  if (publicRequestMatch) {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    if (method === "GET") {
      const { data, error } = await supabaseAdmin
        .from("public_requests")
        .select("id, reference_code, request_type, category, name, email, organisation, phone, subject, message, related_reference, satisfaction, status, created_at, updated_at")
        .eq("id", publicRequestMatch[1])
        .maybeSingle();
      if (error) return failure(request, 500, "Unable to load request details.");
      if (!data) return failure(request, 404, "Request not found.");
      return response(request, { request: publicRequestDetails(data) });
    }
    if (method === "PATCH") {
      let body: Record<string, unknown>;
      try {
        const rawBody = await readLimitedText(request, 2_000);
        if (rawBody === null) return failure(request, 413, "Request is too large.");
        body = JSON.parse(rawBody);
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body.");
      } catch {
        return failure(request, 400, "Choose a valid request status.");
      }
      const status = String(body.status);
      if (!["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"].includes(status)) {
        return failure(request, 400, "Choose a valid request status.");
      }
      const { data: updatedId, error: updateError } = await supabaseAdmin
        .rpc("update_public_request_status", {
          p_request_id: publicRequestMatch[1],
          p_status: status,
          p_actor_auth_user_id: authUserId,
        });
      if (updateError) return failure(request, 400, "Unable to update request status.");
      if (!updatedId) return failure(request, 404, "Request not found.");
      const { data, error } = await supabaseAdmin
        .from("public_requests")
        .select("id, reference_code, request_type, category, name, email, organisation, phone, subject, message, related_reference, satisfaction, status, created_at, updated_at")
        .eq("id", updatedId)
        .maybeSingle();
      if (error || !data) return failure(request, 500, "Unable to reload the updated request.");
      return response(request, { request: publicRequestDetails(data) });
    }
    return failure(request, 405, "Method not allowed.");
  }

  if (path === "/me" && method === "GET") {
    return response(request, { user: publicUser(actor) });
  }

  if (path === "/inventory" && method === "GET") {
    const [partsResult, recordsResult] = await Promise.all([
      supabaseAdmin
        .from("parts")
        .select("id, part_number, description, unit_price")
        .eq("status", "ACTIVE")
        .order("part_number"),
      supabaseAdmin
        .from("counting_records")
        .select(`
          id, part_number, part_description, quantity, unit_price, remarks, created_at, counted_by_name,
          location:locations!counting_records_location_id_fkey(code),
          counter:users!counting_records_counted_by_fkey(name, login_id)
        `)
        .order("created_at", { ascending: false }),
    ]);
    if (partsResult.error || recordsResult.error) {
      console.error("Unable to load inventory:", partsResult.error?.message ?? recordsResult.error?.message);
      return failure(request, 500, "Unable to load inventory.");
    }
    return response(request, {
      parts: partsResult.data.map((part) => ({
        id: part.id,
        partNumber: part.part_number,
        description: part.description,
        price: Number(part.unit_price),
      })),
      records: recordsResult.data.map((record) => ({
        id: record.id,
        part: record.part_number,
        description: record.part_description,
        location: record.location?.code ?? "",
        qty: Number(record.quantity),
        price: Number(record.unit_price),
        value: Number(record.quantity) * Number(record.unit_price),
        remarks: record.remarks,
        user: record.counted_by_name || record.counter?.name || record.counter?.login_id || "",
        time: new Date(record.created_at).toLocaleString("en-IN"),
      })),
    });
  }

  if (path === "/parts" && method === "POST") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    const body = await request.json();
    const partNumber = String(body.partNumber ?? "").trim().toUpperCase();
    const description = String(body.description ?? "").trim();
    const price = Number(body.price);
    if (!partNumber || partNumber.length > 120 || !description || description.length > 500 || !Number.isFinite(price) || price < 0) {
      return failure(request, 400, "Part number, description, and a non-negative price are required.");
    }
    const { data, error } = await supabaseAdmin
      .from("parts")
      .insert({ part_number: partNumber, description, unit_price: price, created_by: actor.id })
      .select("id")
      .single();
    if (error) return failure(request, error.code === "23505" ? 409 : 400, error.code === "23505" ? "Part number already exists." : "Unable to add part.");
    return response(request, { id: data.id }, 201);
  }

  const partMatch = path.match(/^\/parts\/([0-9a-f-]+)$/i);
  if (partMatch && method === "PATCH") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    const body = await request.json();
    const updates: Record<string, unknown> = {};
    if (body.description !== undefined) {
      const description = String(body.description).trim();
      if (!description || description.length > 500) return failure(request, 400, "Description is required.");
      updates.description = description;
    }
    if (body.price !== undefined) {
      const price = Number(body.price);
      if (!Number.isFinite(price) || price < 0) return failure(request, 400, "Price must be non-negative.");
      updates.unit_price = price;
    }
    if (!Object.keys(updates).length) return failure(request, 400, "No part changes provided.");
    const { error } = await supabaseAdmin.from("parts").update(updates).eq("id", partMatch[1]);
    if (error) return failure(request, 400, "Unable to update part.");
    return response(request, { ok: true });
  }
  if (partMatch && method === "DELETE") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    const { error } = await supabaseAdmin
      .from("parts")
      .update({ status: "INACTIVE" })
      .eq("id", partMatch[1]);
    if (error) return failure(request, 400, "Unable to remove part.");
    return response(request, { ok: true });
  }
  if (path === "/parts/import" && method === "POST") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    const body = await request.json();
    if (!Array.isArray(body.parts) || body.parts.length > 5000) return failure(request, 400, "Invalid part import.");
    const rows = body.parts.map((part: Record<string, unknown>) => ({
      part_number: String(part.partNumber ?? "").trim().toUpperCase(),
      description: String(part.description ?? "").trim(),
      unit_price: Number(part.price ?? 0),
      created_by: actor.id,
    }));
    if (rows.some((part) => !part.part_number || !part.description || !Number.isFinite(part.unit_price) || part.unit_price < 0)) {
      return failure(request, 400, "Imported parts contain invalid values.");
    }
    if (rows.length) {
      const { error } = await supabaseAdmin
        .from("parts")
        .upsert(rows, { onConflict: "part_number", ignoreDuplicates: true });
      if (error) return failure(request, 400, "Unable to import parts.");
    }
    return response(request, { ok: true });
  }

  if (path === "/records" && method === "POST") {
    if (!canCount) return failure(request, 403, "Your role cannot create counting entries.");
    const body = await request.json();
    const partNumber = String(body.part ?? "").trim().toUpperCase();
    const locationCode = String(body.location ?? "").trim().toUpperCase();
    const quantity = Number(body.qty);
    if (!partNumber || !locationCode || !Number.isFinite(quantity) || quantity < 0) {
      return failure(request, 400, "Part, location, and a non-negative quantity are required.");
    }
    const { data: part, error: partError } = await supabaseAdmin
      .from("parts")
      .select("id, description, unit_price")
      .eq("part_number", partNumber)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (partError) return failure(request, 500, "Unable to find part.");
    const { data: location, error: locationError } = await supabaseAdmin
      .from("locations")
      .upsert({ code: locationCode, name: locationCode }, { onConflict: "code" })
      .select("id")
      .single();
    if (locationError) return failure(request, 500, "Unable to save location.");
    const { error } = await supabaseAdmin.from("counting_records").insert({
      part_id: part?.id ?? null,
      part_number: partNumber,
      part_description: part?.description ?? "PART NOT IN MASTER",
      location_id: location.id,
      quantity,
      unit_price: part ? Number(part.unit_price) : 0,
      remarks: String(body.remarks ?? "").trim().slice(0, 2000),
      counted_by: actor.id,
      counted_by_name: actor.name,
    });
    if (error) return failure(request, 400, "Unable to create counting entry.");
    return response(request, { ok: true }, 201);
  }

  const recordMatch = path.match(/^\/records\/([0-9a-f-]+)$/i);
  if (recordMatch && method === "PATCH") {
    if (!canEditRecords) return failure(request, 403, "Your role cannot edit counting entries.");
    const body = await request.json();
    const updates: Record<string, unknown> = {};
    if (body.qty !== undefined) {
      const quantity = Number(body.qty);
      if (!Number.isFinite(quantity) || quantity < 0) return failure(request, 400, "Quantity must be non-negative.");
      updates.quantity = quantity;
    }
    if (body.remarks !== undefined) updates.remarks = String(body.remarks).trim().slice(0, 2000);
    if (body.location !== undefined) {
      const code = String(body.location).trim().toUpperCase();
      if (!code) return failure(request, 400, "Location is required.");
      const { data: location, error } = await supabaseAdmin
        .from("locations")
        .upsert({ code, name: code }, { onConflict: "code" })
        .select("id")
        .single();
      if (error) return failure(request, 500, "Unable to save location.");
      updates.location_id = location.id;
    }
    if (!Object.keys(updates).length) return failure(request, 400, "No entry changes provided.");
    const { error } = await supabaseAdmin
      .from("counting_records")
      .update(updates)
      .eq("id", recordMatch[1]);
    if (error) return failure(request, 400, "Unable to update counting entry.");
    return response(request, { ok: true });
  }
  if (recordMatch && method === "DELETE") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    const { error } = await supabaseAdmin.from("counting_records").delete().eq("id", recordMatch[1]);
    if (error) return failure(request, 400, "Unable to delete counting entry.");
    return response(request, { ok: true });
  }

  if (path === "/backup/restore" && method === "POST") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    const body = await request.json();
    if (!Array.isArray(body.parts) || !Array.isArray(body.records)) return failure(request, 400, "Invalid Leadgerix backup.");
    if (
      body.parts.some((part: Record<string, unknown>) =>
        typeof part.partNumber !== "string" ||
        !part.partNumber.trim() ||
        typeof part.description !== "string" ||
        !part.description.trim() ||
        !Number.isFinite(Number(part.price ?? 0)) ||
        Number(part.price ?? 0) < 0
      ) ||
      body.records.some((record: Record<string, unknown>) =>
        typeof record.part !== "string" ||
        !record.part.trim() ||
        typeof record.location !== "string" ||
        !record.location.trim() ||
        !Number.isFinite(Number(record.qty)) ||
        Number(record.qty) < 0 ||
        !Number.isFinite(Number(record.price ?? 0)) ||
        Number(record.price ?? 0) < 0
      )
    ) {
      return failure(request, 400, "Backup contains invalid parts or counting entries.");
    }
    const { error } = await supabaseAdmin.rpc("restore_inventory", {
      backup_parts: body.parts,
      backup_records: body.records,
      actor_id: actor.id,
    });
    if (error) {
      console.error("Unable to restore inventory:", error.message);
      return failure(request, 400, "Unable to restore backup.");
    }
    return response(request, { ok: true });
  }

  if (path === "/users" && method === "GET") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    let query = supabaseAdmin
      .from("users")
      .select("id, auth_user_id, name, login_id, role, status, created_at, updated_at")
      .not("auth_user_id", "is", null)
      .order("name");
    const search = url.searchParams.get("search")?.trim();
    const role = url.searchParams.get("role");
    const status = url.searchParams.get("status");
    if (search) {
      const safeSearch = search.slice(0, 120).replace(/[(),]/g, "");
      query = query.or(`name.ilike.%${safeSearch}%,login_id.ilike.%${safeSearch}%`);
    }
    if (role) query = query.eq("role", role);
    if (status) query = query.eq("status", status);
    const { data, error } = await query;
    if (error) return failure(request, 500, "Unable to list users.");
    return response(request, { users: data.map(publicUser) });
  }
  if (path === "/users" && method === "POST") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    const body = await request.json();
    const loginId = String(body.loginId ?? "").trim().toLowerCase();
    const name = String(body.name ?? "").trim();
    const password = String(body.password ?? "");
    const role = body.role;
    if (!isValidLoginId(loginId) || !name || name.length > 120 || password.length < 8 || !roles.includes(role)) {
      return failure(request, 400, "Provide a valid name, login ID, role, and password of at least 8 characters.");
    }
    const { data: authResult, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: loginEmail(loginId),
      password,
      email_confirm: true,
      user_metadata: { login_id: loginId, name },
    });
    if (authError) return failure(request, 409, "Unable to create account. Check that the login ID is unique.");
    const { data, error } = await supabaseAdmin
      .from("users")
      .insert({
        auth_user_id: authResult.user.id,
        name,
        login_id: loginId,
        role,
        status: body.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
        password_hash: null,
      })
      .select("id, auth_user_id, name, login_id, role, status, created_at, updated_at")
      .single();
    if (error) {
      await supabaseAdmin.auth.admin.deleteUser(authResult.user.id);
      return failure(request, error.code === "23505" ? 409 : 500, "Unable to create user profile.");
    }
    return response(request, { user: publicUser(data) }, 201);
  }

  const userMatch = path.match(/^\/users\/([0-9a-f-]+)$/i);
  if (userMatch && method === "PATCH") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    const body = await request.json();
    const { data: target, error: targetError } = await supabaseAdmin
      .from("users")
      .select("id, auth_user_id, name, login_id, role, status")
      .eq("id", userMatch[1])
      .maybeSingle();
    if (targetError || !target?.auth_user_id) return failure(request, 404, "User not found or not linked to Supabase Auth.");
    const nextRole = body.role ?? target.role;
    const nextStatus = body.status ?? target.status;
    if (!roles.includes(nextRole) || !["ACTIVE", "INACTIVE"].includes(nextStatus)) {
      return failure(request, 400, "Invalid role or status.");
    }
    if (target.auth_user_id === authResult.user.id && (nextRole !== "MANAGER" || nextStatus !== "ACTIVE")) {
      return failure(request, 400, "You cannot disable or remove your own manager access.");
    }
    if (target.role === "MANAGER" && target.status === "ACTIVE" && (nextRole !== "MANAGER" || nextStatus !== "ACTIVE")) {
      const { count, error } = await supabaseAdmin
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("role", "MANAGER")
        .eq("status", "ACTIVE")
        .not("auth_user_id", "is", null);
      if (error) return failure(request, 500, "Unable to verify active organisation managers.");
      if ((count ?? 0) <= 1) return failure(request, 400, "The final active organisation manager must remain active.");
    }
    const updates: Record<string, unknown> = { role: nextRole, status: nextStatus };
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name || name.length > 120) return failure(request, 400, "Name must be between 1 and 120 characters.");
      updates.name = name;
    }
    if (body.loginId !== undefined) {
      if (!isValidLoginId(body.loginId)) return failure(request, 400, "Invalid login ID.");
      updates.login_id = body.loginId.trim().toLowerCase();
    }
    const authUpdates: Record<string, unknown> = {};
    if (body.loginId !== undefined) authUpdates.email = loginEmail(String(updates.login_id));
    if (body.password !== undefined) {
      if (String(body.password).length < 8) return failure(request, 400, "Password must be at least 8 characters.");
      authUpdates.password = body.password;
    }
    if (updates.name !== undefined || updates.login_id !== undefined) {
      authUpdates.user_metadata = { login_id: updates.login_id ?? target.login_id, name: updates.name ?? target.name };
    }
    if (Object.keys(authUpdates).length) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(target.auth_user_id, authUpdates);
      if (error) return failure(request, 400, "Unable to update Supabase Auth account.");
    }
    const { data, error } = await supabaseAdmin
      .from("users")
      .update(updates)
      .eq("id", target.id)
      .select("id, auth_user_id, name, login_id, role, status, created_at, updated_at")
      .single();
    if (error) return failure(request, error.code === "23505" ? 409 : 400, "Unable to update user.");
    return response(request, { user: publicUser(data) });
  }
  if (userMatch && method === "DELETE") {
    if (!isManager) return failure(request, 403, "Organisation manager access is required.");
    const { data: target, error } = await supabaseAdmin
      .from("users")
      .select("id, auth_user_id, role, status")
      .eq("id", userMatch[1])
      .maybeSingle();
    if (error || !target) return failure(request, 404, "User not found.");
    if (target.auth_user_id === authResult.user.id) return failure(request, 400, "You cannot deactivate your own account.");
    if (target.role === "MANAGER" && target.status === "ACTIVE") {
      const { count, error: countError } = await supabaseAdmin
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("role", "MANAGER")
        .eq("status", "ACTIVE")
        .not("auth_user_id", "is", null);
      if (countError) return failure(request, 500, "Unable to verify active organisation managers.");
      if ((count ?? 0) <= 1) return failure(request, 400, "The final active organisation manager cannot be deactivated.");
    }
    const { error: updateError } = await supabaseAdmin
      .from("users")
      .update({ status: "INACTIVE" })
      .eq("id", target.id);
    if (updateError) return failure(request, 400, "Unable to deactivate user.");
    return response(request, { ok: true });
  }

  return failure(request, 404, "API route not found.");
}

Deno.serve(async (request) => {
  try {
    return await main(request);
  } catch (error) {
    console.error("Leadgerix Edge Function error:", error);
    return failure(request, 500, "Unexpected server error.");
  }
});
