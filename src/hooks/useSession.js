import { useCallback, useEffect, useState } from "react";
import {
  getCurrentSession,
  getCurrentUser,
  login as loginRequest,
  logout as logoutRequest,
} from "../services/auth";

export default function useSession() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    getCurrentSession()
      .then((authSession) => authSession ? getCurrentUser() : null)
      .then(setSession)
      .catch((loadError) => {
        setError(loadError.message);
        setSession(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (loginId, password, organisationCode) => {
    setError("");
    const nextSession = await loginRequest(loginId, password, organisationCode);
    setSession(nextSession);
    return nextSession;
  };

  const logout = async () => {
    try {
      await logoutRequest();
    } finally {
      setSession(null);
    }
  };

  const updateSession = useCallback((user) => setSession((current) => current ? { ...current, ...user } : user), []);

  return { session, login, logout, updateSession, loading, error };
}
