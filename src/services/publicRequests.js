import { supabase } from "./supabase.js";
import { localDatabaseEnabled } from "./localDb.js";
import { requestApi } from "./api.js";
import { PUBLIC_INFO } from "../config/publicInfo.js";

const endpoint = import.meta.env.VITE_SUPABASE_URL
  ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ledgerix-api/public-requests`
  : "";

export async function submitPublicRequest(payload) {
  if (localDatabaseEnabled) {
    throw new Error(`Public submissions are disabled in local demo mode. Please email ${PUBLIC_INFO.email} instead.`);
  }
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!endpoint || !publishableKey) {
    throw new Error(`Public request submission is not configured yet. Please email ${PUBLIC_INFO.email} instead.`);
  }
  let token;
  if (supabase) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error("Unable to verify your Leadgerix session. Please retry.");
    token = data.session?.access_token;
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      apikey: publishableKey,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "We couldn’t submit your request. Please retry or email Leadgerix.");
  if (!result.referenceCode) throw new Error("Leadgerix did not confirm a reference number. Please retry or email Leadgerix.");
  return result;
}

export async function listMyPublicRequests(group, { offset = 0, limit = 10 } = {}) {
  const params = new URLSearchParams({ group, offset: String(offset), limit: String(limit) });
  return requestApi(`/my-public-requests?${params.toString()}`);
}

export async function getMyPublicRequest(id) {
  const result = await requestApi(`/my-public-requests/${encodeURIComponent(id)}`);
  return result.request;
}

export async function listPublicRequests(group) {
  const result = await requestApi(`/public-requests?group=${encodeURIComponent(group)}`);
  return result.requests;
}

export async function getPublicRequest(id) {
  const result = await requestApi(`/public-requests/${encodeURIComponent(id)}`);
  return result.request;
}

export async function updatePublicRequestStatus(id, status) {
  const result = await requestApi(`/public-requests/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: { status },
  });
  return result.request;
}
