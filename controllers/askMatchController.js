import { askMatchDetailed } from "../services/ai/askMatchService.js";
import { successResponse } from "../utils/apiResponse.js";

export const askMatch = async (req, res) => {
  const { answer, analysis } = await askMatchDetailed({
    matchId: req.params.id,
    question: req.validatedBody.question,
    previousQuestion: req.validatedBody.previousQuestion
  });
  return res.status(200).json(successResponse({ answer, analysis }));
};

export default askMatch;
