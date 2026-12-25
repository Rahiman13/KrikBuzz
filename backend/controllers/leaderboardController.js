import { getMatchLeaderboard } from "../services/leaderboardService.js";

export const getLeaderboard = async (req, res) => {
  const leaderboard = await getMatchLeaderboard(req.params.id);
  res.status(200).json({ leaderboard });
};