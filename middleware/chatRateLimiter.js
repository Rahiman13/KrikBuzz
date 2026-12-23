import { errorResponse } from "../utils/apiResponse.js";
import {
  CHAT_RATE_WINDOW_MS,
  consumeChatMessageSlot
} from "../services/chatRateLimitService.js";

export const createChatRateLimiter = (
  consumeSlot = consumeChatMessageSlot
) => async (req, res, next) => {
  try {
    const allowed = await consumeSlot(req.user.id);
    if (!allowed) {
      res.set(
        "Retry-After",
        String(Math.ceil(CHAT_RATE_WINDOW_MS / 1000))
      );
      return res
        .status(429)
        .json(errorResponse("Too many chat messages. Please try again later."));
    }

    return next();
  } catch (error) {
    return next(error);
  }
};

export default createChatRateLimiter();
