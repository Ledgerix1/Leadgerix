import { useEffect, useState } from "react";
import { getCurrentUser, login as loginRequest, logout as logoutRequest } from "../services/auth";

export default function useSession() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getCurrentUser()
      .then(setSession)
      .catch(() => setSession(null))
      .finally(() => setLoading(false));
  }, []);

  const login = async (loginId, password) => {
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

  return { session, login, logout, loading };
}
