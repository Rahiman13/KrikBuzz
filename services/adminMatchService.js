import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import {
  DEFAULT_BATTERS,
  getDefaultBowlersForInnings
} from "../simulator/inningsManager.js";
import {
  getSimulationStatus,
  startSimulation,
  stopSimulation
} from "../simulator/simulationManager.js";
import { scoreCompletedOver } from "./predictionService.js";
import { publishMatchStateEvent } from "../websocket/eventBroadcaster.js";
import {
  computeInningsSummaries,
  computeMatchResult,
  evaluateFollowOnEligibility,
  getTeamsForInnings,
  resolveBattingFirstFromToss
} from "../utils/matchStats.js";
import AppError from "../utils/AppError.js";

const matchProjection =
  "matchId title teamA teamB venue format metadata toss tossRequired testState result status archivedAt currentInnings runs wickets legalBalls lastBallSeq simulationState simulationPaused createdAt updatedAt";

const normalizeMatchId = (matchId) => {
  if (
    typeof matchId !== "string" ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(matchId.trim())
  ) {
    throw new AppError(400, "A valid match ID is required");
  }
  return matchId.trim().toLowerCase();
};

const toAdminMatchResponse = (match) => {
  const inningsNum = Number.isSafeInteger(match.currentInnings) && match.currentInnings >= 1
    ? match.currentInnings
    : 1;
  const { battingTeam, bowlingTeam } = getTeamsForInnings(match, inningsNum);
  return {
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
    result: match.result || null,
    status: match.status,
    archivedAt: match.archivedAt || null,
    currentInnings: inningsNum,
    battingTeam,
    bowlingTeam,
    runs: match.runs,
    wickets: match.wickets,
    legalBalls: match.legalBalls,
    lastBallSeq: match.lastBallSeq,
    inningsStatus: match.simulationState?.inningsStatus || null,
    createdAt: match.createdAt,
    updatedAt: match.updatedAt
  };
};

