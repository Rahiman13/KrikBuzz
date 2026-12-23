import { Router } from "express";
import {
  createMatch,
  listMatches,
  startSimulation,
  stopSimulation,
  updateMatch
} from "../controllers/adminMatchController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import {
  validateCreateMatch,
  validateUpdateMatch
} from "../validators/adminMatchValidator.js";

const router = Router();

router.use(authMiddleware, adminMiddleware);
router.get("/matches", listMatches);
router.post("/matches", validateCreateMatch, createMatch);
router.patch("/matches/:id", validateUpdateMatch, updateMatch);
router.post("/matches/:id/simulate/start", startSimulation);
router.post("/matches/:id/simulate/stop", stopSimulation);

export default router;
