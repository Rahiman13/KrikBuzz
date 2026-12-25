import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import { generateDelivery } from "./ballSimulator.js";
import {
  DEFAULT_BATTERS,
  DEFAULT_BOWLER,
  getDefaultBowlersForInnings,
  InningsManager
} from "./inningsManager.js";
import {
  computeInningsSummaries,
  computeMatchResult,
  evaluateFollowOnEligibility,
  getTeamsForInnings,
  getTestMatchConfig
} from "../utils/matchStats.js";
import {
  enqueueLeaderboardBroadcast
} from "../services/leaderboardService.js";
import { scoreCompletedOver } from "../services/predictionService.js";
import { enqueueBallCommentary } from "../services/ai/commentaryService.js";
import {
  publishBallEvent,
  publishMatchStateEvent
} from "../websocket/eventBroadcaster.js";
import { formatOvers } from "./scoreCalculator.js";

export const DEMO_MATCH_ID = "demo";
export const DEFAULT_SIMULATION_INTERVAL_MS = 3000;
export const DEFAULT_OVERS_LIMIT = 20;
export const DEFAULT_INNINGS_LIMIT = 2;
export const DEFAULT_SIMULATOR_LEASE_MS = 30000;
export const DEFAULT_LEASE_RENEW_INTERVAL_MS = 10000;
const WAITING_FOR_LEASE = Symbol("waiting-for-lease");
const FORMAT_SIMULATION_LIMITS = Object.freeze({
  T20: { oversLimit: 20, inningsLimit: 2 },
  ODI: { oversLimit: 50, inningsLimit: 2 },
  Test: { oversLimit: 90, inningsLimit: 4 }
});

export class SimulationLeaseLostError extends Error {
  constructor() {
    super("The simulator no longer owns its lease");
    this.name = "SimulationLeaseLostError";
  }
}

const contexts = new Map();
const simulatorOwnerId = randomUUID();

const createContext = (matchId) => ({
  matchId,
  timer: null,
  leaseRenewalTimer: null,
  standbyTimer: null,
  startupPromise: null,
  activeTick: null,
  leaseRenewalPromise: null,
  stopRequested: false,
  leaseLost: false,
  activeLease: null,
  inningsManager: null,
  simulationOptions: null,
  standbyOptions: null
});

const getContext = (matchId) => {
  let context = contexts.get(matchId);
  if (!context) {
    context = createContext(matchId);
    contexts.set(matchId, context);
  }
  return context;
};

const validateMatchId = (matchId) => {
  if (
    typeof matchId !== "string" ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(matchId.trim())
  ) {
    throw new TypeError("matchId must be a valid match identifier");
  }
  return matchId.trim().toLowerCase();
};

const isDatabaseConnected = () => mongoose.connection.readyState === 1;
const isValidDate = (date) =>
  date instanceof Date && Number.isFinite(date.getTime());

const validateLeaseOptions = ({ ownerId, matchId, leaseDurationMs, now }) => {
  if (typeof ownerId !== "string" || !ownerId.trim()) {
    throw new TypeError("ownerId is required");
  }
  validateMatchId(matchId);
  if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs < 1) {
    throw new RangeError("leaseDurationMs must be a positive integer");
  }
  if (!isValidDate(now)) {
    throw new TypeError("now must be a valid Date");
  }
};

const matchIdForLease = (lease, matchId) =>
  validateMatchId(matchId || lease?.matchId || DEMO_MATCH_ID);

const ownsLeaseFilter = (lease, matchId) => ({
  matchId: matchIdForLease(lease, matchId),
  "simulatorLease.ownerId": lease.ownerId,
  "simulatorLease.fencingToken": lease.fencingToken
});

const activeLeaseFilter = (lease, now = new Date(), matchId) => ({
  ...ownsLeaseFilter(lease, matchId),
  status: "live",
  simulationPaused: { $ne: true },
  "simulatorLease.expiresAt": { $gt: now }
});

const hasLeadership = (context) =>
  Boolean(
    context.activeLease &&
      !context.leaseLost &&
      !context.stopRequested
  );

const clearTimer = (timer) => {
  if (timer) {
    clearInterval(timer);
  }
};

const stopTimers = (context) => {
  clearTimer(context.timer);
  clearTimer(context.leaseRenewalTimer);
  context.timer = null;
  context.leaseRenewalTimer = null;
};

