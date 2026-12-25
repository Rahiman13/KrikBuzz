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

const tossSchema = new mongoose.Schema(
  {
    winner: {
      type: String,
      trim: true,
      required: true,
      maxlength: 80
    },
    decision: {
      type: String,
      enum: ["bat", "bowl"],
      required: true
    },
    completedAt: {
      type: Date,
      required: true
    }
  },
  { _id: false }
);

const matchResultSchema = new mongoose.Schema(
  {
    outcome: {
      type: String,
      enum: ["win", "tie", "draw", "no_result"],
      required: true
    },
    winner: {
      type: String,
      trim: true,
      default: null
    },
    marginType: {
      type: String,
      enum: ["runs", "wickets", "innings_and_runs", null],
      default: null
    },
    marginValue: {
      type: Number,
      min: 0,
      default: 0
    },
    summary: {
      type: String,
      trim: true,
      required: true
    }
  },
  { _id: false }
);

const inningsDeclarationSchema = new mongoose.Schema(
  {
    innings: {
      type: Number,
      min: 1,
      max: 4,
      required: true,
      validate: {
        validator: Number.isSafeInteger,
        message: "innings must be an integer between 1 and 4"
      }
    },
    team: {
      type: String,
      trim: true,
      required: true,
      maxlength: 80
    },
    runs: {
      type: Number,
      min: 0,
      required: true,
      validate: {
        validator: isSafeNonNegativeInteger,
        message: "runs must be a non-negative integer"
      }
    },
    wickets: {
      type: Number,
      min: 0,
      max: 10,
      required: true,
      validate: {
        validator: Number.isSafeInteger,
        message: "wickets must be an integer"
      }
    },
    legalBalls: {
      type: Number,
      min: 0,
      required: true,
      validate: {
        validator: isSafeNonNegativeInteger,
        message: "legalBalls must be a non-negative integer"
      }
    },
    declaredAt: {
      type: Date,
      required: true
    },
    declaredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    }
  },
  { _id: false }
);

const followOnStateSchema = new mongoose.Schema(
  {
    eligible: {
      type: Boolean,
      default: false
    },
    lead: {
      type: Number,
      default: 0
    },
    threshold: {
      type: Number,
      min: 1,
      default: 200
    },
    offeredTo: {
      type: String,
      trim: true,
      default: null
    },
    battingSecondTeam: {
      type: String,
      trim: true,
      default: null
    },
    enforced: {
      type: Boolean,
      default: null
    },
    decision: {
      type: String,
      enum: ["enforce", "decline", null],
      default: null
    },
    decidedAt: {
      type: Date,
      default: null
    },
    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    }
  },
  { _id: false }
);

const testStateSchema = new mongoose.Schema(
  {
    declarations: {
      type: [inningsDeclarationSchema],
      default: []
    },
    followOn: {
      type: followOnStateSchema,
      default: undefined
    },
    maxDurationOvers: {
      type: Number,
      min: 1,
      default: undefined
    },
    followOnThreshold: {
      type: Number,
      min: 1,
      default: undefined
    },
    completionReason: {
      type: String,
      enum: ["result", "duration_expired", "abandoned", null],
      default: null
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
      enum: ["scheduled", "live", "completed", "paused", "archived"],
      default: "scheduled",
      index: true
    },
    archivedAt: {
      type: Date,
      default: null
    },
    archivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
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
    toss: {
      type: tossSchema,
      default: undefined
    },
    tossRequired: {
      type: Boolean,
      default: false
    },
    testState: {
      type: testStateSchema,
      default: undefined
    },
    result: {
      type: matchResultSchema,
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