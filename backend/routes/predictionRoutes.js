import { Router } from "express";
import {
  listUserPredictions,
  submitPrediction
} from "../controllers/predictionController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import fanMiddleware from "../middleware/fanMiddleware.js";
import validatePrediction from "../validators/predictionValidator.js";

const router = Router({ mergeParams: true });

router.get("/", authMiddleware, listUserPredictions);

router.post(
  "/",
  authMiddleware,
  fanMiddleware,
  validatePrediction,
  submitPrediction
);

export default router;