export const acquireSimulationLease = async ({
  ownerId,
  matchId = DEMO_MATCH_ID,
  leaseDurationMs = DEFAULT_SIMULATOR_LEASE_MS,
  now = new Date()
} = {}) => {
  const normalizedMatchId = validateMatchId(matchId);
  validateLeaseOptions({
    ownerId,
    matchId: normalizedMatchId,
    leaseDurationMs,
    now
  });

  const expiresAt = new Date(now.getTime() + leaseDurationMs);
  const match = await Match.findOneAndUpdate(
    {
      matchId: normalizedMatchId,
      status: { $in: ["scheduled", "live"] },
      simulationPaused: { $ne: true },
      $or: [
        { "simulatorLease.expiresAt": { $exists: false } },
        { "simulatorLease.expiresAt": null },
        { "simulatorLease.expiresAt": { $lte: now } }
      ]
    },
    {
      $set: {
        status: "live",
        simulationPaused: false,
        "simulatorLease.ownerId": ownerId,
        "simulatorLease.expiresAt": expiresAt
      },
      $inc: { "simulatorLease.fencingToken": 1 }
    },
    { returnDocument: "after", runValidators: true }
  )
    .select("simulatorLease")
    .lean();

  if (!match) {
    return null;
  }

  return {
    matchId: normalizedMatchId,
    ownerId,
    fencingToken: match.simulatorLease.fencingToken,
    expiresAt: match.simulatorLease.expiresAt
  };
};

export const renewSimulationLease = async ({
  lease,
  matchId,
  leaseDurationMs = DEFAULT_SIMULATOR_LEASE_MS,
  now = new Date()
} = {}) => {
  const normalizedMatchId = matchIdForLease(lease, matchId);
  validateLeaseOptions({
    ownerId: lease?.ownerId,
    matchId: normalizedMatchId,
    leaseDurationMs,
    now
  });
  if (!Number.isSafeInteger(lease.fencingToken) || lease.fencingToken < 1) {
    throw new RangeError("lease.fencingToken must be a positive integer");
  }

  const expiresAt = new Date(now.getTime() + leaseDurationMs);
  const match = await Match.findOneAndUpdate(
    activeLeaseFilter(lease, now, normalizedMatchId),
    { $set: { "simulatorLease.expiresAt": expiresAt } },
    { returnDocument: "after", runValidators: true }
  )
    .select("simulatorLease")
    .lean();

  return match
    ? { ...lease, matchId: normalizedMatchId, expiresAt: match.simulatorLease.expiresAt }
    : null;
};

export const releaseSimulationLease = async (lease, matchId) => {
  if (
    !lease ||
    typeof lease.ownerId !== "string" ||
    !Number.isSafeInteger(lease.fencingToken)
  ) {
    return false;
  }

  const result = await Match.updateOne(
    ownsLeaseFilter(lease, matchId),
    {
      $unset: {
        "simulatorLease.ownerId": "",
        "simulatorLease.expiresAt": ""
      }
    },
    { timestamps: false }
  );

  return result.matchedCount === 1;
};

export const allocateNextSequence = async (
  session,
  lease,
  now = new Date(),
  matchId
) => {
  if (!lease) {
    throw new TypeError("A simulator lease is required to allocate a sequence");
  }

  const normalizedMatchId = matchIdForLease(lease, matchId);
  const match = await Match.findOneAndUpdate(
    activeLeaseFilter(lease, now, normalizedMatchId),
    { $inc: { lastBallSeq: 1 } },
    { returnDocument: "after", runValidators: true, session }
  )
    .select("lastBallSeq")
    .lean();

  if (!match) {
    throw new SimulationLeaseLostError();
  }

  return match.lastBallSeq;
};

const getBowlersForMatchInnings = (match, innings) => {
  if (match?.format === "Test" && match?.testState?.followOn?.enforced === true) {
    // Innings 1 & 4: teamA/firstTeam bats -> pool 1 bowls; Innings 2 & 3: secondTeam bats -> pool 2 bowls
    return innings === 2 || innings === 3
      ? getDefaultBowlersForInnings(2)
      : getDefaultBowlersForInnings(1);
  }
  return getDefaultBowlersForInnings(innings);
};

const computeTestTarget = (match, allBalls = []) => {
  if (!match || match.format !== "Test") {
    return null;
  }
  const summaries = computeInningsSummaries(allBalls);
  if (summaries.length < 3) {
    return null;
  }
  const teamA = typeof match.teamA === "string" ? match.teamA.trim() : null;
  const teamB = typeof match.teamB === "string" ? match.teamB.trim() : null;
  if (!teamA || !teamB) {
    return null;
  }
  const { battingTeam: fourthBattingTeam } = getTeamsForInnings(match, 4);
  if (!fourthBattingTeam) {
    return null;
  }
  let fourthBatPrior = 0;
  let fourthBowlTotal = 0;
  for (const inn of summaries) {
    if (inn.innings >= 4) continue;
    const { battingTeam } = getTeamsForInnings(match, inn.innings);
    if (battingTeam === fourthBattingTeam) {
      fourthBatPrior += inn.runs;
    } else {
      fourthBowlTotal += inn.runs;
    }
  }
  const target = fourthBowlTotal - fourthBatPrior + 1;
  return Number.isSafeInteger(target) && target >= 1 ? target : null;
};

