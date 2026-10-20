import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

export const localEnvPath = fileURLToPath(new URL("../../database/local/.env.local", import.meta.url));

export function loadLocalDbEnvironment() {
  dotenv.config({ path: localEnvPath });
}

export function localPort() {
  const port = Number(process.env.LEDGERIX_LOCAL_POSTGRES_PORT || 5436);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("LEDGERIX_LOCAL_POSTGRES_PORT must be a valid TCP port.");
  }
  return port;
}

export function validateLocalDatabaseUrl(connectionString, expectedDatabase, expectedUser = "ledgerix_local_owner") {
  if (!connectionString) throw new Error("Local database URL is missing from database/local/.env.local.");

  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("Local database URL is invalid; use a PostgreSQL URL from database/local/.env.example.");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!new Set(["localhost", "127.0.0.1", "::1"]).has(hostname)) {
    throw new Error("Refusing a non-loopback database host. Local setup accepts localhost, 127.0.0.1, or ::1 only.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("Local database URL must use the PostgreSQL protocol.");
  }
  if (Number(url.port || 5432) !== localPort()) {
    throw new Error("Local database URL port must match LEDGERIX_LOCAL_POSTGRES_PORT.");
  }
  if (decodeURIComponent(url.username) !== expectedUser) {
    throw new Error(`Local database URL must use the ${expectedUser} role.`);
  }
  if (!url.password) throw new Error("Local database URL must contain the generated local password.");
  if (decodeURIComponent(url.pathname.slice(1)) !== expectedDatabase) {
    throw new Error(`Local database URL must select the isolated ${expectedDatabase} database.`);
  }
  if (url.hostname.toLowerCase().includes("supabase") || url.hostname.toLowerCase().includes("pooler")) {
    throw new Error("Refusing a production-looking database URL for local operations.");
  }
  return url;
}

export function localDatabaseUrlFor(target) {
  if (target === "dev") return process.env.LEDGERIX_LOCAL_DATABASE_URL;
  if (target === "test") return process.env.LEDGERIX_TEST_DATABASE_URL;
  throw new Error("Choose the local database target 'dev' or 'test'.");
}
