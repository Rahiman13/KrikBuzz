import {
  getUserMatchPredictions,
  submitPrediction as createPrediction
} from "../services/predictionService.js";
import { successResponse } from "../utils/apiResponse.js";

export const listUserPredictions = async (req, res) => {
  const predictions = await getUserMatchPredictions({
    userId: req.user.id,
    matchId: req.params.id
  });

  res.status(200).json(successResponse({ predictions }));
};

export const submitPrediction = async (req, res) => {
  const prediction = await createPrediction({
    userId: req.user.id,
    matchId: req.params.id,
    ...req.validatedBody
  });

  res
    .status(201)
    .json(successResponse({ prediction }, "Prediction submitted"));
};