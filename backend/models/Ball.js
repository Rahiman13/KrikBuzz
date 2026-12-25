import mongoose from "mongoose";
import Match from "./Match.js";

const isSafeNonNegativeInteger = (value) =>
  Number.isSafeInteger(value) && value >= 0;

const ballSchema = new mongoose.Schema({
  matchId: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    maxlength: 64,
    match: /^[a-z0-9][a-z0-9_-]*$/,
    validate: {
      validator: async (matchId) => Boolean(await Match.exists({ matchId })),
      message: "Ball must belong to an existing match"
    }
  },
  seq: {
    type: Number,
    required: true,
    min: 1,
    validate: {
      validator: Number.isSafeInteger,
      message: "seq must be a positive integer"
    }
  },
  innings: {
    type: Number,
    required: true,
    min: 1,
    validate: {
      validator: Number.isSafeInteger,
      message: "innings must be an integer"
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
      validator: Number.isSafeInteger,
      message: "ball must be a positive integer"
    }
  },
  batsman: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  bowler: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  runs: {
    type: Number,
    required: true,
    min: 0,
    default: 0,
    validate: {
      validator: isSafeNonNegativeInteger,
      message: "runs must be a non-negative integer"
    }
  },
  extras: {
    type: Number,
    min: 0,
    default: 0,
    validate: {
      validator: isSafeNonNegativeInteger,
      message: "extras must be a non-negative integer"
    }
  },
  extrasType: {
    type: String,
    enum: ["wide", "no-ball", "bye", "leg-bye", null],
    default: null
  },
  totalRuns: {
    type: Number,
    min: 0,
    default: 0,
    validate: {
      validator: isSafeNonNegativeInteger,
      message: "totalRuns must be a non-negative integer"
    }
  },
  isWicket: {
    type: Boolean,
    default: false
  },
  wicketType: {
    type: String,
    trim: true,
    maxlength: 40,
    default: null
  },
  isLegalDelivery: {
    type: Boolean,
    default: true
  },
  createdAt: {
    type: Date,
    default: Date.now,
    immutable: true
  }
});

ballSchema.index(
  { matchId: 1, seq: 1 },
  { unique: true, name: "match_sequence_unique" }
);
ballSchema.index(
  { matchId: 1, innings: 1, over: 1 },
  { name: "match_innings_over" }
);

const Ball = mongoose.model("Ball", ballSchema);

export default Ball;