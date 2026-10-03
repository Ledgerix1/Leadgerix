import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { env } from "../config/env.js";

export const sessionCookieName = "ledgerix_session";
const signingSecret = env.authSecret || crypto.randomBytes(32).toString("hex");

export function createSessionToken(user) {
  return jwt.sign(
    { loginId: user.loginId, role: user.role, name: user.name },
    signingSecret,
    { subject: user.id, expiresIn: env.authTokenTtl },
  );
}

export function verifySessionToken(token) {
  return jwt.verify(token, signingSecret);
}
