import { Router } from "express";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";
import { findUserByLoginId } from "../auth/userStore.js";
import { createSessionToken, sessionCookieName } from "../auth/tokens.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";

const router = Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts. Try again later." },
});

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: env.nodeEnv === "production",
  maxAge: env.authCookieMaxAge,
  path: "/",
};

router.post("/login", loginLimiter, async (req, res, next) => {
  try {
    const loginId = String(req.body?.loginId || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!loginId || !password) {
      return res.status(400).json({ error: "Login ID and password are required." });
    }

    const user = await findUserByLoginId(loginId);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: "Invalid login credentials." });
    }
    if (user.status !== "ACTIVE") {
      return res.status(403).json({ error: "Your account has been disabled." });
    }

    const token = createSessionToken(user);
    res.cookie(sessionCookieName, token, cookieOptions);
    return res.json({
      user: { id: user.id, name: user.name, loginId: user.loginId, role: user.role },
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/logout", (_req, res) => {
  res.clearCookie(sessionCookieName, { ...cookieOptions, maxAge: undefined });
  res.status(204).end();
});

router.get("/me", authenticate, (req, res) => {
  res.json({
    user: {
      id: req.user.sub,
      name: req.user.name,
      loginId: req.user.loginId,
      role: req.user.role,
    },
  });
});

router.get("/protected", authenticate, (req, res) => {
  res.json({ user: req.user });
});

router.get("/manager-check", authenticate, authorize("MANAGER"), (req, res) => {
  res.json({ authorized: true, role: req.user.role });
});

export default router;
