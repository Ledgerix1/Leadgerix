import { Router } from "express";
import { checkDatabase } from "../database/pool.js";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    const database = await checkDatabase();
    res.json({ status: "ok", service: "ledgerix-backend", database });
  } catch {
    res.status(503).json({
      status: "degraded",
      service: "ledgerix-backend",
      database: { configured: true, connected: false },
    });
  }
});

export default router;
