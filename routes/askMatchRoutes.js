import { Router } from "express";
import askMatch from "../controllers/askMatchController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import askMatchRateLimiter from "../middleware/askMatchRateLimiter.js";
import validateAskMatch from "../validators/askMatchValidator.js";

const router = Router({ mergeParams: true });

router.post(
  "/",
  authMiddleware,
  askMatchRateLimiter,
  validateAskMatch,
  askMatch
);

export default router;
