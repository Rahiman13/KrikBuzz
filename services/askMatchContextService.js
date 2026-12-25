import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import { InningsManager } from "../simulator/inningsManager.js";
import { formatOvers } from "../simulator/scoreCalculator.js";
import AppError from "../utils/AppError.js";
import {
  computeBattingFiguresByInnings,
  computeBowlingFiguresByInnings,
  computeExtrasByInnings,
  computeInningsSummaries,
  computeMatchResult,
  computeOverBreakdownByInnings,
  computePartnershipsByInnings,
  computePhaseStatsByInnings,
  getTeamsForInnings
} from "../utils/matchStats.js";
import { resolveOversLimit } from "../utils/cricketForecast.js";

const matchProjection =
  "matchId title teamA teamB format metadata toss status currentInnings runs wickets legalBalls result simulationState";
const deliveryProjection =
  "seq innings over ball batsman bowler runs extras extrasType totalRuns isWicket wicketType isLegalDelivery";
const nonTeamWicketTypes = [
  "retired hurt",
  "retired ill",
  "absent hurt",
  "absent ill"
];
const totalRunsExpression = {
  $ifNull: [
    "$totalRuns",
    {
      $add: [
        { $ifNull: ["$runs", 0] },
        { $ifNull: ["$extras", 0] }
      ]
    }
  ]
};
const teamWicketExpression = {
  $and: [
    { $eq: ["$isWicket", true] },
    {
      $not: [
        {
          $in: [
            {
              $toLower: {
                $ifNull: ["$wicketType", ""]
              }
            },
            nonTeamWicketTypes
          ]
        }
      ]
    }
  ]
};
const legalDeliveryExpression = {
  $and: [
    { $ne: [{ $ifNull: ["$isLegalDelivery", true] }, false] },
    {
      $not: [
        {
          $in: [
            { $ifNull: ["$extrasType", ""] },
            ["wide", "no-ball"]
          ]
        }
      ]
    }
  ]
};

const normalizeMatchId = (matchId) => {
  if (
    typeof matchId !== "string" ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(matchId.trim())
  ) {
    throw new AppError(400, "A valid match ID is required");
  }
  return matchId.trim().toLowerCase();
};

const safeName = (value) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const toDelivery = (ball) => ({
  seq: ball.seq,
  over: ball.over,
  ball: ball.ball,
  batsman: safeName(ball.batsman),
  bowler: safeName(ball.bowler),
  runs: Number.isSafeInteger(ball.runs) ? ball.runs : 0,
  extras: Number.isSafeInteger(ball.extras) ? ball.extras : 0,
  extrasType: ball.extrasType || null,
  totalRuns: Number.isSafeInteger(ball.totalRuns)
    ? ball.totalRuns
    : (ball.runs || 0) + (ball.extras || 0),
  isWicket: ball.isWicket === true,
  wicketType: ball.wicketType || null,
  isLegalDelivery: ball.isLegalDelivery !== false
});

