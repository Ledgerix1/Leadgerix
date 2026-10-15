import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const publishableKeys = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");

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

const loginEmail = (loginId: string) => `${loginId.toLowerCase()}@ledgerix.invalid`;
const roles = ["ADMIN", "MANAGER", "USER", "VIEWER"] as const;

function response(request: Request, data: unknown, status = 200) {
  const origin = request.headers.get("Origin") ?? "";
  const headers = new Headers({
    "Content-Type": "application/json",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    Vary: "Origin",
  });
  if (allowedOrigins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers });
}

function failure(request: Request, status: number, error: string) {
  return response(request, { error }, status);
}

function publicUser(user: Record<string, unknown>) {
  return {
    id: user.id,
    name: user.name,
    loginId: user.login_id,
    role: user.role,
    status: user.status,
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

function isValidLoginId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9._-]{3,60}$/i.test(value.trim());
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
    if (!clientIp?.trim() || clientIp.length > 64) return failure(request, 503, "Secure request protection is temporarily unavailable. Please email Ledgerix.");
    const ipMaterial = new TextEncoder().encode(`${secretKey}:${clientIp.trim()}`);
    const digest = await crypto.subtle.digest("SHA-256", ipMaterial);
    const ipHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");

    let submitterUserId: string | null = null;
    const authorization = request.headers.get("Authorization");
    const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (accessToken) {
      const { data: authResult, error: authError } = await supabaseAuth.auth.getUser(accessToken);
      if (authError || !authResult.user) return failure(request, 401, "Your session has expired. Please sign in again.");
      const { data: actor, error: actorError } = await supabaseAdmin
        .from("users")
        .select("id, status")
        .eq("auth_user_id", authResult.user.id)
        .maybeSingle();
      if (actorError) return failure(request, 500, "Unable to verify your account.");
      if (!actor || actor.status !== "ACTIVE") return failure(request, 403, "This account is not active.");
      submitterUserId = actor.id;
    }

    const { data, error } = await supabaseAdmin.rpc("submit_public_request", {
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
      p_daily_limit: 5,
    });
    if (error) {
      console.error("Unable to save public request:", error.message);
      return failure(request, 500, "We couldn’t save your request. Please email Ledgerix and try again later.");
    }
    const result = Array.isArray(data) ? data[0] : data;
    if (result?.rate_limited) return failure(request, 429, "The daily submission limit has been reached. Please try again tomorrow or email Ledgerix.");
    if (!result?.reference_code) return failure(request, 500, "We couldn’t confirm your request. Please email Ledgerix and try again later.");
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
  const admin = actor.role === "ADMIN";
  const canCount = ["ADMIN", "MANAGER", "USER"].includes(actor.role);
  const canEditRecords = canCount;

  if (path === "/public-requests") {
    if (!admin) return failure(request, 403, "Administrator access is required.");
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
    if (!admin) return failure(request, 403, "Administrator access is required.");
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
      const { data, error } = await supabaseAdmin
        .from("public_requests")
        .update({ status })
        .eq("id", publicRequestMatch[1])
        .select("id, reference_code, request_type, category, name, email, organisation, phone, subject, message, related_reference, satisfaction, status, created_at, updated_at")
        .maybeSingle();
      if (error) return failure(request, 400, "Unable to update request status.");
      if (!data) return failure(request, 404, "Request not found.");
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
    if (!admin) return failure(request, 403, "Administrator access is required.");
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
    if (!admin) return failure(request, 403, "Administrator access is required.");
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
    if (!admin) return failure(request, 403, "Administrator access is required.");
    const { error } = await supabaseAdmin
      .from("parts")
      .update({ status: "INACTIVE" })
      .eq("id", partMatch[1]);
    if (error) return failure(request, 400, "Unable to remove part.");
    return response(request, { ok: true });
  }
  if (path === "/parts/import" && method === "POST") {
    if (!admin) return failure(request, 403, "Administrator access is required.");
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
    if (!admin) return failure(request, 403, "Administrator access is required.");
    const { error } = await supabaseAdmin.from("counting_records").delete().eq("id", recordMatch[1]);
    if (error) return failure(request, 400, "Unable to delete counting entry.");
    return response(request, { ok: true });
  }

  if (path === "/backup/restore" && method === "POST") {
    if (!admin) return failure(request, 403, "Administrator access is required.");
    const body = await request.json();
    if (!Array.isArray(body.parts) || !Array.isArray(body.records)) return failure(request, 400, "Invalid Ledgerix backup.");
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
    if (!admin) return failure(request, 403, "Administrator access is required.");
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
    if (!admin) return failure(request, 403, "Administrator access is required.");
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
    if (!admin) return failure(request, 403, "Administrator access is required.");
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
    if (target.auth_user_id === authResult.user.id && (nextRole !== "ADMIN" || nextStatus !== "ACTIVE")) {
      return failure(request, 400, "You cannot disable or remove your own ADMIN access.");
    }
    if (target.role === "ADMIN" && target.status === "ACTIVE" && (nextRole !== "ADMIN" || nextStatus !== "ACTIVE")) {
      const { count, error } = await supabaseAdmin
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("role", "ADMIN")
        .eq("status", "ACTIVE")
        .not("auth_user_id", "is", null);
      if (error) return failure(request, 500, "Unable to verify active administrator accounts.");
      if ((count ?? 0) <= 1) return failure(request, 400, "The final active ADMIN account must remain active.");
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
    if (!admin) return failure(request, 403, "Administrator access is required.");
    const { data: target, error } = await supabaseAdmin
      .from("users")
      .select("id, auth_user_id, role, status")
      .eq("id", userMatch[1])
      .maybeSingle();
    if (error || !target) return failure(request, 404, "User not found.");
    if (target.auth_user_id === authResult.user.id) return failure(request, 400, "You cannot deactivate your own account.");
    if (target.role === "ADMIN" && target.status === "ACTIVE") {
      const { count, error: countError } = await supabaseAdmin
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("role", "ADMIN")
        .eq("status", "ACTIVE")
        .not("auth_user_id", "is", null);
      if (countError) return failure(request, 500, "Unable to verify active administrator accounts.");
      if ((count ?? 0) <= 1) return failure(request, 400, "The final active ADMIN account cannot be deactivated.");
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
    console.error("Ledgerix Edge Function error:", error);
    return failure(request, 500, "Unexpected server error.");
  }
});
