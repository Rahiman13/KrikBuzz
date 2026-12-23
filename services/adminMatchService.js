import Match from "../models/Match.js";
import {
  getSimulationStatus,
  startSimulation,
  stopSimulation
} from "../simulator/simulationManager.js";
import AppError from "../utils/AppError.js";

const matchProjection =
  "matchId title teamA teamB venue format metadata status currentInnings runs wickets legalBalls lastBallSeq simulationPaused createdAt updatedAt";

const normalizeMatchId = (matchId) => {
  if (
    typeof matchId !== "string" ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(matchId.trim())
  ) {
    throw new AppError(400, "A valid match ID is required");
  }
  return matchId.trim().toLowerCase();
};

const toAdminMatchResponse = (match) => ({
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
  lastBallSeq: match.lastBallSeq,
  createdAt: match.createdAt,
  updatedAt: match.updatedAt
});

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
  simulationManager = {
    startSimulation,
    stopSimulation,
    getSimulationStatus
  }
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

  async listMatches({ page, limit } = {}) {
    const currentPage = parsePaginationValue(page, "page", 1, 1000000);
    const pageSize = parsePaginationValue(limit, "limit", 20, 100);
    const [matches, total] = await Promise.all([
      MatchModel.find({})
        .select(matchProjection)
        .sort({ createdAt: -1, matchId: 1 })
        .skip((currentPage - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      MatchModel.countDocuments({})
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

  async startMatchSimulation(matchId) {
    const normalizedMatchId = normalizeMatchId(matchId);
    let match = await MatchModel.findOne({ matchId: normalizedMatchId })
      .select("status simulationPaused")
      .lean();

    if (!match) {
      throw new AppError(404, "Match not found");
    }
    if (match.status === "completed") {
      throw new AppError(409, "A completed match cannot be simulated");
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
      throw new AppError(409, "A completed match cannot be stopped");
    }

    await simulationManager.stopSimulation({ matchId: normalizedMatchId });
    return { matchId: normalizedMatchId, status: "paused" };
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