export const createAskMatchContextService = ({
  MatchModel = Match,
  BallModel = Ball
} = {}) => ({
  async getMatchContext(matchId) {
    const normalizedMatchId = normalizeMatchId(matchId);
    const match = await MatchModel.findOne({
      matchId: normalizedMatchId
    })
      .select(matchProjection)
      .lean();

    if (!match) {
      throw new AppError(404, "Match not found");
    }

    const inningsAvailable =
      Number.isSafeInteger(match.currentInnings) && match.currentInnings >= 1;
    const runsAvailable =
      Number.isSafeInteger(match.runs) && match.runs >= 0;
    const wicketsAvailable =
      Number.isSafeInteger(match.wickets) && match.wickets >= 0;
    const legalBallsAvailable =
      Number.isSafeInteger(match.legalBalls) && match.legalBalls >= 0;
    const innings = inningsAvailable ? match.currentInnings : 1;
    const runs = runsAvailable ? match.runs : 0;
    const wickets = wicketsAvailable ? match.wickets : 0;
    const legalBalls = legalBallsAvailable ? match.legalBalls : 0;
    const state = match.simulationState || {};
    const scoreState = new InningsManager({
      innings,
      runs,
      wickets,
      legalBalls,
      striker: state.striker,
      nonStriker: state.nonStriker,
      bowler: state.currentBowler
    }).getState();

    const [aggregated = {}] = await BallModel.aggregate([
      { $match: { matchId: normalizedMatchId, innings } },
      {
        $facet: {
          recentDeliveries: [
            { $sort: { seq: -1 } },
            { $limit: 12 },
            {
              $project: {
                _id: 0,
                ...Object.fromEntries(
                  deliveryProjection
                    .split(" ")
                    .map((field) => [field, 1])
                ),
                totalRuns: totalRunsExpression
              }
            }
          ],
          playerScores: [
            { $match: { batsman: { $type: "string", $ne: "" } } },
            {
              $group: {
                _id: "$batsman",
                runs: { $sum: { $ifNull: ["$runs", 0] } }
              }
            },
            { $sort: { runs: -1, _id: 1 } },
            { $limit: 11 }
          ],
          previousCompletedOver: [
            {
              $group: {
                _id: "$over",
                runs: { $sum: totalRunsExpression },
                wickets: {
                  $sum: {
                    $cond: [teamWicketExpression, 1, 0]
                  }
                },
                legalBalls: {
                  $sum: { $cond: [legalDeliveryExpression, 1, 0] }
                }
              }
            },
            { $match: { legalBalls: 6 } },
            { $sort: { _id: -1 } },
            { $limit: 1 }
          ]
        }
      }
    ]);

    const recentDeliveries = (aggregated.recentDeliveries || [])
      .slice()
      .reverse()
      .map(toDelivery);
    const playerScores = (aggregated.playerScores || [])
      .filter(
        (player) =>
          safeName(player._id) &&
          Number.isSafeInteger(player.runs) &&
          player.runs >= 0
      )
      .map((player) => ({ name: player._id.trim(), runs: player.runs }));
    const completedOver = aggregated.previousCompletedOver?.[0];
    let previousOver = null;

    if (completedOver && Number.isSafeInteger(completedOver._id)) {
      const balls = await BallModel.find({
        matchId: normalizedMatchId,
        innings,
        over: completedOver._id
      })
        .select(deliveryProjection)
        .sort({ seq: 1 })
        .lean();
      previousOver = {
        over: completedOver._id + 1,
        runs: completedOver.runs,
        wickets: completedOver.wickets,
        deliveries: balls.map(toDelivery)
      };
    }

    const oversLimit =
      legalBallsAvailable &&
      Number.isSafeInteger(state.oversLimit) &&
      state.oversLimit > 0
        ? state.oversLimit
        : null;
    const remainingLegalBalls =
      oversLimit === null
        ? null
        : Math.max(0, oversLimit * 6 - legalBalls);
    const currentBatters = {
      striker: safeName(state.striker),
      nonStriker: safeName(state.nonStriker)
    };
    // Fetch full match deliveries safely for multi-innings summaries, result & bowling figures
    let allBalls = [];
    try {
      const allBallsQuery = BallModel.find({ matchId: normalizedMatchId });
      if (allBallsQuery && typeof allBallsQuery.select === "function") {
        const fetched = await allBallsQuery
          .select(deliveryProjection)
          .sort({ seq: 1 })
          .lean();
        if (Array.isArray(fetched)) {
          // Only treat as full-match balls if they are not filtered mock rows lacking innings
          allBalls = fetched.filter(
            (b) => Number.isSafeInteger(b?.innings) && b.innings >= 1
          );
        }
      }
    } catch {
      allBalls = [];
    }

    const format = safeName(match.format) || "T20";
    const inningsSummaries =
      allBalls.length > 0 ? computeInningsSummaries(allBalls) : [];
    const playerScoresByInnings =
      allBalls.length > 0 ? computeBattingFiguresByInnings(allBalls) : {};
    const bowlingByInnings =
      allBalls.length > 0 ? computeBowlingFiguresByInnings(allBalls) : {};
    const overBreakdownByInnings =
      allBalls.length > 0 ? computeOverBreakdownByInnings(allBalls) : {};
    const phaseStatsByInnings =
      allBalls.length > 0 ? computePhaseStatsByInnings(allBalls, format) : {};
    const extrasByInnings =
      allBalls.length > 0 ? computeExtrasByInnings(allBalls) : {};
    const partnershipsByInnings =
      allBalls.length > 0
        ? computePartnershipsByInnings(allBalls, state, innings)
        : {};
    const battingOrderByInnings = {};
    for (const [innKey, batters] of Object.entries(playerScoresByInnings)) {
      battingOrderByInnings[innKey] = [...batters].sort(
        (a, b) => (a.order || 99) - (b.order || 99)
      );
    }
    const currentOvers = overBreakdownByInnings[innings] || [];
    const recentOvers = currentOvers.slice(-5);
    const currentPartnership = partnershipsByInnings[innings]?.current || null;
    const { oversLimit: forecastOversLimit, isDefaulted: forecastOversLimitDefaulted } =
      resolveOversLimit({
        configuredOversLimit:
          Number.isSafeInteger(state.oversLimit) && state.oversLimit > 0
            ? state.oversLimit
            : null,
        format
      });
    const currentBowlingFigures = bowlingByInnings[innings] || [];
    const leadingWicketTaker =
      currentBowlingFigures.length > 0
        ? [...currentBowlingFigures].sort(
            (a, b) =>
              b.wickets - a.wickets ||
              a.runs - b.runs ||
              a.name.localeCompare(b.name)
          )[0]
        : null;
    const matchResult =
      match.result ||
      computeMatchResult({ match, inningsSummaries });
    const { battingTeam, bowlingTeam } = getTeamsForInnings(match, innings);
    const firstInningsSummary = inningsSummaries.find((s) => s.innings === 1) || null;
    const target =
      innings === 2 && firstInningsSummary
        ? firstInningsSummary.runs + 1
        : null;
    const runsToWin =
      target !== null && runsAvailable
        ? Math.max(0, target - runs)
        : null;
    const wicketsRemaining = wicketsAvailable
      ? Math.max(0, 10 - wickets)
      : null;
    const effectiveRemainingBalls =
      remainingLegalBalls !== null
        ? remainingLegalBalls
        : legalBallsAvailable
        ? Math.max(0, forecastOversLimit * 6 - legalBalls)
        : null;
    const requiredRunRate =
      runsToWin !== null && effectiveRemainingBalls !== null && effectiveRemainingBalls > 0
        ? Number((runsToWin / (effectiveRemainingBalls / 6)).toFixed(2))
        : null;

    const unavailable = [];

    if (!runsAvailable || !wicketsAvailable || !legalBallsAvailable) {
      unavailable.push("currentScore");
    }
    if (!runsAvailable || !legalBallsAvailable) {
      unavailable.push("runRate");
    }
    if (!wicketsAvailable) {
      unavailable.push("wickets");
    }
    if (!currentBatters.striker && !currentBatters.nonStriker) {
      unavailable.push("currentBatters");
    }
    if (!safeName(state.currentBowler)) {
      unavailable.push("currentBowler");
    }
    if (!previousOver) {
      unavailable.push("previousOver");
    }
    if (playerScores.length === 0) {
      unavailable.push("playerScores");
    }
    if (currentBowlingFigures.length === 0) {
      unavailable.push("bowlingFigures");
    }
    if (remainingLegalBalls === null) {
      unavailable.push("oversRemaining");
    }
    if (target === null) {
      unavailable.push("target");
    }
    if (!battingTeam) {
      unavailable.push("battingTeam");
    }
    if (!bowlingTeam) {
      unavailable.push("bowlingTeam");
    }
    if (!matchResult) {
      unavailable.push("result");
    }

    return {
      match: {
        matchId: normalizedMatchId,
        title: safeName(match.title),
        teamA: safeName(match.teamA),
        teamB: safeName(match.teamB),
        format: safeName(match.format),
        status: safeName(match.status)
      },
      score: {
        innings,
        runs: runsAvailable ? runs : null,
        wickets: wicketsAvailable ? wickets : null,
        legalBalls: legalBallsAvailable ? legalBalls : null,
        overs: legalBallsAvailable ? scoreState.overs : null,
        runRate:
          runsAvailable && legalBallsAvailable ? scoreState.runRate : null,
        currentOver: legalBallsAvailable
          ? Math.floor(legalBalls / 6) + 1
          : null,
        legalBallsInCurrentOver: legalBallsAvailable
          ? legalBalls % 6
          : null
      },
      scoreAvailable:
        runsAvailable && wicketsAvailable && legalBallsAvailable,
      runRateAvailable: runsAvailable && legalBallsAvailable,
      wicketsAvailable,
      currentBatters:
        currentBatters.striker || currentBatters.nonStriker
          ? currentBatters
          : null,
      currentBowler: safeName(state.currentBowler),
      recentDeliveries,
      previousOver,
      playerScores,
      playerScoresByInnings,
      battingOrderByInnings,
      topScorer: playerScores[0] || null,
      bowlingFigures: currentBowlingFigures,
      bowlingByInnings,
      leadingWicketTaker,
      inningsSummaries,
      overBreakdownByInnings,
      phaseStatsByInnings,
      extrasByInnings,
      partnershipsByInnings,
      currentPartnership,
      recentOvers,
      forecastOversLimit,
      forecastOversLimitDefaulted,
      result: matchResult,
      remainingLegalBalls,
      remainingOvers:
        remainingLegalBalls === null
          ? null
          : formatOvers(remainingLegalBalls),
      wicketsRemaining,
      target,
      runsToWin,
      requiredRunRate,
      battingTeam,
      bowlingTeam,
      unavailable
    };
  }
});

const askMatchContextService = createAskMatchContextService();

export const getAskMatchContext =
  askMatchContextService.getMatchContext;
