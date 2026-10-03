import { sessionCookieName, verifySessionToken } from "../auth/tokens.js";
import { findUserById } from "../auth/userStore.js";

function readCookie(header, name) {
  const item = header
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : null;
}

export async function authenticate(req, res, next) {
  const bearer = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7)
    : null;
  const token = bearer || readCookie(req.headers.cookie, sessionCookieName);

  if (!token) {
    return res.status(401).json({ error: "Authentication required." });
  }

  try {
    const tokenUser = verifySessionToken(token);
    const currentUser = await findUserById(tokenUser.sub);
    if (!currentUser || currentUser.status !== "ACTIVE") {
      return res.status(401).json({ error: "Invalid or expired authentication." });
    }
    req.user = {
      sub: currentUser.id,
      loginId: currentUser.loginId,
      role: currentUser.role,
      name: currentUser.name,
    };
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired authentication." });
  }
}