export const createInningsManager = (
  match,
  { oversLimit = DEFAULT_OVERS_LIMIT } = {}
) => {
  const state = match.simulationState || {};
  const innings = match.currentInnings || 1;
  const bowlers = getBowlersForMatchInnings(match, innings);

  return new InningsManager({
    innings,
    runs: match.runs || 0,
    wickets: match.wickets || 0,
    legalBalls: match.legalBalls || 0,
    oversLimit: state.oversLimit || oversLimit,
    striker: state.striker,
    nonStriker: state.nonStriker,
    nextBatterIndex: state.nextBatterIndex,
    bowler: state.currentBowler || bowlers[0],
    bowlers
  });
};

const createInitialSimulationState = (oversLimit, inningsLimit) => ({
  striker: DEFAULT_BATTERS[0],
  nonStriker: DEFAULT_BATTERS[1],
  nextBatterIndex: 2,
  currentBowler: DEFAULT_BOWLER,
  oversLimit,
  inningsLimit,
  inningsStatus: "in_progress"
});

const loadMatch = async (matchId) =>
  Match.findOne({ matchId })
    .select(
      "matchId teamA teamB format metadata toss testState status currentInnings runs wickets legalBalls lastBallSeq simulationState"
    )
    .lean();

const ensureSimulationState = async (
  context,
  lease,
  options,
  existingMatch
) => {
  let match = existingMatch || (await loadMatch(context.matchId));
  if (!match) {
    throw new Error("The match was not found while starting its simulation");
  }

  if (!match.simulationState) {
    const result = await Match.updateOne(
      {
        ...activeLeaseFilter(lease, new Date(), context.matchId),
        $or: [
          { simulationState: { $exists: false } },
          { simulationState: null }
        ]
      },
      {
        $set: {
          simulationState: createInitialSimulationState(
            options.oversLimit,
            options.inningsLimit
          )
        }
      },
      { runValidators: true }
    );

    if (result.matchedCount !== 1) {
      throw new SimulationLeaseLostError();
    }

    match = await loadMatch(context.matchId);
  }

  return match;
};

const synchronizeSequenceCounter = async (context, lease) => {
  const latestBall = await Ball.findOne({ matchId: context.matchId })
    .sort({ seq: -1 })
    .select("seq")
    .lean();
  const latestSequence = latestBall?.seq || 0;

  const result = await Match.updateOne(
    activeLeaseFilter(lease, new Date(), context.matchId),
    { $max: { lastBallSeq: latestSequence } },
    { timestamps: false }
  );

  if (result.matchedCount !== 1) {
    throw new SimulationLeaseLostError();
  }
};

const persistableSimulationState = (state, options, inningsStatus) => ({
  striker: state.striker,
  nonStriker: state.nonStriker,
  nextBatterIndex: state.nextBatterIndex,
  currentBowler: state.bowler,
  oversLimit: options.oversLimit,
  inningsLimit: options.inningsLimit,
  inningsStatus
});

const clearStandbyTimer = (context) => {
  if (context.standbyTimer) {
    clearTimeout(context.standbyTimer);
    context.standbyTimer = null;
  }
};

const finishSimulation = async (context) => {
  context.stopRequested = true;
  stopTimers(context);
  clearStandbyTimer(context);
  context.standbyOptions = null;
  const lease = context.activeLease;
  if (context.leaseRenewalPromise) {
    await context.leaseRenewalPromise;
  }
  context.activeLease = null;
  context.leaseLost = false;
  if (lease) {
    await releaseLeaseSafely(lease, context.matchId);
  }
};

