import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import AppError from "../utils/AppError.js";
import {
  computeInningsSummaries,
  computeMatchResult,
  getTeamsForInnings
} from "../utils/matchStats.js";

const matchProjection =
  "matchId title teamA teamB venue format metadata toss tossRequired testState status currentInnings runs wickets legalBalls lastBallSeq result createdAt updatedAt";
const ballProjection =
  "matchId seq innings over ball batsman bowler runs extras extrasType totalRuns isWicket wicketType isLegalDelivery createdAt";
const summaryBallProjection =
  "matchId innings runs extras extrasType totalRuns isWicket wicketType isLegalDelivery";

const toMatchResponse = (match, inningsSummaries = null, computedResult = null) => {
  const result = match.result || computedResult || null;
  const inningsNum = Number.isSafeInteger(match.currentInnings) && match.currentInnings >= 1
    ? match.currentInnings
    : 1;
  const { battingTeam, bowlingTeam } = getTeamsForInnings(match, inningsNum);
  const target = (() => {
    if (!Array.isArray(inningsSummaries) || inningsSummaries.length === 0) {
      return null;
    }
    if (inningsNum === 2 && match.format !== "Test") {
      const firstInnings = inningsSummaries.find((inn) => inn.innings === 1);
      return firstInnings && Number.isSafeInteger(firstInnings.runs)
        ? firstInnings.runs + 1
        : null;
    }
    if (match.format === "Test" && inningsNum === 4 && inningsSummaries.length >= 3 && battingTeam) {
      let batPrior = 0;
      let bowlTotal = 0;
      for (const inn of inningsSummaries) {
        if (inn.innings >= 4) continue;
        const { battingTeam: innBat } = getTeamsForInnings(match, inn.innings);
        if (innBat === battingTeam) batPrior += inn.runs;
        else bowlTotal += inn.runs;
      }
      const computed = bowlTotal - batPrior + 1;
      return Number.isSafeInteger(computed) && computed >= 1 ? computed : null;
    }
    return null;
  })();

  const response = {
    matchId: match.matchId,
    title: match.title,
    teamA: match.teamA,
    teamB: match.teamB,
    venue: match.venue,
    format: match.format,
    metadata: match.metadata || {},
    toss: match.toss || null,
    tossRequired: Boolean(match.tossRequired),
    testState: match.testState || null,
    status: match.status,
    currentInnings: inningsNum,
    battingTeam,
    bowlingTeam,
    runs: match.runs,
    wickets: match.wickets,
    legalBalls: match.legalBalls,
    lastBallSeq: match.lastBallSeq ?? 0,
    ...(target !== null ? { target } : {}),
    result,
    ...(inningsSummaries ? { inningsSummaries } : {}),
    createdAt: match.createdAt,
    updatedAt: match.updatedAt
  };
  return response;
};

const enrichCompletedMatches = async (matches) => {
  const needsBallsIds = matches
    .filter(
      (match) =>
        match.status === "completed" ||
        (match.format === "Test" && (match.currentInnings || 1) === 4)
    )
    .map((match) => match.matchId);

  if (needsBallsIds.length === 0) {
    return matches.map((match) => toMatchResponse(match));
  }

  let ballsByMatch = new Map();
  try {
    const query = Ball.find({ matchId: { $in: needsBallsIds } });
    const ballRows =
      query && typeof query.select === "function"
        ? await query.select(summaryBallProjection).lean()
        : [];

    for (const ball of ballRows || []) {
      const id = ball.matchId;
      if (!ballsByMatch.has(id)) {
        ballsByMatch.set(id, []);
      }
      ballsByMatch.get(id).push(ball);
    }
  } catch {
    ballsByMatch = new Map();
  }

  return matches.map((match) => {
    const matchBalls = ballsByMatch.get(match.matchId) || [];
    const summaries =
      matchBalls.length > 0 ? computeInningsSummaries(matchBalls) : null;
    if (match.status !== "completed") {
      return toMatchResponse(match, summaries, null);
    }
    const computedResult =
      !match.result && summaries
        ? computeMatchResult({ match, inningsSummaries: summaries })
        : null;
    return toMatchResponse(match, summaries, computedResult);
  });
};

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
  const matches = await Match.find({ status: { $ne: "archived" } }, matchProjection)
    .sort({ createdAt: -1 })
    .lean();

  return enrichCompletedMatches(matches);
};

export const getMatchById = async (matchId) => {
  const normalizedMatchId = normalizeMatchId(matchId);
  const match = await Match.findOne({ matchId: normalizedMatchId })
    .select(matchProjection)
    .lean();

  if (!match) {
    throw new AppError(404, "Match not found");
  }

  const [enriched] = await enrichCompletedMatches([match]);
  return enriched;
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