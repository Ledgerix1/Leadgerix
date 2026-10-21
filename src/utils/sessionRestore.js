const expiredAuthCodes = new Set([
  "refresh_token_not_found",
  "refresh_token_already_used",
  "session_expired",
  "session_not_found",
]);

export function isExpiredAuthError(error) {
  return error?.status === 401 || expiredAuthCodes.has(error?.code);
}

export async function restoreUserSession({ getAuthSession, getUser, clearExpiredSession }) {
  try {
    const authSession = await getAuthSession();
    if (!authSession) return { session: null, error: "" };
    return { session: await getUser(), error: "" };
  } catch (restoreError) {
    if (isExpiredAuthError(restoreError)) {
      try {
        await clearExpiredSession();
      } catch {
        // Sign-in remains available if the provider cannot clear a stale local session.
      }
      return { session: null, error: "Your session expired. Please sign in again." };
    }

    console.warn("Could not restore the Leadgerix account session.", {
      status: restoreError?.status,
      code: restoreError?.code,
    });
    return { session: null, error: "We couldn't restore your account. Check your connection and retry." };
  }
}