const parsePaginationValue = (value, name, defaultValue, maximum) => {
  if (value === undefined) {
    return defaultValue;
  }
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new AppError(400, `${name} must be a positive integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new AppError(400, `${name} must be between 1 and ${maximum}`);
  }
  return parsed;
};

export const createAdminMatchService = ({
  MatchModel = Match,
  BallModel = Ball,
  simulationManager = {
    startSimulation,
    stopSimulation,
    getSimulationStatus
  },
  publishMatchState = publishMatchStateEvent,
  scoreOver = scoreCompletedOver
} = {}) => ({
  async createMatch(input) {
    const matchId = normalizeMatchId(input.matchId);
    const title = input.title || `${input.teamA} vs ${input.teamB}`;

    try {
      const match = await MatchModel.create({
        matchId,
        title,
        teamA: input.teamA,
        teamB: input.teamB,
        venue: input.venue,
        format: input.format,
        metadata: input.metadata,
        status: input.status,
        tossRequired: true,
        simulationPaused: false
      });
      return toAdminMatchResponse(match);
    } catch (error) {
      if (error.code === 11000) {
        throw new AppError(409, "A match with this matchId already exists");
      }
      throw error;
    }
  },

  async listMatches({ page, limit, includeArchived } = {}) {
    const currentPage = parsePaginationValue(page, "page", 1, 1000000);
    const pageSize = parsePaginationValue(limit, "limit", 20, 100);
    const filter =
      includeArchived === "false" ? { status: { $ne: "archived" } } : {};
    const [matches, total] = await Promise.all([
      MatchModel.find(filter)
        .select(matchProjection)
        .sort({ createdAt: -1, matchId: 1 })
        .skip((currentPage - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      MatchModel.countDocuments(filter)
    ]);

    return {
      matches: matches.map(toAdminMatchResponse),
      pagination: {
        page: currentPage,
        limit: pageSize,
        total,
        totalPages: Math.ceil(total / pageSize)
      }
    };
  },

  async updateMatch(matchId, updates) {
    const normalizedMatchId = normalizeMatchId(matchId);
    const existing = await MatchModel.findOne({ matchId: normalizedMatchId })
      .select("matchId status teamA teamB format lastBallSeq legalBalls")
      .lean();

    if (!existing) {
      throw new AppError(404, "Match not found");
    }
    if (existing.status === "archived") {
      throw new AppError(409, "Archived matches cannot be edited");
    }

    const alreadyStarted =
      existing.status !== "scheduled" ||
      (existing.lastBallSeq || 0) > 0 ||
      (existing.legalBalls || 0) > 0;
    const identityChanged =
      (updates.teamA !== undefined && updates.teamA !== existing.teamA) ||
      (updates.teamB !== undefined && updates.teamB !== existing.teamB) ||
      (updates.format !== undefined && updates.format !== existing.format);

    if (alreadyStarted && identityChanged) {
      throw new AppError(
        409,
        "Teams and format cannot be changed after a match has started"
      );
    }

    const match = await MatchModel.findOneAndUpdate(
      { matchId: normalizedMatchId },
      { $set: updates },
      { new: true, runValidators: true }
    )
      .select(matchProjection)
      .lean();

    if (!match) {
      throw new AppError(404, "Match not found");
    }
    return toAdminMatchResponse(match);
  },

  async recordToss(matchId, { winner, decision }) {
    const normalizedMatchId = normalizeMatchId(matchId);
    const existing = await MatchModel.findOne({ matchId: normalizedMatchId })
      .select(matchProjection)
      .lean();

    if (!existing) {
      throw new AppError(404, "Match not found");
    }
    if (
      existing.status !== "scheduled" ||
      (existing.lastBallSeq || 0) > 0 ||
      (existing.legalBalls || 0) > 0
    ) {
      throw new AppError(
        409,
        "Toss can only be recorded or updated before the match starts"
      );
    }

    const battingFirst = resolveBattingFirstFromToss({
      teamA: existing.teamA,
      teamB: existing.teamB,
      winner,
      decision
    });
    if (!battingFirst) {
      throw new AppError(
        400,
        "Toss winner must match either teamA or teamB and decision must be bat or bowl"
      );
    }

    const canonicalWinner =
      winner.trim().toLowerCase() === existing.teamA.trim().toLowerCase()
        ? existing.teamA.trim()
        : existing.teamB.trim();
    const toss = {
      winner: canonicalWinner,
      decision: decision.trim().toLowerCase(),
      completedAt: new Date()
    };
    const nextMetadata = {
      ...(existing.metadata || {}),
      battingFirst
    };

    const updated = await MatchModel.findOneAndUpdate(
      {
        matchId: normalizedMatchId,
        status: "scheduled",
        lastBallSeq: { $in: [0, null] },
        legalBalls: { $in: [0, null] }
      },
      {
        $set: {
          toss,
          metadata: nextMetadata
        }
      },
      { new: true, runValidators: true }
    )
      .select(matchProjection)
      .lean();

    if (!updated) {
      throw new AppError(
        409,
        "Toss can only be recorded or updated before the match starts"
      );
    }

    try {
      publishMatchState({
        matchId: normalizedMatchId,
        event: "status_changed",
        status: updated.status,
        currentInnings: updated.currentInnings || 1
      });
    } catch {
      // Non-fatal broadcast error
    }

    return toAdminMatchResponse(updated);
  },

  async startMatchSimulation(matchId) {
    const normalizedMatchId = normalizeMatchId(matchId);
    let match = await MatchModel.findOne({ matchId: normalizedMatchId })
      .select("status simulationPaused toss tossRequired lastBallSeq legalBalls")
      .lean();

    if (!match) {
      throw new AppError(404, "Match not found");
    }
    if (match.status === "archived") {
      throw new AppError(409, "An archived match cannot be simulated");
    }
    if (match.status === "completed") {
      throw new AppError(409, "A completed match cannot be simulated");
    }
    const alreadyStarted =
      (match.lastBallSeq || 0) > 0 || (match.legalBalls || 0) > 0;
    const hasValidToss = Boolean(match.toss?.winner && match.toss?.decision);
    if (match.tossRequired === true && !hasValidToss && !alreadyStarted) {
      throw new AppError(
        409,
        "Record the toss before starting simulation for this match"
      );
    }
    if (match.status === "paused") {
      const resumedMatch = await MatchModel.findOneAndUpdate(
        { matchId: normalizedMatchId, status: "paused" },
        { $set: { status: "scheduled", simulationPaused: false } },
        { new: true, runValidators: true }
      )
        .select("status")
        .lean();
      if (!resumedMatch) {
        match = await MatchModel.findOne({ matchId: normalizedMatchId })
          .select("status")
          .lean();
        if (!match) {
          throw new AppError(404, "Match not found");
        }
        if (match.status === "completed") {
          throw new AppError(409, "A completed match cannot be simulated");
        }
        if (match.status === "paused") {
          throw new AppError(409, "Match could not be resumed");
        }
      }
    }

    await simulationManager.startSimulation({ matchId: normalizedMatchId });
    const simulationStatus =
      simulationManager.getSimulationStatus(normalizedMatchId);

    if (simulationStatus === "stopped") {
      throw new AppError(409, "Simulation could not be started");
    }
    try {
      publishMatchState({
        matchId: normalizedMatchId,
        event: "status_changed",
        status: "live"
      });
    } catch {
      // Non-fatal broadcast error
    }
    return { matchId: normalizedMatchId, simulationStatus };
  },

  async stopMatchSimulation(matchId) {
    const normalizedMatchId = normalizeMatchId(matchId);
    let match = await MatchModel.findOneAndUpdate(
      {
        matchId: normalizedMatchId,
        status: { $in: ["scheduled", "live", "paused"] }
      },
      {
        $set: {
          status: "paused",
          simulationPaused: true
        }
      },
      { new: true, runValidators: true }
    )
      .select("matchId status")
      .lean();

    if (!match) {
      const existingMatch = await MatchModel.findOne({
        matchId: normalizedMatchId
      })
        .select("status")
        .lean();
      if (!existingMatch) {
        throw new AppError(404, "Match not found");
      }
      if (existingMatch.status === "archived") {
        throw new AppError(409, "An archived match cannot be stopped");
      }
      throw new AppError(409, "A completed match cannot be stopped");
    }

    await simulationManager.stopSimulation({ matchId: normalizedMatchId });
    try {
      publishMatchState({
        matchId: normalizedMatchId,
        event: "status_changed",
        status: "paused"
      });
    } catch {
      // Non-fatal broadcast error
    }
    return { matchId: normalizedMatchId, status: "paused" };
  },

  async archiveMatch(matchId, adminUserId = null) {
    const normalizedMatchId = normalizeMatchId(matchId);
    const existing = await MatchModel.findOne({ matchId: normalizedMatchId })
      .select("matchId status")
      .lean();

    if (!existing) {
      throw new AppError(404, "Match not found");
    }
    if (existing.status === "archived") {
      throw new AppError(409, "Match is already archived");
    }
    if (existing.status === "live") {
      throw new AppError(
        409,
        "Stop the live simulation before archiving this match"
      );
    }

    const archivedAt = new Date();
    const archived = await MatchModel.findOneAndUpdate(
      {
        matchId: normalizedMatchId,
        status: { $in: ["scheduled", "paused", "completed"] }
      },
      {
        $set: {
          status: "archived",
          simulationPaused: true,
          archivedAt,
          ...(adminUserId ? { archivedBy: adminUserId } : {})
        }
      },
      { new: true, runValidators: true }
    )
      .select(matchProjection)
      .lean();

    if (!archived) {
      throw new AppError(
        409,
        "Match status changed; stop the live match before archiving"
      );
    }

    await simulationManager.stopSimulation({ matchId: normalizedMatchId });
    try {
      publishMatchState({
        matchId: normalizedMatchId,
        event: "status_changed",
        status: "archived"
      });
    } catch {
      // Non-fatal broadcast error
    }
    return toAdminMatchResponse(archived);
  },

  async declareInnings(matchId, adminUserId = null) {
    const normalizedMatchId = normalizeMatchId(matchId);
    const existing = await MatchModel.findOne({ matchId: normalizedMatchId })
      .select(matchProjection)
      .lean();

    if (!existing) {
      throw new AppError(404, "Match not found");
    }
    if (existing.format !== "Test") {
      throw new AppError(400, "Innings declarations are only supported for Test matches");
    }
    if (!["live", "paused"].includes(existing.status)) {
      throw new AppError(409, "Only a live or paused Test match innings can be declared");
    }

    const currentInnings = existing.currentInnings || 1;
    const declarations = Array.isArray(existing.testState?.declarations)
      ? existing.testState.declarations
      : [];
    if (declarations.some((d) => d && d.innings === currentInnings)) {
      throw new AppError(409, `Innings ${currentInnings} has already been declared`);
    }
    if (existing.simulationState?.inningsStatus === "completed") {
      throw new AppError(409, `Innings ${currentInnings} is already completed`);
    }

    // Stop active simulation before mutating innings state
    await simulationManager.stopSimulation({ matchId: normalizedMatchId });

    const { battingTeam } = getTeamsForInnings(existing, currentInnings);
    const declaration = {
      innings: currentInnings,
      team: battingTeam || existing.teamA,
      runs: existing.runs || 0,
      wickets: existing.wickets || 0,
      legalBalls: existing.legalBalls || 0,
      declaredAt: new Date(),
      ...(adminUserId ? { declaredBy: adminUserId } : {})
    };
    const nextDeclarations = [...declarations, declaration];

    // Load recorded balls to evaluate follow-on, innings defeat, or final result accurately
    const allBalls =
      (await BallModel.find({ matchId: normalizedMatchId })
        .select("innings over runs extras extrasType totalRuns isWicket wicketType isLegalDelivery")
        .lean()) || [];
    const summaries = computeInningsSummaries(allBalls);
    if (!summaries.some((s) => s.innings === currentInnings)) {
      summaries.push({
        innings: currentInnings,
        runs: existing.runs || 0,
        wickets: existing.wickets || 0,
        legalBalls: existing.legalBalls || 0,
        extras: 0
      });
    }

    const matchWithDeclaration = {
      ...existing,
      testState: {
        ...(existing.testState || {}),
        declarations: nextDeclarations
      }
    };

    // Settle pending predictions for the declared over only if it actually has persisted deliveries
    const declaredOverNumber = Math.floor((existing.legalBalls || 0) / 6) + 1;
    const hasBallsInDeclaredOver = allBalls.some(
      (b) => b.innings === currentInnings && b.over === declaredOverNumber - 1
    );
    if (hasBallsInDeclaredOver) {
      try {
        await scoreOver({
          matchId: normalizedMatchId,
          innings: currentInnings,
          over: declaredOverNumber,
          inningsComplete: true
        });
      } catch {
        // Non-fatal: predictions stay untouched if scoring fails
      }
    }

    let followOnUpdate = null;
    if (currentInnings === 2 && !existing.testState?.followOn?.decision) {
      const fo = evaluateFollowOnEligibility({
        match: matchWithDeclaration,
        inningsSummaries: summaries
      });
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
      }
    }

    // Determine whether match ends (innings 4 declared, or innings victory after innings 3)
    const candidateComplete =
      currentInnings >= 4
        ? computeMatchResult({
            match: { ...matchWithDeclaration, status: "completed" },
            inningsSummaries: summaries
          })
        : currentInnings === 3
        ? (() => {
            const res = computeMatchResult({
              match: { ...matchWithDeclaration, status: "completed" },
              inningsSummaries: summaries
            });
            return res && res.marginType === "innings_and_runs" ? res : null;
          })()
        : null;

    let updateSet;
    if (candidateComplete) {
      updateSet = {
        status: "completed",
        simulationPaused: true,
        "testState.declarations": nextDeclarations,
        "testState.completionReason": "result",
        "simulationState.inningsStatus": "completed",
        result: candidateComplete
      };
    } else {
      const nextInnings = currentInnings + 1;
      const followOnEnforced = existing.testState?.followOn?.enforced === true;
      const nextBowlers =
        followOnEnforced && (nextInnings === 2 || nextInnings === 3)
          ? getDefaultBowlersForInnings(2)
          : followOnEnforced
          ? getDefaultBowlersForInnings(1)
          : getDefaultBowlersForInnings(nextInnings);
      const oversLimit = existing.simulationState?.oversLimit || 90;
      const inningsLimit = existing.simulationState?.inningsLimit || 4;
      updateSet = {
        status: "paused",
        simulationPaused: true,
        currentInnings: nextInnings,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        "testState.declarations": nextDeclarations,
        ...(followOnUpdate ? { "testState.followOn": followOnUpdate } : {}),
        simulationState: {
          striker: DEFAULT_BATTERS[0],
          nonStriker: DEFAULT_BATTERS[1],
          nextBatterIndex: 2,
          currentBowler: nextBowlers[0],
          oversLimit,
          inningsLimit,
          inningsStatus: "not_started"
        }
      };
    }

    const updated = await MatchModel.findOneAndUpdate(
      {
        matchId: normalizedMatchId,
        status: { $in: ["live", "paused"] },
        currentInnings
      },
      { $set: updateSet },
      { new: true, runValidators: true }
    )
      .select(matchProjection)
      .lean();

    if (!updated) {
      throw new AppError(409, "Match state changed before declaration could be applied");
    }

    try {
      publishMatchState({
        matchId: normalizedMatchId,
        event: "innings_declared",
        status: updated.status,
        currentInnings,
        declaration
      });
      if (candidateComplete) {
        publishMatchState({
          matchId: normalizedMatchId,
          event: "match_completed",
          status: "completed",
          currentInnings: updated.currentInnings,
          result: candidateComplete
        });
        publishMatchState({
          matchId: normalizedMatchId,
          event: "result_available",
          status: "completed",
          currentInnings: updated.currentInnings,
          result: candidateComplete
        });
      } else {
        if (followOnUpdate) {
          publishMatchState({
            matchId: normalizedMatchId,
            event: "follow_on_available",
            status: updated.status,
            currentInnings: 2,
            followOn: followOnUpdate
          });
        }
        publishMatchState({
          matchId: normalizedMatchId,
          event: "innings_started",
          status: updated.status,
          currentInnings: updated.currentInnings,
          runs: 0,
          wickets: 0,
          legalBalls: 0
        });
      }
    } catch {
      // Non-fatal broadcast error
    }

    return toAdminMatchResponse(updated);
  },

  async decideFollowOn(matchId, { decision }, adminUserId = null) {
    const normalizedMatchId = normalizeMatchId(matchId);
    const existing = await MatchModel.findOne({ matchId: normalizedMatchId })
      .select(matchProjection)
      .lean();

    if (!existing) {
      throw new AppError(404, "Match not found");
    }
    if (existing.format !== "Test") {
      throw new AppError(400, "Follow-on rules only apply to Test matches");
    }
    if (!["live", "paused"].includes(existing.status)) {
      throw new AppError(409, "Follow-on decision is only allowed during an active Test match");
    }
    if (existing.testState?.followOn?.decision) {
      throw new AppError(409, "Follow-on decision has already been recorded for this match");
    }

    const currentInnings = existing.currentInnings || 1;
    const beforeInnings3Starts =
      (currentInnings === 2 && existing.simulationState?.inningsStatus === "completed") ||
      (currentInnings === 3 &&
        (existing.legalBalls || 0) === 0 &&
        (existing.runs || 0) === 0 &&
        (existing.wickets || 0) === 0);

    if (!beforeInnings3Starts) {
      throw new AppError(
        409,
        "Follow-on can only be decided after innings 2 ends and before innings 3 begins"
      );
    }

    const balls =
      (await BallModel.find({
        matchId: normalizedMatchId,
        innings: { $in: [1, 2] }
      })
        .select("innings runs extras extrasType totalRuns isWicket wicketType isLegalDelivery")
        .lean()) || [];
    const summaries = computeInningsSummaries(balls);
    const eligibility = evaluateFollowOnEligibility({
      match: existing,
      inningsSummaries: summaries
    });

    if (!eligibility.eligible) {
      throw new AppError(
        409,
        `Follow-on is not available (lead is ${eligibility.lead}, required threshold is ${eligibility.threshold})`
      );
    }

    const enforced = decision === "enforce";
    const followOn = {
      eligible: true,
      lead: eligibility.lead,
      threshold: eligibility.threshold,
      offeredTo: eligibility.offeredTo,
      battingSecondTeam: eligibility.battingSecondTeam,
      enforced,
      decision,
      decidedAt: new Date(),
      ...(adminUserId ? { decidedBy: adminUserId } : {})
    };

    const nextBowlers = enforced
      ? getDefaultBowlersForInnings(2)
      : getDefaultBowlersForInnings(3);

    const updateSet = {
      "testState.followOn": followOn,
      ...(currentInnings === 3
        ? { "simulationState.currentBowler": nextBowlers[0] }
        : {})
    };

    const updated = await MatchModel.findOneAndUpdate(
      {
        matchId: normalizedMatchId,
        status: { $in: ["live", "paused"] },
        "testState.followOn.decision": { $in: [null, undefined] }
      },
      { $set: updateSet },
      { new: true, runValidators: true }
    )
      .select(matchProjection)
      .lean();

    if (!updated) {
      throw new AppError(409, "Follow-on decision could not be recorded");
    }

    try {
      publishMatchState({
        matchId: normalizedMatchId,
        event: "follow_on_decided",
        status: updated.status,
        currentInnings: updated.currentInnings,
        followOn
      });
    } catch {
      // Non-fatal broadcast error
    }

    return toAdminMatchResponse(updated);
  },

  async completeMatch(matchId, { reason }) {
    const normalizedMatchId = normalizeMatchId(matchId);
    const existing = await MatchModel.findOne({ matchId: normalizedMatchId })
      .select(matchProjection)
      .lean();

    if (!existing) {
      throw new AppError(404, "Match not found");
    }
    if (existing.status === "completed") {
      throw new AppError(409, "Match is already completed");
    }
    if (existing.status === "archived") {
      throw new AppError(409, "An archived match cannot be completed");
    }
    if (reason === "duration_expired" && existing.format !== "Test") {
      throw new AppError(400, "duration_expired completion only applies to Test matches");
    }

    await simulationManager.stopSimulation({ matchId: normalizedMatchId });

    const allBalls =
      (await BallModel.find({ matchId: normalizedMatchId })
        .select("innings runs extras extrasType totalRuns isWicket wicketType isLegalDelivery")
        .lean()) || [];
    const summaries = computeInningsSummaries(allBalls);

    const matchForResult = {
      ...existing,
      status: "completed",
      testState: {
        ...(existing.testState || {}),
        completionReason: reason
      }
    };
    const result = computeMatchResult({
      match: matchForResult,
      inningsSummaries: summaries
    });

    if (!result) {
      throw new AppError(
        409,
        "Cannot compute an authoritative result from the current match state"
      );
    }

    const updated = await MatchModel.findOneAndUpdate(
      {
        matchId: normalizedMatchId,
        status: { $in: ["scheduled", "live", "paused"] }
      },
      {
        $set: {
          status: "completed",
          simulationPaused: true,
          "simulationState.inningsStatus": "completed",
          "testState.completionReason": reason,
          result
        }
      },
      { new: true, runValidators: true }
    )
      .select(matchProjection)
      .lean();

    if (!updated) {
      throw new AppError(409, "Match status changed before completion could be applied");
    }

    try {
      publishMatchState({
        matchId: normalizedMatchId,
        event: "match_completed",
        status: "completed",
        currentInnings: updated.currentInnings,
        runs: updated.runs,
        wickets: updated.wickets,
        legalBalls: updated.legalBalls,
        result
      });
      publishMatchState({
        matchId: normalizedMatchId,
        event: "result_available",
        status: "completed",
        currentInnings: updated.currentInnings,
        result
      });
    } catch {
      // Non-fatal broadcast error
    }

    return toAdminMatchResponse(updated);
  }
});

const adminMatchService = createAdminMatchService();

export const createMatch = adminMatchService.createMatch;
export const listAdminMatches = adminMatchService.listMatches;
export const updateMatch = adminMatchService.updateMatch;
export const startMatchSimulation =
  adminMatchService.startMatchSimulation;
export const stopMatchSimulation =
  adminMatchService.stopMatchSimulation;
export const archiveMatch = adminMatchService.archiveMatch;
export const recordMatchToss = adminMatchService.recordToss;
export const declareMatchInnings = adminMatchService.declareInnings;
export const decideMatchFollowOn = adminMatchService.decideFollowOn;
export const completeMatchByAdmin = adminMatchService.completeMatch;
