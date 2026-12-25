import { getRecentCommentary } from "../services/ai/commentaryService.js";
import { successResponse } from "../utils/apiResponse.js";

export const listCommentary = async (req, res) => {
  const result = await getRecentCommentary({
    matchId: req.params.id,
    limit: req.query.limit,
    before: req.query.before
  });

  return res.status(200).json(successResponse(result));
};
