import {
  archiveMatch as archiveMatchRecord,
  completeMatchByAdmin,
  createMatch as createMatchRecord,
  decideMatchFollowOn,
  declareMatchInnings,
  listAdminMatches,
  recordMatchToss,
  startMatchSimulation,
  stopMatchSimulation,
  updateMatch as updateMatchRecord
} from "../services/adminMatchService.js";
import { successResponse } from "../utils/apiResponse.js";

export const createMatch = async (req, res) => {
  const match = await createMatchRecord(req.validatedBody);
  return res
    .status(201)
    .json(successResponse({ match }, "Match created"));
};

export const listMatches = async (req, res) => {
  const result = await listAdminMatches({
    page: req.query.page,
    limit: req.query.limit,
    includeArchived: req.query.includeArchived
  });
  return res.status(200).json(successResponse(result));
};

export const updateMatch = async (req, res) => {
  const match = await updateMatchRecord(
    req.params.id,
    req.validatedBody
  );
  return res
    .status(200)
    .json(successResponse({ match }, "Match updated"));
};

export const startSimulation = async (req, res) => {
  const result = await startMatchSimulation(req.params.id);
  const statusCode =
    ["starting", "waiting"].includes(result.simulationStatus) ? 202 : 200;
  return res
    .status(statusCode)
    .json(successResponse(result, "Match simulation start requested"));
};

export const stopSimulation = async (req, res) => {
  const result = await stopMatchSimulation(req.params.id);
  return res
    .status(200)
    .json(successResponse(result, "Match simulation stopped"));
};

export const archiveMatch = async (req, res) => {
  const match = await archiveMatchRecord(req.params.id, req.user?.id);
  return res
    .status(200)
    .json(
      successResponse(
        { match },
        "Match archived. Associated history and prediction records were retained."
      )
    );
};

export const recordToss = async (req, res) => {
  const match = await recordMatchToss(req.params.id, req.validatedBody);
  return res
    .status(200)
    .json(successResponse({ match }, "Toss recorded"));
};

export const declareInnings = async (req, res) => {
  const match = await declareMatchInnings(req.params.id, req.user?.id);
  return res
    .status(200)
    .json(successResponse({ match }, "Innings declared"));
};

export const followOnDecision = async (req, res) => {
  const match = await decideMatchFollowOn(
    req.params.id,
    req.validatedBody,
    req.user?.id
  );
  return res
    .status(200)
    .json(successResponse({ match }, "Follow-on decision recorded"));
};

export const completeMatch = async (req, res) => {
  const match = await completeMatchByAdmin(req.params.id, req.validatedBody);
  return res
    .status(200)
    .json(successResponse({ match }, "Match completed"));
};