const runOneDelivery = async (context) => {
  if (!isDatabaseConnected()) {
    throw new Error("MongoDB disconnected during match simulation");
  }
  if (!hasLeadership(context)) {
    throw new SimulationLeaseLostError();
  }

  const lease = context.activeLease;
  const deliveryContext = context.inningsManager.getDeliveryContext();
  const session = await mongoose.startSession();
  let committedDelivery;
  let nextManagerState;
  let completedInningsState;
  let matchStatus;
  let persistedInningsStatus;
  let scoredPredictionCount = 0;
  let overCompletedFlag = false;
  let inningsCompletedFlag = false;
  let startedNextInningsFlag = false;
  let computedMatchResult = null;
  let nextTestTarget = null;
  let followOnAvailablePayload = null;
  let matchDocSnapshot = null;

  try {
    await session.withTransaction(async () => {
      committedDelivery = undefined;
      scoredPredictionCount = 0;
      overCompletedFlag = false;
      inningsCompletedFlag = false;
      startedNextInningsFlag = false;
      computedMatchResult = null;
      completedInningsState = undefined;
      nextTestTarget = null;
      followOnAvailablePayload = null;
      matchDocSnapshot = null;
      if (!hasLeadership(context)) {
        throw new SimulationLeaseLostError();
      }

      const seq = await allocateNextSequence(
        session,
        lease,
        new Date(),
        context.matchId
      );
      const delivery = generateDelivery({
        matchId: context.matchId,
        seq,
        ...deliveryContext,
        random: context.simulationOptions.random
      });
      const result = context.inningsManager.calculateNextState(delivery);

      const isTestMatch = context.simulationOptions.matchFormat === "Test";
      let startNextInnings =
        result.inningsComplete &&
        result.state.innings < context.simulationOptions.inningsLimit;
      let forceDurationDraw = false;
      let forceInningsVictory = false;
      let followOnUpdate = null;
      let completionReason = null;

      overCompletedFlag = Boolean(result.overCompleted);
      inningsCompletedFlag = Boolean(result.inningsComplete);
      completedInningsState = result.state;

      const [savedBall] = await Ball.create([delivery], { session });
      if (!savedBall) {
        throw new Error("The generated ball was not persisted");
      }
      committedDelivery =
        typeof savedBall.toObject === "function"
          ? savedBall.toObject()
          : savedBall;

      if (!hasLeadership(context)) {
        throw new SimulationLeaseLostError();
      }

      if (result.overCompleted || result.inningsComplete) {
        const scoreResult = await scoreCompletedOver({
          matchId: context.matchId,
          innings: deliveryContext.innings,
          over: deliveryContext.over + 1,
          session,
          inningsComplete: result.inningsComplete
        });
        scoredPredictionCount = scoreResult.scoredCount;
      }

      let allMatchBalls = [];
      if (isTestMatch || (result.inningsComplete && !startNextInnings)) {
        try {
          const allMatchBallsQuery = Ball.find({ matchId: context.matchId });
          allMatchBalls =
            allMatchBallsQuery && typeof allMatchBallsQuery.select === "function"
              ? await allMatchBallsQuery
                  .select("innings runs extras extrasType totalRuns isWicket wicketType isLegalDelivery")
                  .session?.(session)
                  ?.lean?.() ?? []
              : [];
        } catch {
          allMatchBalls = [];
        }
        if (allMatchBalls.length === 0) {
          allMatchBalls = [committedDelivery];
        }
      }

      if (isTestMatch) {
        const matchDoc = await Match.findOne({ matchId: context.matchId })
          .select("teamA teamB format metadata toss testState")
          .session?.(session)
          ?.lean?.() ??
          (await Match.findOne({ matchId: context.matchId })
            .select("teamA teamB format metadata toss testState")
            .lean());
        matchDocSnapshot = matchDoc;
        const summaries = computeInningsSummaries(allMatchBalls);
        const totalLegalBalls = summaries.reduce((sum, s) => sum + (s.legalBalls || 0), 0);
        const { maxTotalOvers } = getTestMatchConfig(matchDoc);

        // If Test innings 2 completes, evaluate follow-on eligibility
        if (result.inningsComplete && result.state.innings === 2 && !matchDoc?.testState?.followOn?.decision) {
          const fo = evaluateFollowOnEligibility({ match: matchDoc, inningsSummaries: summaries });
          if (fo.eligible) {
            followOnUpdate = {
              eligible: true,
              lead: fo.lead,
              threshold: fo.threshold,
              offeredTo: fo.offeredTo,
              battingSecondTeam: fo.battingSecondTeam,
              enforced: null,
              decision: null,
              decidedAt: null,
              decidedBy: null
            };
            followOnAvailablePayload = fo;
          }
        }

        // Check innings victory when innings 3 completes
        if (result.inningsComplete && result.state.innings === 3) {
          const candidate = computeMatchResult({
            match: { ...(matchDoc || {}), status: "completed", format: "Test" },
            inningsSummaries: summaries
          });
          if (candidate && candidate.marginType === "innings_and_runs") {
            forceInningsVictory = true;
            startNextInnings = false;
            completionReason = "result";
          } else {
            nextTestTarget = computeTestTarget(matchDoc, allMatchBalls);
          }
        }

        // Check configured Test match duration expiry (draw unless match already won on this ball)
        if (!forceInningsVictory && totalLegalBalls >= maxTotalOvers * 6) {
          const maybeResult = computeMatchResult({
            match: {
              ...(matchDoc || {}),
              status: "completed",
              format: "Test",
              testState: {
                ...(matchDoc?.testState || {}),
                completionReason: "duration_expired"
              }
            },
            inningsSummaries: summaries
          });
          if (maybeResult) {
            forceDurationDraw = true;
            startNextInnings = false;
            completionReason =
              maybeResult.outcome === "draw" ? "duration_expired" : "result";
          }
        }
      }

      startedNextInningsFlag = Boolean(startNextInnings);
      const nextBowlers =
        startNextInnings && isTestMatch
          ? getBowlersForMatchInnings(matchDocSnapshot, result.state.innings + 1)
          : null;

      nextManagerState = startNextInnings
        ? context.inningsManager.createNextInningsState(result.state.innings + 1, {
            nextBowlers
          })
        : result.state;
      matchStatus =
        forceDurationDraw ||
        forceInningsVictory ||
        (result.inningsComplete && !startNextInnings)
          ? "completed"
          : "live";
      persistedInningsStatus =
        matchStatus === "completed" ? "completed" : "in_progress";

      let computedResult = null;
      if (matchStatus === "completed") {
        try {
          const matchDoc =
            matchDocSnapshot ||
            (await Match.findOne({ matchId: context.matchId })
              .select("teamA teamB format metadata toss testState")
              .lean());
          const summaries = computeInningsSummaries(
            allMatchBalls.length > 0 ? allMatchBalls : [committedDelivery]
          );
          const effectiveCompletionReason =
            completionReason || matchDoc?.testState?.completionReason || "result";
          computedResult = computeMatchResult({
            match: {
              ...(matchDoc || {}),
              status: "completed",
              ...(isTestMatch
                ? {
                    testState: {
                      ...(matchDoc?.testState || {}),
                      completionReason: effectiveCompletionReason
                    }
                  }
                : {})
            },
            inningsSummaries: summaries
          });
        } catch {
          computedResult = null;
        }
        computedMatchResult = computedResult;
      }

      const updateSet = {
        status: matchStatus,
        currentInnings: nextManagerState.innings,
        runs: nextManagerState.runs,
        wickets: nextManagerState.wickets,
        legalBalls: nextManagerState.legalBalls,
        simulationState: persistableSimulationState(
          nextManagerState,
          context.simulationOptions,
          persistedInningsStatus
        ),
        ...(computedResult ? { result: computedResult } : {}),
        ...(followOnUpdate ? { "testState.followOn": followOnUpdate } : {}),
        ...(matchStatus === "completed" && isTestMatch
          ? { "testState.completionReason": completionReason || "result" }
          : {})
      };

      const updateResult = await Match.updateOne(
        {
          ...activeLeaseFilter(lease, new Date(), context.matchId),
          lastBallSeq: seq
        },
        {
          $set: updateSet
        },
        { session, runValidators: true }
      );

      if (updateResult.matchedCount !== 1) {
        throw new SimulationLeaseLostError();
      }
    });
  } finally {
    await session.endSession();
  }

  if (!committedDelivery) {
    throw new Error("The delivery transaction completed without saving a ball");
  }

  context.inningsManager.restoreState(nextManagerState);
  if (
    startedNextInningsFlag &&
    completedInningsState?.innings === 1 &&
    context.simulationOptions.inningsLimit === 2
  ) {
    context.inningsManager.setTarget((completedInningsState.runs ?? 0) + 1);
  } else if (startedNextInningsFlag && nextManagerState.innings === 4 && nextTestTarget !== null) {
    context.inningsManager.setTarget(nextTestTarget);
  } else if (startedNextInningsFlag) {
    context.inningsManager.setTarget(null);
  }
  try {
    context.simulationOptions.publishBall(committedDelivery);
  } catch (error) {
    console.error(
      `Could not enqueue persisted ball broadcast (${error.name || "Error"})`
    );
  }
  const emitState = (payload) => {
    try {
      context.simulationOptions.publishMatchState?.({
        matchId: context.matchId,
        ...payload
      });
    } catch (error) {
      console.error(
        `Could not enqueue match_state broadcast (${error.name || "Error"})`
      );
    }
  };
  if (overCompletedFlag) {
    emitState({
      event: "over_completed",
      status: matchStatus,
      currentInnings: completedInningsState?.innings ?? deliveryContext.innings,
      runs: completedInningsState?.runs ?? 0,
      wickets: completedInningsState?.wickets ?? 0,
      legalBalls: completedInningsState?.legalBalls ?? 0,
      overs: formatOvers(completedInningsState?.legalBalls ?? 0)
    });
  }
  if (inningsCompletedFlag) {
    emitState({
      event: "innings_completed",
      status: matchStatus,
      currentInnings: completedInningsState?.innings ?? deliveryContext.innings,
      runs: completedInningsState?.runs ?? 0,
      wickets: completedInningsState?.wickets ?? 0,
      legalBalls: completedInningsState?.legalBalls ?? 0,
      overs: formatOvers(completedInningsState?.legalBalls ?? 0)
    });
  }
  if (startedNextInningsFlag) {
    const newTarget =
      completedInningsState?.innings === 1 &&
      context.simulationOptions.inningsLimit === 2
        ? (completedInningsState.runs ?? 0) + 1
        : nextManagerState.innings === 4 && nextTestTarget !== null
        ? nextTestTarget
        : undefined;
    emitState({
      event: "innings_break",
      status: matchStatus,
      currentInnings: completedInningsState?.innings ?? 1,
      ...(newTarget ? { target: newTarget } : {})
    });
    if (followOnAvailablePayload) {
      emitState({
        event: "follow_on_available",
        status: matchStatus,
        currentInnings: completedInningsState?.innings ?? 2,
        followOn: followOnAvailablePayload
      });
    }
    emitState({
      event: "innings_started",
      status: "live",
      currentInnings: nextManagerState.innings,
      runs: nextManagerState.runs,
      wickets: nextManagerState.wickets,
      legalBalls: nextManagerState.legalBalls,
      overs: formatOvers(nextManagerState.legalBalls),
      ...(newTarget ? { target: newTarget } : {}),
      simulationState: persistableSimulationState(
        nextManagerState,
        context.simulationOptions,
        persistedInningsStatus
      )
    });
    if (newTarget) {
      emitState({
        event: "target_updated",
        status: "live",
        currentInnings: nextManagerState.innings,
        target: newTarget
      });
    }
  }
  if (matchStatus === "completed") {
    emitState({
      event: "match_completed",
      status: "completed",
      currentInnings: nextManagerState.innings,
      runs: nextManagerState.runs,
      wickets: nextManagerState.wickets,
      legalBalls: nextManagerState.legalBalls,
      overs: formatOvers(nextManagerState.legalBalls),
      ...(computedMatchResult ? { result: computedMatchResult } : {})
    });
    if (computedMatchResult) {
      emitState({
        event: "result_available",
        status: "completed",
        currentInnings: nextManagerState.innings,
        result: computedMatchResult
      });
    }
  }
  if (scoredPredictionCount > 0) {
    try {
      context.simulationOptions.enqueueLeaderboard(context.matchId);
    } catch (error) {
      console.error(
        `Could not enqueue leaderboard broadcast (${error.name || "Error"})`
      );
    }
  }
  try {
    context.simulationOptions.enqueueCommentary({
      matchId: context.matchId,
      ballSeq: committedDelivery.seq
    });
  } catch (error) {
    console.error(
      `Could not enqueue ball commentary (${error.name || "Error"})`
    );
  }
  if (matchStatus === "completed") {
    await finishSimulation(context);
  }
};

