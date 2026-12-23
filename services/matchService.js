import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import AppError from "../utils/AppError.js";

const matchProjection =
  "matchId title teamA teamB venue format metadata status currentInnings runs wickets legalBalls createdAt updatedAt";
const ballProjection =
  "matchId seq innings over ball batsman bowler runs extras extrasType totalRuns isWicket wicketType isLegalDelivery createdAt";

const toMatchResponse = (match) => ({
  matchId: match.matchId,
  title: match.title,
  teamA: match.teamA,
  teamB: match.teamB,
  venue: match.venue,
  format: match.format,
  metadata: match.metadata || {},
  status: match.status,
  currentInnings: match.currentInnings,
  runs: match.runs,
  wickets: match.wickets,
  legalBalls: match.legalBalls,
  createdAt: match.createdAt,
  updatedAt: match.updatedAt
});

const toBallResponse = (ball) => ({
  matchId: ball.matchId,
  seq: ball.seq,
  innings: ball.innings,
  over: ball.over,
  ball: ball.ball,
  batsman: ball.batsman,
  bowler: ball.bowler,
  runs: ball.runs,
  extras: ball.extras,
  extrasType: ball.extrasType,
  totalRuns: ball.totalRuns,
  isWicket: ball.isWicket,
  wicketType: ball.wicketType,
  isLegalDelivery: ball.isLegalDelivery,
  createdAt: ball.createdAt
});

const normalizeMatchId = (matchId) => {
  if (typeof matchId !== "string" || !matchId.trim()) {
    throw new AppError(400, "A match ID is required");
  }

  return matchId.trim().toLowerCase();
};

const parseSince = (since) => {
  if (since === undefined) {
    return 0;
  }

  if (typeof since !== "string" || !/^\d+$/.test(since)) {
    throw new AppError(400, "since must be a non-negative integer");
  }

  const sequence = Number(since);
  if (!Number.isSafeInteger(sequence)) {
    throw new AppError(400, "since must be a non-negative integer");
  }

  return sequence;
};

export const getAllMatches = async () => {
  const matches = await Match.find({}, matchProjection)
    .sort({ createdAt: -1 })
    .lean();

  return matches.map(toMatchResponse);
};

export const getMatchById = async (matchId) => {
  const normalizedMatchId = normalizeMatchId(matchId);
  const match = await Match.findOne({ matchId: normalizedMatchId })
    .select(matchProjection)
    .lean();

  if (!match) {
    throw new AppError(404, "Match not found");
  }

  return toMatchResponse(match);
};

export const getMatchBalls = async (matchId, since) => {
  const normalizedMatchId = normalizeMatchId(matchId);
  const sequence = parseSince(since);
  const matchExists = await Match.exists({ matchId: normalizedMatchId });

  if (!matchExists) {
    throw new AppError(404, "Match not found");
  }

  const balls = await Ball.find({
    matchId: normalizedMatchId,
    seq: { $gt: sequence }
  })
    .select(ballProjection)
    .sort({ seq: 1 })
    .lean();

  return balls.map(toBallResponse);
};