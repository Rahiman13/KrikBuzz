import mongoose from "mongoose";
import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import Prediction from "../models/Prediction.js";
import AppError from "../utils/AppError.js";
import {
  PREDICTION_BUCKETS,
  PREDICTION_STATUS
} from "../utils/constants.js";

const DEFAULT_OVERS_LIMIT = 20;
const DEFAULT_INNINGS_LIMIT = 2;
const bucketIndices = new Map(
  PREDICTION_BUCKETS.map((bucket, index) => [bucket, index])
);

const normalizeMatchId = (matchId) => {
  if (typeof matchId !== "string" || !matchId.trim()) {
    throw new AppError(400, "A match ID is required");
  }

  return matchId.trim().toLowerCase();
};

const predictionResponse = (prediction) => ({
  id: prediction.id || prediction._id.toString(),
  matchId: prediction.matchId,
  innings: prediction.innings,
  over: prediction.over,
  bucket: prediction.bucket,
  points: prediction.points,
  status: prediction.status,
  createdAt: prediction.createdAt,
  updatedAt: prediction.updatedAt
});

export const getPredictionBucket = (runs) => {
  if (!Number.isSafeInteger(runs) || runs < 0) {
    throw new RangeError("runs must be a non-negative integer");
  }
  if (runs <= 5) {
    return PREDICTION_BUCKETS[0];
  }
  if (runs <= 10) {
    return PREDICTION_BUCKETS[1];
  }
  return PREDICTION_BUCKETS[2];
};

export const scorePredictionBucket = (predictionBucket, actualBucket) => {
  if (predictionBucket === actualBucket) {
    return 10;
  }

  const predictionIndex = bucketIndices.get(predictionBucket);
  const actualIndex = bucketIndices.get(actualBucket);
  return Number.isInteger(predictionIndex) &&
    Number.isInteger(actualIndex) &&
    Math.abs(predictionIndex - actualIndex) === 1
    ? 3
    : 0;
};

const assertPredictionTarget = (match, innings, over) => {
  if (match.status !== "live") {
    throw new AppError(409, "Predictions are available only for live matches");
  }

  const currentInnings = match.currentInnings || 1;
  const simulationState = match.simulationState || {};
  const oversLimit = simulationState.oversLimit || DEFAULT_OVERS_LIMIT;
  const inningsLimit =
    simulationState.inningsLimit || DEFAULT_INNINGS_LIMIT;

  if (innings > inningsLimit) {
    throw new AppError(400, "innings exceeds the configured match limit");
  }
  if (over > oversLimit) {
    throw new AppError(400, "over exceeds the configured innings limit");
  }
  if (innings < currentInnings) {
    throw new AppError(409, "Predictions are locked for completed innings");
  }
};