const scheduleStandbyRetry = (context, options) => {
  if (
    !options ||
    context.stopRequested ||
    context.timer ||
    context.activeLease ||
    context.standbyTimer
  ) {
    return;
  }

  context.standbyOptions = options;
  context.standbyTimer = setTimeout(() => {
    context.standbyTimer = null;
    if (context.stopRequested || context.timer || context.activeLease) {
      return;
    }
    if (context.activeTick) {
      scheduleStandbyRetry(context, context.standbyOptions);
      return;
    }

    context.leaseLost = false;
    const pending = startSimulationInternal(context, context.standbyOptions);
    context.startupPromise = pending;
    pending
      .then((result) => {
        if (result === WAITING_FOR_LEASE) {
          scheduleStandbyRetry(context, context.standbyOptions);
        } else if (!result) {
          context.standbyOptions = null;
        }
      })
      .catch((error) => {
        console.error(
          `Simulator standby retry failed for ${context.matchId} (${error.name || "Error"})`
        );
        scheduleStandbyRetry(context, context.standbyOptions);
      })
      .finally(() => {
        if (context.startupPromise === pending) {
          context.startupPromise = null;
        }
      });
  }, options.leaseRenewIntervalMs);
};

const loseLeadership = (context, error) => {
  if (context.leaseLost) {
    return;
  }

  const retryOptions = context.stopRequested
    ? null
    : context.simulationOptions || context.standbyOptions;
  context.leaseLost = true;
  context.stopRequested = true;
  stopTimers(context);
  context.activeLease = null;
  if (retryOptions) {
    context.stopRequested = false;
    scheduleStandbyRetry(context, retryOptions);
  }
  console.error(
    `Simulator stopped after lease loss for ${context.matchId} (${error?.name || "Error"})`
  );
};

