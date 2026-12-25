import { Router } from "express";
import {
  archiveMatch,
  completeMatch,
  createMatch,
  declareInnings,
  followOnDecision,
  listMatches,
  recordToss,
  startSimulation,
  stopSimulation,
  updateMatch
} from "../controllers/adminMatchController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
import {
  validateCompleteMatch,
  validateCreateMatch,
  validateFollowOn,
  validateRecordToss,
  validateUpdateMatch
} from "../validators/adminMatchValidator.js";

const router = Router();

router.use(authMiddleware, adminMiddleware);
router.get("/matches", listMatches);
router.post("/matches", validateCreateMatch, createMatch);
router.patch("/matches/:id", validateUpdateMatch, updateMatch);
router.post("/matches/:id/simulate/start", startSimulation);
router.post("/matches/:id/simulate/stop", stopSimulation);
router.post("/matches/:id/archive", archiveMatch);
router.post("/matches/:id/toss", validateRecordToss, recordToss);
router.post("/matches/:id/declare", declareInnings);
router.post("/matches/:id/follow-on", validateFollowOn, followOnDecision);
router.post("/matches/:id/complete", validateCompleteMatch, completeMatch);

export default router;
