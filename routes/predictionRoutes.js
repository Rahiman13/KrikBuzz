import { Router } from "express";
import { submitPrediction } from "../controllers/predictionController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import fanMiddleware from "../middleware/fanMiddleware.js";
import validatePrediction from "../validators/predictionValidator.js";

const router = Router({ mergeParams: true });

router.post(
  "/",
  authMiddleware,
  fanMiddleware,
  validatePrediction,
  submitPrediction
);

export default router;