const scheduleNextTick = (context) => {
  if (context.activeTick || !context.timer || !hasLeadership(context)) {
    return;
  }

  context.activeTick = runOneDelivery(context)
    .catch((error) => {
      if (error instanceof SimulationLeaseLostError) {
        if (!context.stopRequested) {
          loseLeadership(context, error);
        }
      } else {
        console.error(
          `Simulation tick failed for ${context.matchId} (${error.name || "Error"})`
        );
      }
    })
    .finally(() => {
      context.activeTick = null;
    });
};

const renewActiveLease = (context) => {
  if (context.leaseRenewalPromise || !hasLeadership(context)) {
    return;
  }

  const lease = context.activeLease;
  context.leaseRenewalPromise = renewSimulationLease({
    lease,
    matchId: context.matchId,
    leaseDurationMs: context.simulationOptions.leaseDurationMs
  })
    .then((renewedLease) => {
      if (!renewedLease) {
        if (!context.stopRequested) {
          loseLeadership(context, new SimulationLeaseLostError());
        }
        return;
      }
      context.activeLease = renewedLease;
    })
    .catch((error) => {
      if (!context.stopRequested) {
        loseLeadership(context, error);
      } else {
        console.error(
          `Simulator lease renewal failed while stopping ${context.matchId} (${error.name || "Error"})`
        );
      }
    })
    .finally(() => {
      context.leaseRenewalPromise = null;
    });
};

