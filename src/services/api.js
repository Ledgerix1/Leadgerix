import { requireSupabase } from "./supabase";
import { localDatabaseEnabled, requestLocalApi } from "./localDb";

const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ledgerix-api`;

export async function requestApi(path, { method = "GET", body, headers: extraHeaders = {} } = {}) {
  const isBinary = typeof Blob !== "undefined" && body instanceof Blob;
  if (localDatabaseEnabled) {
    if (isBinary && path === "/me/profile-picture" && method === "POST") {
      const bytes = new Uint8Array(await body.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return requestLocalApi(path, { method, body: { contentType: body.type, dataUrl: `data:${body.type};base64,${btoa(binary)}` } });
    }
    if (isBinary) throw new Error("This operation requires the connected organisation service.");
    return requestLocalApi(path, { method, body, headers: extraHeaders });
  }
  const client = requireSupabase();
  const { data, error: sessionError } = await client.auth.getSession();
  if (sessionError) {
    const error = new Error(sessionError.message);
    error.status = sessionError.status;
    error.code = sessionError.code;
    throw error;
  }
  if (!data.session) {
    const error = new Error("Your session has expired. Please sign in again.");
    error.status = 401;
    error.code = "SESSION_EXPIRED";
    throw error;
  }

  const response = await fetch(`${apiUrl}${path}`, {
    method,
    headers: {
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${data.session.access_token}`,
      ...(body === undefined ? {} : { "Content-Type": isBinary ? body.type : "application/json" }),
      ...extraHeaders,
    },
    ...(body === undefined ? {} : { body: isBinary ? body : JSON.stringify(body) }),
  });
  const result = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const error = new Error(result?.error || `Supabase API request failed (${response.status}).`);
    error.status = response.status;
    error.code = result?.code;
    error.details = result ? Object.fromEntries(Object.entries(result).filter(([key]) => key !== "error")) : {};
    throw error;
  }
  return result;
}

export async function getCurrentUser() {
  const result = await requestApi("/me");
  return result.user;
}
