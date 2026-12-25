import mongoose from "mongoose";

const isSafePositiveInteger = (value) =>
  Number.isSafeInteger(value) && value >= 1;
const isSafeNonNegativeInteger = (value) =>
  Number.isSafeInteger(value) && value >= 0;

const commentarySchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 64,
      match: /^[a-z0-9][a-z0-9_-]*$/
    },
    ballSeq: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: isSafePositiveInteger,
        message: "ballSeq must be a positive integer"
      }
    },
    innings: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: isSafePositiveInteger,
        message: "innings must be a positive integer"
      }
    },
    over: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: isSafeNonNegativeInteger,
        message: "over must be a non-negative integer"
      }
    },
    ball: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: isSafePositiveInteger,
        message: "ball must be a positive integer"
      }
    },
    text: {
      type: String,
      trim: true,
      maxlength: 280,
      default: ""
    },
    provider: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "configured-ai"
    },
    generationStatus: {
      type: String,
      enum: ["pending", "processing", "completed", "failed"],
      required: true,
      default: "pending"
    },
    attemptCount: {
      type: Number,
      min: 0,
      default: 0,
      validate: {
        validator: isSafeNonNegativeInteger,
        message: "attemptCount must be a non-negative integer"
      }
    },
    nextAttemptAt: {
      type: Date,
      default: Date.now
    },
    leaseOwner: {
      type: String,
      trim: true,
      maxlength: 128,
      default: undefined
    },
    leaseToken: {
      type: String,
      trim: true,
      maxlength: 128,
      default: undefined
    },
    leaseExpiresAt: {
      type: Date,
      default: undefined
    },
    lastError: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ""
    }
  },
  { timestamps: true }
);

commentarySchema.index(
  { matchId: 1, ballSeq: 1 },
  { unique: true, name: "one_commentary_per_ball" }
);
commentarySchema.index(
  { matchId: 1, generationStatus: 1, ballSeq: -1 },
  { name: "match_commentary_history" }
);
commentarySchema.index(
  {
    generationStatus: 1,
    nextAttemptAt: 1,
    leaseExpiresAt: 1,
    createdAt: 1
  },
  { name: "commentary_job_claims" }
);

const Commentary = mongoose.model("Commentary", commentarySchema);

export default Commentary;
