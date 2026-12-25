import ChatRateLimit from "../models/ChatRateLimit.js";

export const CHAT_RATE_LIMIT = 5;
export const CHAT_RATE_WINDOW_MS = 10_000;

const recentTimestampsExpression = (cutoff) => ({
  $filter: {
    input: { $ifNull: ["$timestamps", []] },
    as: "timestamp",
    cond: { $gt: ["$$timestamp", cutoff] }
  }
});

export const consumeChatMessageSlot = async (
  userId,
  now = new Date()
) => {
  if (!userId || !(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError("A valid user ID and timestamp are required");
  }

  try {
    await ChatRateLimit.updateOne(
      { _id: userId },
      {
        $setOnInsert: {
          timestamps: [],
          createdAt: now,
          updatedAt: now
        }
      },
      { upsert: true, timestamps: false }
    );
  } catch (error) {
    if (error.code !== 11000) {
      throw error;
    }
  }

  const cutoff = new Date(now.getTime() - CHAT_RATE_WINDOW_MS);
  const recentTimestamps = recentTimestampsExpression(cutoff);
  const updatedLimit = await ChatRateLimit.findOneAndUpdate(
    {
      _id: userId,
      $expr: {
        $lt: [{ $size: recentTimestamps }, CHAT_RATE_LIMIT]
      }
    },
    [
      {
        $set: {
          timestamps: {
            $concatArrays: [recentTimestamps, [{ $literal: now }]]
          },
          updatedAt: { $literal: now }
        }
      }
    ],
    {
      returnDocument: "after",
      timestamps: false,
      updatePipeline: true
    }
  )
    .select("_id")
    .lean();

  return Boolean(updatedLimit);
};
