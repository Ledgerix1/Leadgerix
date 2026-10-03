import { Router } from "express";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { listActivity } from "../audit/activityLog.js";

const router = Router();
router.get("/", authenticate, authorize("ADMIN", "MANAGER"), (req, res) => {
  res.json({ events: listActivity({ limit: req.query.limit }) });
});

export default router;
