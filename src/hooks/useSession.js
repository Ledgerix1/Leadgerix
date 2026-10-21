import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearExpiredSession,
  getCurrentSession,
  getCurrentUser,
  login as loginRequest,
  logout as logoutRequest,
} from "../services/auth";
import { localDatabaseEnabled } from "../services/localDb";
import { subscribeToAuthState } from "../services/authState.js";
import { restoreUserSession } from "../utils/sessionRestore.js";

export default function useSession() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const restoreAttempt = useRef(0);
  const mounted = useRef(false);
  const signingOut = useRef(false);

  const retryRestore = useCallback(async () => {
    const attempt = ++restoreAttempt.current;
    setLoading(true);
    setError("");
    const result = await restoreUserSession({
      getAuthSession: getCurrentSession,
      getUser: getCurrentUser,
      clearExpiredSession,
    });
    if (mounted.current && attempt === restoreAttempt.current) {
      setSession(result.session);
      setError(result.error);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const unsubscribeAuthState = !localDatabaseEnabled
      ? subscribeToAuthState((event) => {
        if (event !== "SIGNED_OUT") return;
        restoreAttempt.current += 1;
        setSession(null);
        setLoading(false);
        setError(signingOut.current ? "" : "Your session ended. Please sign in again.");
      })
      : null;

    retryRestore();
    return () => {
      mounted.current = false;
      restoreAttempt.current += 1;
      unsubscribeAuthState?.();
    };
  }, [retryRestore]);

  const login = async (loginId, password, organisationCode) => {
    setError("");
    const nextSession = await loginRequest(loginId, password, organisationCode);
    setSession(nextSession);
    return nextSession;
  };

  const logout = async () => {
    signingOut.current = true;
    try {
      await logoutRequest();
    } finally {
      setSession(null);
      setError("");
      signingOut.current = false;
    }
  };

  const updateSession = useCallback((user) => setSession((current) => current ? { ...current, ...user } : user), []);

  return { session, login, logout, updateSession, retryRestore, loading, error };
}
