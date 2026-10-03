const apiBaseUrl = import.meta.env.VITE_API_URL || "http://localhost:3001/api";

async function request(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "Authentication request failed.");
  }
  return response.status === 204 ? null : response.json();
}

export async function login(loginId, password) {
  const result = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ loginId, password }),
  });
  return result.user;
}

export async function logout() {
  await request("/auth/logout", { method: "POST" });
}

export async function getCurrentUser() {
  const result = await request("/auth/me");
  return result.user;
}
