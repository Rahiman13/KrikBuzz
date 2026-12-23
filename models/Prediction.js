import mongoose from "mongoose";
import { PREDICTION_BUCKETS, PREDICTION_STATUS } from "../utils/constants.js";

const isSafePositiveInteger = (value) =>
  Number.isSafeInteger(value) && value >= 1;
const isSafeNonNegativeInteger = (value) =>
  Number.isSafeInteger(value) && value >= 0;

const predictionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },
    matchId: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 64,
      match: /^[a-z0-9][a-z0-9_-]*$/
    },
    innings: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "innings must be a positive integer"
      }
    },
    over: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: isSafePositiveInteger,
        message: "over must be a positive integer"
      }
    },
    bucket: {
      type: String,
      required: true,
      enum: PREDICTION_BUCKETS
    },
    points: {
      type: Number,
      min: 0,
      default: 0,
      validate: {
        validator: isSafeNonNegativeInteger,
        message: "points must be a non-negative integer"
      }
    },
    status: {
      type: String,
      enum: Object.values(PREDICTION_STATUS),
      default: PREDICTION_STATUS.PENDING
    }
  },
  { timestamps: true }
);

predictionSchema.index(
  { userId: 1, matchId: 1, innings: 1, over: 1 },
  { unique: true, name: "one_prediction_per_user_over" }
);
predictionSchema.index(
  { matchId: 1, status: 1, userId: 1 },
  { name: "match_prediction_leaderboard" }
);

const Prediction = mongoose.model("Prediction", predictionSchema);

export default Prediction;