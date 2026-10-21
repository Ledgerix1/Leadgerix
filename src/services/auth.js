import { requireSupabase } from "./supabase";
import { getCurrentUser } from "./api";
import { getLocalSession, localDatabaseEnabled, loginLocal, logoutLocal } from "./localDb";
import { authEmailForLogin } from "../../supabase/functions/_shared/tenantIdentity.js";

export async function login(loginId, password, organisationCode = "ledgerix") {
  if (localDatabaseEnabled) return loginLocal(loginId, password);
  const client = requireSupabase();
  const normalizedLoginId = loginId.trim().toLowerCase();
  const normalizedOrganisationCode = organisationCode.trim().toLowerCase();
  const ownerEmailLogin = normalizedOrganisationCode === "ledgerix"
    && /^[^\s@]+@[^\s@]+$/.test(normalizedLoginId);
  const { error } = await client.auth.signInWithPassword({
    email: ownerEmailLogin ? normalizedLoginId : authEmailForLogin(loginId, organisationCode),
    password,
  });
  if (error) throw new Error(error.message);
  return getCurrentUser();
}

export async function logout() {
  if (localDatabaseEnabled) return logoutLocal();
  const { error } = await requireSupabase().auth.signOut();
  if (error) throw new Error(error.message);
}

export async function clearExpiredSession() {
  if (localDatabaseEnabled) return logoutLocal();
  const { error } = await requireSupabase().auth.signOut({ scope: "local" });
  if (error) throw new Error(error.message);
}

export async function getCurrentSession() {
  if (localDatabaseEnabled) return getLocalSession();
  const client = requireSupabase();
  const { data, error } = await client.auth.getSession();
  if (error) {
    const sessionError = new Error(error.message);
    sessionError.status = error.status;
    sessionError.code = error.code;
    throw sessionError;
  }
  return data.session;
}

export { getCurrentUser };
