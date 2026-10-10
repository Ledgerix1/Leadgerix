import { requireSupabase } from "./supabase";
import { getCurrentUser } from "./api";

const loginEmail = (loginId) => `${loginId.trim().toLowerCase()}@ledgerix.invalid`;

export async function login(loginId, password) {
  const client = requireSupabase();
  const { error } = await client.auth.signInWithPassword({
    email: loginEmail(loginId),
    password,
  });
  if (error) throw new Error(error.message);
  return getCurrentUser();
}

export async function logout() {
  const { error } = await requireSupabase().auth.signOut();
  if (error) throw new Error(error.message);
}

export async function getCurrentSession() {
  const client = requireSupabase();
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(error.message);
  return data.session;
}

export { getCurrentUser };
