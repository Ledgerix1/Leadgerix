import { useEffect, useState } from "react";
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

  const login = async (loginId, password) => {
    setError("");
    const nextSession = await loginRequest(loginId, password);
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

  return { session, login, logout, loading, error };
}
