import { pool } from "../database/pool.js";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { ROLES } from "./roles.js";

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

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    loginId: user.loginId,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function validationError(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function validateUserInput(input, { partial = false } = {}) {
  if (!partial || input.name !== undefined) {
    const name = String(input.name || "").trim();
    if (!name || name.length > 120) throw validationError("Name must be between 1 and 120 characters.");
  }
  if (!partial || input.loginId !== undefined) {
    if (!/^[a-z0-9._-]{3,60}$/i.test(String(input.loginId || "").trim())) {
      throw validationError("Login ID must be 3-60 letters, numbers, dots, underscores, or hyphens.");
    }
  }
  if (input.role !== undefined && !ROLES.includes(input.role)) throw validationError("Invalid role.");
  if (input.status !== undefined && !["ACTIVE", "INACTIVE"].includes(input.status)) throw validationError("Invalid status.");
  if (!partial && !ROLES.includes(input.role)) throw validationError("A valid role is required.");
  if (!partial && input.status !== undefined && !["ACTIVE", "INACTIVE"].includes(input.status)) throw validationError("Invalid status.");
}

function duplicateError() {
  return Object.assign(new Error("Login ID already exists."), { status: 409 });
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

export async function listUsers({ search = "", role, status } = {}) {
  if (pool) {
    const values = [];
    const conditions = [];
    if (search) { values.push(`%${search}%`); conditions.push(`(name ILIKE $${values.length} OR login_id ILIKE $${values.length})`); }
    if (role) { values.push(role); conditions.push(`role = $${values.length}`); }
    if (status) { values.push(status); conditions.push(`status = $${values.length}`); }
    const result = await pool.query(`SELECT id, name, login_id, role, status, created_at, updated_at FROM users ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""} ORDER BY name`, values);
    return result.rows.map((user) => ({ id: user.id, name: user.name, loginId: user.login_id, role: user.role, status: user.status, createdAt: user.created_at, updatedAt: user.updated_at }));
  }
  const query = search.toLowerCase();
  return getConfiguredUsers()
    .filter((user) => (!query || user.name.toLowerCase().includes(query) || user.loginId.toLowerCase().includes(query)) && (!role || user.role === role) && (!status || user.status === status))
    .map(publicUser);
}

export async function countActiveManagers() {
  if (pool) {
    const result = await pool.query("SELECT COUNT(*)::int AS count FROM users WHERE role = 'MANAGER' AND status = 'ACTIVE'");
    return result.rows[0].count;
  }
  return getConfiguredUsers().filter((user) => user.role === "MANAGER" && user.status === "ACTIVE").length;
}

export async function createUser(input) {
  validateUserInput(input);
  if (!input.password || input.password.length < 8) throw validationError("Password must be at least 8 characters.");
  const loginId = input.loginId.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(input.password, 12);
  if (pool) {
    try {
      const result = await pool.query(`INSERT INTO users (name, login_id, password_hash, role, status) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, login_id, role, status, created_at, updated_at`, [input.name.trim(), loginId, passwordHash, input.role, input.status || "ACTIVE"]);
      const user = result.rows[0];
      return { id: user.id, name: user.name, loginId: user.login_id, role: user.role, status: user.status, createdAt: user.created_at, updatedAt: user.updated_at };
    } catch (error) { if (error.code === "23505") throw duplicateError(); throw error; }
  }
  if (getConfiguredUsers().some((user) => user.loginId === loginId)) throw duplicateError();
  const now = new Date().toISOString();
  const user = { id: crypto.randomUUID(), name: input.name.trim(), loginId, passwordHash, role: input.role, status: input.status || "ACTIVE", createdAt: now, updatedAt: now };
  getConfiguredUsers().push(user);
  return publicUser(user);
}

export async function updateUser(id, input) {
  validateUserInput(input, { partial: true });
  const current = await findUserById(id);
  if (!current) throw Object.assign(new Error("User not found."), { status: 404 });
  const loginId = input.loginId?.trim().toLowerCase();
  if (pool) {
    const values = [];
    const updates = [];
    for (const [column, value] of [["name", input.name?.trim()], ["login_id", loginId], ["role", input.role], ["status", input.status]]) {
      if (value !== undefined) { values.push(value); updates.push(`${column} = $${values.length}`); }
    }
    if (input.password !== undefined) { if (input.password.length < 8) throw validationError("Password must be at least 8 characters."); values.push(await bcrypt.hash(input.password, 12)); updates.push(`password_hash = $${values.length}`); }
    if (!updates.length) return publicUser(current);
    values.push(id);
    try {
      const result = await pool.query(`UPDATE users SET ${updates.join(", ")} WHERE id = $${values.length} RETURNING id, name, login_id, role, status, created_at, updated_at`, values);
      const user = result.rows[0];
      return { id: user.id, name: user.name, loginId: user.login_id, role: user.role, status: user.status, createdAt: user.created_at, updatedAt: user.updated_at };
    } catch (error) { if (error.code === "23505") throw duplicateError(); throw error; }
  }
  const users = getConfiguredUsers();
  if (loginId && users.some((user) => user.id !== id && user.loginId === loginId)) throw duplicateError();
  if (input.name !== undefined) current.name = input.name.trim();
  if (loginId) current.loginId = loginId;
  if (input.role !== undefined) current.role = input.role;
  if (input.status !== undefined) current.status = input.status;
  if (input.password) current.passwordHash = await bcrypt.hash(input.password, 12);
  current.updatedAt = new Date().toISOString();
  return publicUser(current);
}

export async function deleteUser(id) {
  const current = await findUserById(id);
  if (!current) throw Object.assign(new Error("User not found."), { status: 404 });
  if (pool) {
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
    return publicUser(current);
  }
  const users = getConfiguredUsers();
  const index = users.findIndex((user) => user.id === id);
  users.splice(index, 1);
  return publicUser(current);
}

export { publicUser };
