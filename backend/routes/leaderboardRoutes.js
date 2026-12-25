import { Router } from "express";
import { getLeaderboard } from "../controllers/leaderboardController.js";

const router = Router({ mergeParams: true });

router.get("/", getLeaderboard);

export default router;