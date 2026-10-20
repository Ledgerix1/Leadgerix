import readline from "node:readline";
import bcrypt from "bcryptjs";
import { env } from "../src/config/env.js";
import { pool } from "../src/database/pool.js";

function prompt(question, { hidden = false } = {}) {
  if (!hidden || !process.stdin.isTTY) {
    return new Promise((resolve) => {
      const input = readline.createInterface({ input: process.stdin, output: process.stdout });
      input.question(question, (answer) => { input.close(); resolve(answer.trim()); });
    });
  }

  return new Promise((resolve) => {
    process.stdout.write(question);
    let answer = "";
    const onData = (chunk) => {
      const value = chunk.toString();
      if (value === "\n" || value === "\r" || value === "\u0004") {
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdin.removeListener("data", onData);
        process.stdout.write("\n");
        resolve(answer);
        return;
      }
      if (value === "\u0003") process.exit(130);
      if (value === "\u007f") answer = answer.slice(0, -1);
      else answer += value;
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on("data", onData);
  });
}

if (!env.databaseUrl || !pool) {
  console.error("DATABASE_URL is not configured. Create the root .env file first.");
  process.exit(1);
}

const loginId = (await prompt("Organisation manager login ID: ")).toLowerCase();
const name = await prompt("Organisation manager name: ");
const password = await prompt("Organisation manager password: ", { hidden: true });

if (!/^[a-z0-9._-]{3,60}$/.test(loginId)) {
  console.error("Login ID must be 3-60 lowercase letters, numbers, dots, underscores, or hyphens.");
  process.exit(1);
}
if (name.length < 1 || name.length > 120) {
  console.error("Manager name must be between 1 and 120 characters.");
  process.exit(1);
}
if (password.length < 8) {
  console.error("Password must be at least 8 characters.");
  process.exit(1);
}

const client = await pool.connect();
try {
  await client.query("BEGIN");
  const existing = await client.query("SELECT id FROM users WHERE login_id = $1 LIMIT 1", [loginId]);
  if (existing.rowCount) {
    throw new Error("That login ID already exists.");
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await client.query(
    `INSERT INTO users (name, login_id, password_hash, role, status)
     VALUES ($1, $2, $3, 'MANAGER', 'ACTIVE')`,
    [name, loginId, passwordHash],
  );
  await client.query("COMMIT");
  console.log(`Organisation manager '${loginId}' created successfully.`);
} catch (error) {
  await client.query("ROLLBACK");
  console.error(error.message || "Unable to create organisation manager.");
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
