import mongoose from "mongoose";

const chatMessageSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 64,
      match: /^[a-z0-9][a-z0-9_-]*$/
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    text: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500
    },
    moderationStatus: {
      type: String,
      enum: ["approved", "blocked"],
      required: true,
      default: "approved"
    }
  },
  { timestamps: true }
);

chatMessageSchema.index(
  { matchId: 1, moderationStatus: 1, createdAt: -1, _id: -1 },
  { name: "approved_chat_history" }
);

const ChatMessage = mongoose.model("ChatMessage", chatMessageSchema);

export default ChatMessage;
