import { submitPrediction as createPrediction } from "../services/predictionService.js";
import { successResponse } from "../utils/apiResponse.js";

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