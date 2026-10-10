import { requestApi } from "./api";

export async function getUsers(filters = {}) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => value && params.set(key, value));
  const result = await requestApi(`/users?${params}`);
  return result.users;
}

export async function createUser(user) {
  const result = await requestApi("/users", { method: "POST", body: user });
  return result.user;
}

export async function updateUser(id, user) {
  const result = await requestApi(`/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: user,
  });
  return result.user;
}

export async function deleteUser(id) {
  const result = await requestApi(`/users/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  return result.user;
}
