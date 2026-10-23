import { pool } from "../database/pool.js";

let configuredUsers = null;

function getConfiguredUsers() {
  if (configuredUsers) return configuredUsers;
  const raw = process.env.AUTH_USERS_JSON || "[]";
  try {
    const users = JSON.parse(raw);
    if (!Array.isArray(users)) throw new Error("AUTH_USERS_JSON must be an array.");
    configuredUsers = users.map((user) => ({
      id: user.id,
      name: user.name,
      loginId: user.loginId,
      passwordHash: user.passwordHash,
      role: user.role,
      status: user.status || "ACTIVE",
      createdAt: user.createdAt || new Date().toISOString(),
      updatedAt: user.updatedAt || new Date().toISOString(),
    }));
    return configuredUsers;
  } catch {
    throw new Error("AUTH_USERS_JSON must contain valid user records.");
  }
}

export async function findUserByLoginId(loginId) {
  if (pool) {
    const result = await pool.query(
      `SELECT id, name, login_id, password_hash, role, status
       FROM users WHERE login_id = $1 LIMIT 1`,
      [loginId],
    );
    const user = result.rows[0];
    return user
      ? {
          id: user.id,
          name: user.name,
          loginId: user.login_id,
          passwordHash: user.password_hash,
          role: user.role,
          status: user.status,
          createdAt: user.created_at,
          updatedAt: user.updated_at,
        }
      : null;
  }

  return getConfiguredUsers().find((user) => user.loginId === loginId) || null;
}

export async function findUserById(id) {
  if (pool) {
    const result = await pool.query(
      `SELECT id, name, login_id, password_hash, role, status, created_at, updated_at
       FROM users WHERE id = $1 LIMIT 1`,
      [id],
    );
    const user = result.rows[0];
    return user ? {
      id: user.id,
      name: user.name,
      loginId: user.login_id,
      passwordHash: user.password_hash,
      role: user.role,
      status: user.status,
      createdAt: user.created_at,
      updatedAt: user.updated_at,
    } : null;
  }
  return getConfiguredUsers().find((user) => user.id === id) || null;
}
