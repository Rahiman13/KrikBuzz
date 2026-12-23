import { Router } from "express";
import {
  getMatch,
  listMatchBalls,
  listMatches
} from "../controllers/matchController.js";
import predictionRoutes from "./predictionRoutes.js";
import leaderboardRoutes from "./leaderboardRoutes.js";
import chatRoutes from "./chatRoutes.js";
import commentaryRoutes from "./commentaryRoutes.js";
import askMatchRoutes from "./askMatchRoutes.js";

const router = Router();

router.get("/", listMatches);
router.use("/:id/predictions", predictionRoutes);
router.use("/:id/leaderboard", leaderboardRoutes);
router.use("/:id/chat", chatRoutes);
router.use("/:id/commentary", commentaryRoutes);
router.use("/:id/ask", askMatchRoutes);
router.get("/:id/balls", listMatchBalls);
router.get("/:id", getMatch);

export default router;