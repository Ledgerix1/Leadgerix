import { requireSupabase } from "./supabase";
import { getCurrentUser } from "./api";
import { getLocalSession, localDatabaseEnabled, loginLocal, logoutLocal } from "./localDb";

const loginEmail = (loginId) => `${loginId.trim().toLowerCase()}@ledgerix.invalid`;

export async function login(loginId, password) {
  if (localDatabaseEnabled) return loginLocal(loginId, password);
  const client = requireSupabase();
  const { error } = await client.auth.signInWithPassword({
    email: loginEmail(loginId),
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

export async function getCurrentSession() {
  if (localDatabaseEnabled) return getLocalSession();
  const client = requireSupabase();
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(error.message);
  return data.session;
}

export { getCurrentUser };
