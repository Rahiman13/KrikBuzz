import mongoose from "mongoose";
import { MATCH_FORMATS } from "../utils/constants.js";

const isSafeNonNegativeInteger = (value) =>
  Number.isSafeInteger(value) && value >= 0;

const simulationStateSchema = new mongoose.Schema(
  {
    striker: {
      type: String,
      default: "Demo Batter 1"
    },
    nonStriker: {
      type: String,
      default: "Demo Batter 2"
    },
    nextBatterIndex: {
      type: Number,
      min: 2,
      default: 2,
      validate: {
        validator: Number.isSafeInteger,
        message: "nextBatterIndex must be an integer"
      }
    },
    currentBowler: {
      type: String,
      default: "Demo Bowler"
    },
    oversLimit: {
      type: Number,
      min: 1,
      default: 20,
      validate: {
        validator: Number.isSafeInteger,
        message: "oversLimit must be a positive integer"
      }
    },
    inningsLimit: {
      type: Number,
      min: 1,
      default: 2,
      validate: {
        validator: Number.isSafeInteger,
        message: "inningsLimit must be a positive integer"
      }
    },
    inningsStatus: {
      type: String,
      enum: ["not_started", "in_progress", "completed"],
      default: "not_started"
    }
  },
  { _id: false }
);

const simulatorLeaseSchema = new mongoose.Schema(
  {
    ownerId: {
      type: String,
      trim: true
    },
    expiresAt: {
      type: Date
    },
    fencingToken: {
      type: Number,
      min: 0,
      default: 0,
      validate: {
        validator: isSafeNonNegativeInteger,
        message: "fencingToken must be a non-negative integer"
      }
    }
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 64,
      match: /^[a-z0-9][a-z0-9_-]*$/
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    teamA: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },
    teamB: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },
    venue: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160
    },
    format: {
      type: String,
      required: true,
      enum: MATCH_FORMATS
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
      validate: {
        validator: (value) =>
          value !== null &&
          typeof value === "object" &&
          !Array.isArray(value) &&
          Buffer.byteLength(JSON.stringify(value), "utf8") <= 4096,
        message: "metadata must be an object no larger than 4096 bytes"
      }
    },
    status: {
      type: String,
      enum: ["scheduled", "live", "completed", "paused"],
      default: "scheduled",
      index: true
    },
    simulationPaused: {
      type: Boolean,
      default: false
    },
    currentInnings: {
      type: Number,
      min: 1,
      default: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "currentInnings must be an integer"
      }
    },
    runs: {
      type: Number,
      min: 0,
      default: 0,
      validate: {
        validator: isSafeNonNegativeInteger,
        message: "runs must be a non-negative integer"
      }
    },
    wickets: {
      type: Number,
      min: 0,
      max: 10,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "wickets must be an integer"
      }
    },
    legalBalls: {
      type: Number,
      min: 0,
      default: 0,
      validate: {
        validator: isSafeNonNegativeInteger,
        message: "legalBalls must be a non-negative integer"
      }
    },
    lastBallSeq: {
      type: Number,
      min: 0,
      default: 0,
      validate: {
        validator: isSafeNonNegativeInteger,
        message: "lastBallSeq must be a non-negative integer"
      }
    },
    predictionLockVersion: {
      type: Number,
      min: 0,
      default: 0,
      validate: {
        validator: isSafeNonNegativeInteger,
        message: "predictionLockVersion must be a non-negative integer"
      }
    },
    simulationState: {
      type: simulationStateSchema,
      default: undefined
    },
    simulatorLease: {
      type: simulatorLeaseSchema,
      default: undefined
    }
  },
  { timestamps: true }
);

matchSchema.index({ createdAt: -1 });

const Match = mongoose.model("Match", matchSchema);

export default Match;