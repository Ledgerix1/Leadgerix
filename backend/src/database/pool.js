import pg from "pg";
import { env } from "../config/env.js";

const { Pool } = pg;

export const pool = env.databaseUrl
  ? new Pool({ connectionString: env.databaseUrl })
  : null;

export async function checkDatabase() {
  if (!pool) return { configured: false, connected: false };
  const client = await pool.connect();
  try {
    await client.query("SELECT 1");
    return { configured: true, connected: true };
  } finally {
    client.release();
  }
}
