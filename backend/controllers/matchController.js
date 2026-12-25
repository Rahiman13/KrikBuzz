import {
  getAllMatches,
  getMatchBalls,
  getMatchById
} from "../services/matchService.js";

export const listMatches = async (req, res) => {
  const matches = await getAllMatches();
  res.status(200).json({ matches });
};

export const getMatch = async (req, res) => {
  const match = await getMatchById(req.params.id);
  res.status(200).json({ match });
};

export const listMatchBalls = async (req, res) => {
  const balls = await getMatchBalls(req.params.id, req.query.since);
  res.status(200).json({ balls });
};