const releaseLeaseSafely = async (lease, matchId) => {
  try {
    await releaseSimulationLease(lease, matchId);
  } catch (error) {
    console.error(
      `Could not release simulator lease for ${matchId} (${error.name || "Error"}); it will expire`
    );
  }
};

const resolveSimulationOptions = (match, options) => {
  const formatDefaults = FORMAT_SIMULATION_LIMITS[match.format] || {};
  return {
    ...options,
    matchFormat: match.format,
    oversLimit:
      options.oversLimit ??
      match.simulationState?.oversLimit ??
      formatDefaults.oversLimit ??
      DEFAULT_OVERS_LIMIT,
    inningsLimit:
      options.inningsLimit ??
      match.simulationState?.inningsLimit ??
      formatDefaults.inningsLimit ??
      DEFAULT_INNINGS_LIMIT
  };
};

const startSimulationInternal = async (context, requestedOptions) => {
  let acquiredLease;

  try {
    acquiredLease = await acquireSimulationLease({
      ownerId: simulatorOwnerId,
      matchId: context.matchId,
      leaseDurationMs: requestedOptions.leaseDurationMs
    });
    if (!acquiredLease) {
      const matchExists = await Match.exists({
        matchId: context.matchId,
        status: { $in: ["scheduled", "live"] },
        simulationPaused: { $ne: true }
      });
      return matchExists ? WAITING_FOR_LEASE : false;
    }
    context.activeLease = acquiredLease;
    context.standbyOptions = requestedOptions;

    if (context.stopRequested) {
      await releaseLeaseSafely(acquiredLease, context.matchId);
      context.activeLease = null;
      return false;
    }

    let match = await loadMatch(context.matchId);
    if (!match || match.status === "completed") {
      await releaseLeaseSafely(acquiredLease, context.matchId);
      context.activeLease = null;
      context.standbyOptions = null;
      return false;
    }
    context.simulationOptions = resolveSimulationOptions(
      match,
      requestedOptions
    );

    match = await ensureSimulationState(
      context,
      acquiredLease,
      context.simulationOptions,
      match
    );
    await synchronizeSequenceCounter(context, acquiredLease);
    if (context.stopRequested || context.leaseLost) {
      await releaseLeaseSafely(acquiredLease, context.matchId);
      context.activeLease = null;
      return false;
    }

    const liveUpdate = await Match.updateOne(
      activeLeaseFilter(acquiredLease, new Date(), context.matchId),
      {
        $set: {
          status: "live",
          simulationPaused: false,
          "simulationState.inningsStatus": "in_progress"
        }
      },
      { runValidators: true, timestamps: false }
    );
    if (liveUpdate.matchedCount !== 1) {
      throw new SimulationLeaseLostError();
    }

    match = await loadMatch(context.matchId);
    if (context.stopRequested || context.leaseLost) {
      await releaseLeaseSafely(acquiredLease, context.matchId);
      context.activeLease = null;
      return false;
    }

    context.inningsManager = createInningsManager(
      match,
      context.simulationOptions
    );
    if (
      (match.currentInnings || 1) === 2 &&
      (match.simulationState?.inningsLimit || context.simulationOptions.inningsLimit) === 2
    ) {
      try {
        const inn1BallsQuery = Ball.find({ matchId: context.matchId, innings: 1 });
        const inn1Balls =
          inn1BallsQuery && typeof inn1BallsQuery.select === "function"
            ? await inn1BallsQuery.select("runs extras totalRuns").lean()
            : [];
        if (Array.isArray(inn1Balls) && inn1Balls.length > 0) {
          const inn1Total = inn1Balls.reduce(
            (sum, b) => sum + (b.totalRuns ?? (b.runs || 0) + (b.extras || 0)),
            0
          );
          context.inningsManager.setTarget(inn1Total + 1);
        }
      } catch {
        // Keep null target if history cannot be read
      }
    } else if (match.format === "Test" && (match.currentInnings || 1) === 4) {
      try {
        const priorBallsQuery = Ball.find({ matchId: context.matchId, innings: { $lt: 4 } });
        const priorBalls =
          priorBallsQuery && typeof priorBallsQuery.select === "function"
            ? await priorBallsQuery
                .select("innings runs extras extrasType totalRuns isWicket wicketType isLegalDelivery")
                .lean()
            : [];
        const testTarget = computeTestTarget(match, priorBalls);
        if (testTarget !== null) {
          context.inningsManager.setTarget(testTarget);
        }
      } catch {
        // Keep null target if history cannot be read
      }
    }
    context.simulationOptions = {
      ...context.simulationOptions,
      oversLimit:
        match.simulationState.oversLimit ||
        context.simulationOptions.oversLimit,
      inningsLimit:
        match.simulationState.inningsLimit ||
        context.simulationOptions.inningsLimit
    };

    context.timer = setInterval(
      () => scheduleNextTick(context),
      context.simulationOptions.intervalMs
    );
    context.leaseRenewalTimer = setInterval(
      () => renewActiveLease(context),
      context.simulationOptions.leaseRenewIntervalMs
    );
    return true;
  } catch (error) {
    if (acquiredLease) {
      await releaseLeaseSafely(acquiredLease, context.matchId);
    }
    if (context.activeLease === acquiredLease) {
      context.activeLease = null;
    }
    throw error;
  }
};

