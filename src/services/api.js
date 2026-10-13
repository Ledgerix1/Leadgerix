import { requireSupabase } from "./supabase";
import { localDatabaseEnabled, requestLocalApi } from "./localDb";

const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ledgerix-api`;

export async function requestApi(path, { method = "GET", body } = {}) {
  if (localDatabaseEnabled) return requestLocalApi(path, { method, body });
  const client = requireSupabase();
  const { data, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw new Error(sessionError.message);
  if (!data.session) throw new Error("Your session has expired. Please sign in again.");

  const response = await fetch(`${apiUrl}${path}`, {
    method,
    headers: {
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${data.session.access_token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    throw new Error(result?.error || `Supabase API request failed (${response.status}).`);
  }
  return result;
}

export async function getCurrentUser() {
  const result = await requestApi("/me");
  return result.user;
}
