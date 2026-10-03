import dotenv from "dotenv";

dotenv.config({ path: new URL("../../../.env", import.meta.url) });

const port = Number(process.env.PORT || 3001);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port.");
}

export const env = {
  port,
  databaseUrl: process.env.DATABASE_URL || "",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  nodeEnv: process.env.NODE_ENV || "development",
  authSecret: process.env.AUTH_SECRET || "",
  authTokenTtl: process.env.AUTH_TOKEN_TTL || "8h",
  authCookieMaxAge: Number(process.env.AUTH_COOKIE_MAX_AGE || 8 * 60 * 60 * 1000),
};

if (env.nodeEnv === "production" && !env.authSecret) {
  throw new Error("AUTH_SECRET is required in production.");
}

if (!Number.isInteger(env.authCookieMaxAge) || env.authCookieMaxAge < 1) {
  throw new Error("AUTH_COOKIE_MAX_AGE must be a positive integer.");
}
