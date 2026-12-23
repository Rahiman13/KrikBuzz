import mongoose from "mongoose";

const chatRateLimitSchema = new mongoose.Schema(
  {
    _id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    timestamps: {
      type: [Date],
      default: []
    }
  },
  { timestamps: true }
);

chatRateLimitSchema.index(
  { updatedAt: 1 },
  { expireAfterSeconds: 3600, name: "chat_rate_limit_expiry" }
);

const ChatRateLimit = mongoose.model("ChatRateLimit", chatRateLimitSchema);

export default ChatRateLimit;
