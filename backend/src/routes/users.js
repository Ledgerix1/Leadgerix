import { Router } from "express";
import { authenticate } from "../middleware/authenticate.js";
import { authorizePermission } from "../middleware/authorizePermission.js";
import { PERMISSIONS } from "../auth/roles.js";
import { countActiveManagers, createUser, deleteUser, findUserById, listUsers, updateUser } from "../auth/userStore.js";
import { recordActivity } from "../audit/activityLog.js";

const router = Router();
router.use(authenticate, authorizePermission(PERMISSIONS.USERS_MANAGE));

function sendError(res, error) {
  const status = error.status || 500;
  return res.status(status).json({ error: status === 500 ? "Unable to process user request." : error.message });
}

router.get("/", async (req, res) => {
  try {
    const users = await listUsers({ search: req.query.search, role: req.query.role, status: req.query.status });
    return res.json({ users });
  } catch (error) { return sendError(res, error); }
});

router.post("/", async (req, res) => {
  try {
    const user = await createUser(req.body || {});
    recordActivity({ userId: req.user.sub, action: "USER_CREATED", entityType: "USER", entityId: user.id, description: `Created user ${user.loginId}.` });
    return res.status(201).json({ user });
  } catch (error) { return sendError(res, error); }
});

router.patch("/:id", async (req, res) => {
  try {
    const existing = await findUserById(req.params.id);
    if (!existing) return res.status(404).json({ error: "User not found." });
    const next = req.body || {};
    const isSelf = existing.id === req.user.sub;
    const becomesInactive = next.status === "INACTIVE";
    const losesManager = next.role !== undefined && next.role !== "MANAGER";
    if (isSelf && (becomesInactive || losesManager)) return res.status(400).json({ error: "You cannot disable or remove your own manager access." });
    if (existing.role === "MANAGER" && existing.status === "ACTIVE" && (becomesInactive || losesManager) && await countActiveManagers() <= 1) {
      return res.status(400).json({ error: "The final active organisation manager must remain active." });
    }
    const user = await updateUser(existing.id, next);
    recordActivity({ userId: req.user.sub, action: becomesInactive ? "USER_DEACTIVATED" : next.status === "ACTIVE" ? "USER_ACTIVATED" : losesManager ? "ROLE_CHANGED" : next.password ? "PASSWORD_CHANGED" : "USER_UPDATED", entityType: "USER", entityId: user.id, description: `Updated user ${user.loginId}.` });
    return res.json({ user });
  } catch (error) { return sendError(res, error); }
});

router.delete("/:id", async (req, res) => {
  try {
    const existing = await findUserById(req.params.id);
    if (!existing) return res.status(404).json({ error: "User not found." });
    if (existing.id === req.user.sub) return res.status(400).json({ error: "You cannot delete your own account." });
    if (existing.role === "MANAGER" && existing.status === "ACTIVE" && await countActiveManagers() <= 1) return res.status(400).json({ error: "The final active organisation manager cannot be deleted." });
    const user = await deleteUser(existing.id);
    recordActivity({ userId: req.user.sub, action: "USER_DEACTIVATED", entityType: "USER", entityId: user.id, description: `Deactivated user ${user.loginId}.` });
    return res.json({ user });
  } catch (error) { return sendError(res, error); }
});

export default router;
