import Match from "../models/Match.js";
import Prediction from "../models/Prediction.js";
import User from "../models/User.js";
import AppError from "../utils/AppError.js";
import { PREDICTION_STATUS } from "../utils/constants.js";
import { publishLeaderboardEvent } from "../websocket/eventBroadcaster.js";

export const getMatchLeaderboard = async (matchId) => {
  if (typeof matchId !== "string" || !matchId.trim()) {
    throw new AppError(400, "A match ID is required");
  }
  const normalizedMatchId = matchId.trim().toLowerCase();
  const matchExists = await Match.exists({ matchId: normalizedMatchId });

  if (!matchExists) {
    throw new AppError(404, "Match not found");
  }

  const aggregates = await Prediction.aggregate([
    {
      $match: {
        matchId: normalizedMatchId,
        status: PREDICTION_STATUS.SCORED
      }
    },
    {
      $group: {
        _id: "$userId",
        totalPoints: { $sum: "$points" },
        predictionsCount: { $sum: 1 }
      }
    },
    { $sort: { totalPoints: -1, _id: 1 } },
    {
      $lookup: {
        from: User.collection.name,
        localField: "_id",
        foreignField: "_id",
        as: "user"
      }
    },
    { $unwind: "$user" },
    {
      $project: {
        _id: 0,
        name: "$user.name",
        totalPoints: 1,
        predictionsCount: 1
      }
    }
  ]);

  return aggregates.map((row, index) => ({
    rank: index + 1,
    user: { name: row.name },
    totalPoints: row.totalPoints,
    predictionsCount: row.predictionsCount
  }));
};

export const createLeaderboardBroadcaster = ({
  getLeaderboard = getMatchLeaderboard,
  publish = publishLeaderboardEvent,
  schedule = (callback) => setImmediate(callback),
  logError = (error) =>
    console.error(`Leaderboard broadcast failed (${error.name || "Error"})`)
} = {}) => (matchId) => {
  schedule(() => {
    Promise.resolve()
      .then(() => getLeaderboard(matchId))
      .then((leaderboard) => publish(matchId, leaderboard))
      .catch(logError);
  });
};

export const enqueueLeaderboardBroadcast =
  createLeaderboardBroadcaster();