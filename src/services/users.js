const apiBaseUrl = import.meta.env.VITE_API_URL || "http://localhost:3001/api";

async function request(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "User request failed.");
  return body;
}

export async function getUsers(filters = {}) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => value && params.set(key, value));
  const result = await request(`/users?${params}`);
  return result.users;
}

export async function createUser(user) {
  const result = await request("/users", { method: "POST", body: JSON.stringify(user) });
  return result.user;
}

export async function updateUser(id, user) {
  const result = await request(`/users/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(user) });
  return result.user;
}

export async function deleteUser(id) {
  const result = await request(`/users/${encodeURIComponent(id)}`, { method: "DELETE" });
  return result.user;
}
