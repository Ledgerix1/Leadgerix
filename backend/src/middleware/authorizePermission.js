import { hasPermission } from "../auth/roles.js";

export function authorizePermission(permission) {
  return (req, res, next) => {
    if (!req.user || !hasPermission(req.user.role, permission)) {
      return res.status(403).json({ error: "You are not authorized for this action." });
    }
    return next();
  };
}
