import {
  listRecentChatMessages,
  sendChatMessage as createChatMessage
} from "../services/chatService.js";
import { successResponse } from "../utils/apiResponse.js";

export const sendChatMessage = async (req, res) => {
  const chatMessage = await createChatMessage({
    matchId: req.params.id,
    user: req.user,
    text: req.validatedBody.text
  });

  return res
    .status(201)
    .json(successResponse({ chatMessage }, "Chat message sent"));
};

export const getChatHistory = async (req, res) => {
  const history = await listRecentChatMessages({
    matchId: req.params.id,
    limit: req.query.limit,
    before: req.query.before
  });

  return res.status(200).json(successResponse(history));
};