export const submitPrediction = async ({
  userId,
  matchId,
  innings,
  over,
  bucket
}) => {
  const normalizedMatchId = normalizeMatchId(matchId);
  const session = await mongoose.startSession();
  let createdPrediction;

  try {
    await session.withTransaction(async () => {
      const match = await Match.findOne({ matchId: normalizedMatchId })
        .select("status currentInnings legalBalls simulationState")
        .session(session)
        .lean();

      if (!match) {
        throw new AppError(404, "Match not found");
      }
      assertPredictionTarget(match, innings, over);

      const ballOver = over - 1;
      const startBallForOver = ballOver * 6;
      const lockedMatch = await Match.findOneAndUpdate(
        {
          matchId: normalizedMatchId,
          status: "live",
          $or: [
            { currentInnings: { $lt: innings } },
            {
              currentInnings: innings,
              legalBalls: { $lte: startBallForOver }
            }
          ]
        },
        { $inc: { predictionLockVersion: 1 } },
        {
          new: true,
          runValidators: true,
          timestamps: false,
          session
        }
      )
        .select("_id")
        .lean();

      if (!lockedMatch) {
        throw new AppError(409, "Predictions are locked after the over starts");
      }

      const startedBall = await Ball.findOne({
        matchId: normalizedMatchId,
        innings,
        over: ballOver
      })
        .select("_id")
        .session(session)
        .lean();

      if (startedBall) {
        throw new AppError(409, "Predictions are locked after the over starts");
      }

      const existingPrediction = await Prediction.findOne({
        userId,
        matchId: normalizedMatchId,
        innings,
        over
      })
        .select("_id")
        .session(session)
        .lean();

      if (existingPrediction) {
        throw new AppError(409, "A prediction already exists for this over");
      }

      const [prediction] = await Prediction.create(
        [
          {
            userId,
            matchId: normalizedMatchId,
            innings,
            over,
            bucket,
            points: 0,
            status: PREDICTION_STATUS.PENDING
          }
        ],
        { session }
      );
      createdPrediction = prediction;
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new AppError(409, "A prediction already exists for this over");
    }
    throw error;
  } finally {
    await session.endSession();
  }

  return predictionResponse(createdPrediction);
};

export const getUserMatchPredictions = async ({ userId, matchId }) => {
  const normalizedMatchId = normalizeMatchId(matchId);
  const matchExists = await Match.exists({ matchId: normalizedMatchId });

  if (!matchExists) {
    throw new AppError(404, "Match not found");
  }

  const predictions = await Prediction.find({
    userId,
    matchId: normalizedMatchId
  })
    .select("_id matchId innings over bucket points status createdAt updatedAt")
    .sort({ innings: -1, over: -1, createdAt: -1 })
    .lean();

  return predictions.map(predictionResponse);
};

export const scoreCompletedOver = async ({
  matchId,
  innings,
  over,
  session,
  inningsComplete = false
}) => {
  const normalizedMatchId = normalizeMatchId(matchId);
  const ballOver = over - 1;
  const pendingPredictions = await Prediction.find({
    matchId: normalizedMatchId,
    innings,
    over,
    status: PREDICTION_STATUS.PENDING
  })
    .select("_id bucket")
    .session(session)
    .lean();

  if (pendingPredictions.length === 0) {
    return { scoredCount: 0 };
  }

  const [overTotals] = await Ball.aggregate([
    {
      $match: {
        matchId: normalizedMatchId,
        innings,
        over: ballOver
      }
    },
    {
      $group: {
        _id: null,
        totalRuns: {
          $sum: {
            $ifNull: [
              "$totalRuns",
              {
                $add: [
                  { $ifNull: ["$runs", 0] },
                  { $ifNull: ["$extras", 0] }
                ]
              }
            ]
          }
        },
        deliveryCount: { $sum: 1 },
        legalBalls: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $ne: ["$isLegalDelivery", false] },
                  {
                    $not: [
                      {
                        $in: [
                          { $ifNull: ["$extrasType", null] },
                          ["wide", "no-ball"]
                        ]
                      }
                    ]
                  }
                ]
              },
              1,
              0
            ]
          }
        }
      }
    }
  ])
    .session(session);

  if (!overTotals || overTotals.deliveryCount === 0) {
    throw new Error("Cannot score an over with no persisted deliveries");
  }

  const legalBalls = overTotals.legalBalls ?? 0;
  if (!inningsComplete && legalBalls < 6) {
    return {
      scoredCount: 0,
      skipped: "over_incomplete",
      legalBalls,
      totalRuns: overTotals.totalRuns
    };
  }

  const actualBucket = getPredictionBucket(overTotals.totalRuns);
  const updatedAt = new Date();
  const operations = pendingPredictions.map((prediction) => ({
    updateOne: {
      filter: {
        _id: prediction._id,
        status: PREDICTION_STATUS.PENDING
      },
      update: {
        $set: {
          points: scorePredictionBucket(prediction.bucket, actualBucket),
          status: PREDICTION_STATUS.SCORED,
          updatedAt
        }
      }
    }
  }));
  const result = await Prediction.bulkWrite(operations, {
    ordered: true,
    session
  });

  return {
    scoredCount: result.modifiedCount ?? result.nModified ?? 0,
    totalRuns: overTotals.totalRuns,
    legalBalls,
    actualBucket
  };
};