export const startSimulation = async ({
  matchId = DEMO_MATCH_ID,
  intervalMs = DEFAULT_SIMULATION_INTERVAL_MS,
  oversLimit,
  inningsLimit,
  leaseDurationMs = DEFAULT_SIMULATOR_LEASE_MS,
  leaseRenewIntervalMs = DEFAULT_LEASE_RENEW_INTERVAL_MS,
  random = Math.random,
  enqueueCommentary = enqueueBallCommentary,
  publishBall = publishBallEvent,
  publishMatchState = publishMatchStateEvent,
  enqueueLeaderboard = enqueueLeaderboardBroadcast
} = {}) => {
  const normalizedMatchId = validateMatchId(matchId);
  const context = getContext(normalizedMatchId);
  if (
    context.timer ||
    context.standbyTimer ||
    context.startupPromise ||
    context.activeLease ||
    context.activeTick
  ) {
    return false;
  }
  if (!isDatabaseConnected()) {
    throw new Error("MongoDB must be connected before starting the simulation");
  }
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1) {
    throw new RangeError("intervalMs must be a positive integer");
  }
  if (
    oversLimit !== undefined &&
    (!Number.isSafeInteger(oversLimit) || oversLimit < 1)
  ) {
    throw new RangeError("oversLimit must be a positive integer");
  }
  if (
    inningsLimit !== undefined &&
    (!Number.isSafeInteger(inningsLimit) || inningsLimit < 1)
  ) {
    throw new RangeError("inningsLimit must be a positive integer");
  }
  if (
    !Number.isSafeInteger(leaseDurationMs) ||
    leaseDurationMs < 2 ||
    !Number.isSafeInteger(leaseRenewIntervalMs) ||
    leaseRenewIntervalMs < 1 ||
    leaseRenewIntervalMs >= leaseDurationMs
  ) {
    throw new RangeError(
      "leaseRenewIntervalMs must be positive and shorter than leaseDurationMs"
    );
  }
  if (typeof random !== "function") {
    throw new TypeError("random must be a function");
  }
  if (typeof enqueueCommentary !== "function") {
    throw new TypeError("enqueueCommentary must be a function");
  }
  if (
    typeof publishBall !== "function" ||
    typeof enqueueLeaderboard !== "function"
  ) {
    throw new TypeError("Simulator broadcast handlers must be functions");
  }

  context.stopRequested = false;
  context.leaseLost = false;
  const options = {
    intervalMs,
    oversLimit,
    inningsLimit,
    leaseDurationMs,
    leaseRenewIntervalMs,
    random,
    enqueueCommentary,
    publishBall,
    publishMatchState,
    enqueueLeaderboard
  };
  const pending = startSimulationInternal(context, options);
  context.startupPromise = pending;

  try {
    const result = await pending;
    if (result === WAITING_FOR_LEASE) {
      scheduleStandbyRetry(context, options);
    } else if (!result) {
      context.standbyOptions = null;
    }
    return result === true;
  } finally {
    if (context.startupPromise === pending) {
      context.startupPromise = null;
    }
  }
};

const stopContextSimulation = async (context) => {
  context.stopRequested = true;
  stopTimers(context);
  clearStandbyTimer(context);
  context.standbyOptions = null;

  if (context.startupPromise) {
    await context.startupPromise;
  }
  if (context.leaseRenewalPromise) {
    await context.leaseRenewalPromise;
  }
  if (context.activeTick) {
    await context.activeTick;
  }

  const lease = context.activeLease;
  context.activeLease = null;
  if (lease && !context.leaseLost) {
    await releaseLeaseSafely(lease, context.matchId);
  }
  context.leaseLost = false;
};

export const stopSimulation = async ({ matchId } = {}) => {
  if (matchId !== undefined) {
    const normalizedMatchId = validateMatchId(matchId);
    const context = contexts.get(normalizedMatchId);
    if (context) {
      await stopContextSimulation(context);
    }
    return;
  }

  await Promise.all([...contexts.values()].map(stopContextSimulation));
};

export const isSimulationRunning = (matchId = DEMO_MATCH_ID) =>
  Boolean(contexts.get(validateMatchId(matchId))?.timer);

export const getSimulationStatus = (matchId = DEMO_MATCH_ID) => {
  const context = contexts.get(validateMatchId(matchId));
  if (context?.timer) {
    return "running";
  }
  if (context?.standbyTimer) {
    return "waiting";
  }
  if (context?.startupPromise || context?.activeLease) {
    return "starting";
  }
  return "stopped";
};
