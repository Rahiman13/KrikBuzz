import { askMatchQuestion } from "../services/ai/askMatchService.js";
import { successResponse } from "../utils/apiResponse.js";

export const askMatch = async (req, res) => {
  const answer = await askMatchQuestion({
    matchId: req.params.id,
    question: req.validatedBody.question
  });
  return res.status(200).json(successResponse({ answer }));
};

export default askMatch;
