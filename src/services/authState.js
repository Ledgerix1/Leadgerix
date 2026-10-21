import { supabase } from "./supabase";

const listeners = new Set();
let authSubscription = null;

function ensureSubscription() {
  if (authSubscription || !supabase) return;
  authSubscription = supabase.auth.onAuthStateChange((event, session) => {
    for (const listener of listeners) listener(event, session);
  }).data.subscription;
}

export function subscribeToAuthState(listener) {
  if (!supabase) return () => {};
  listeners.add(listener);
  ensureSubscription();

  let subscribed = true;
  return () => {
    if (!subscribed) return;
    subscribed = false;
    listeners.delete(listener);
    if (listeners.size === 0 && authSubscription) {
      authSubscription.unsubscribe();
      authSubscription = null;
    }
  };
}
