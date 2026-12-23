import mongoose from "mongoose";
import ChatMessage from "../models/ChatMessage.js";
import Match from "../models/Match.js";
import User from "../models/User.js";
import { moderateChatMessage } from "./ai/moderationService.js";
import AppError from "../utils/AppError.js";
import { publishChatMessageEvent } from "../websocket/eventBroadcaster.js";

const normalizeMatchId = (matchId) => {
  if (
    typeof matchId !== "string" ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(matchId.trim())
  ) {
    throw new AppError(400, "A valid match ID is required");
  }

  return matchId.trim().toLowerCase();
};

const toChatMessageResponse = (message, user) => ({
  id: message._id.toString(),
  matchId: message.matchId,
  user: { name: user.name },
  text: message.text,
  createdAt: message.createdAt
});

const parseHistoryLimit = (limit) => {
  if (limit === undefined) {
    return 20;
  }
  if (typeof limit !== "string" || !/^[1-9]\d*$/.test(limit)) {
    throw new AppError(400, "limit must be a positive integer");
  }

  const parsed = Number(limit);
  if (!Number.isSafeInteger(parsed) || parsed > 100) {
    throw new AppError(400, "limit must be between 1 and 100");
  }

  return parsed;
};

export const createChatService = ({
  moderate = moderateChatMessage,
  onChatMessageReady = publishChatMessageEvent,
  logError = (error) =>
    console.error(`Chat broadcast failed (${error.name || "Error"})`)
} = {}) => ({
  async sendChatMessage({ matchId, user, text }) {
    const normalizedMatchId = normalizeMatchId(matchId);
    const matchExists = await Match.exists({
      matchId: normalizedMatchId
    });

    if (!matchExists) {
      throw new AppError(404, "Match not found");
    }

    const decision = await moderate(text);
    if (
      !decision ||
      typeof decision.allowed !== "boolean" ||
      (decision.allowed && decision.reason !== null) ||
      (!decision.allowed &&
        (typeof decision.reason !== "string" ||
          !decision.reason.trim() ||
          decision.reason.trim().length > 160))
    ) {
      throw new AppError(503, "Chat moderation is temporarily unavailable.");
    }

    if (!decision.allowed) {
      throw new AppError(422, "Your message was blocked by moderation.");
    }

    const savedMessage = await ChatMessage.create({
      matchId: normalizedMatchId,
      userId: user.id,
      text,
      moderationStatus: "approved"
    });

    const response = toChatMessageResponse(savedMessage, user);
    try {
      onChatMessageReady(response);
    } catch (error) {
      logError(error);
    }
    return response;
  },

  async listRecentChatMessages({ matchId, limit, before }) {
    const normalizedMatchId = normalizeMatchId(matchId);
    const pageSize = parseHistoryLimit(limit);
    const matchExists = await Match.exists({
      matchId: normalizedMatchId
    });

    if (!matchExists) {
      throw new AppError(404, "Match not found");
    }

    const filter = {
      matchId: normalizedMatchId,
      moderationStatus: "approved"
    };

    if (before !== undefined) {
      if (
        typeof before !== "string" ||
        !mongoose.isObjectIdOrHexString(before)
      ) {
        throw new AppError(400, "before must be a chat message ID");
      }

      const cursor = await ChatMessage.findOne({
        _id: before,
        matchId: normalizedMatchId,
        moderationStatus: "approved"
      })
        .select("_id createdAt")
        .lean();

      if (!cursor) {
        throw new AppError(400, "before must reference an approved message");
      }

      filter.$or = [
        { createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: cursor._id } }
      ];
    }

    const fetchedMessages = await ChatMessage.find(filter)
      .select("_id matchId userId text createdAt")
      .sort({ createdAt: -1, _id: -1 })
      .limit(pageSize + 1)
      .lean();
    const hasMore = fetchedMessages.length > pageSize;
    const page = fetchedMessages.slice(0, pageSize).reverse();
    const userIds = [...new Set(page.map((message) => message.userId.toString()))];
    const users = userIds.length
      ? await User.find({ _id: { $in: userIds } })
          .select("_id name")
          .lean()
      : [];
    const usersById = new Map(
      users.map((user) => [user._id.toString(), user])
    );

    return {
      messages: page.map((message) => {
        const user = usersById.get(message.userId.toString());
        return {
          id: message._id.toString(),
          matchId: message.matchId,
          user: { name: user?.name || "Former user" },
          text: message.text,
          createdAt: message.createdAt
        };
      }),
      nextCursor: hasMore ? page[0]._id.toString() : null
    };
  }
});

const chatService = createChatService();

export const sendChatMessage = chatService.sendChatMessage;
export const listRecentChatMessages = chatService.listRecentChatMessages;