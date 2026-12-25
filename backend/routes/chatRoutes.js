import { Router } from "express";
import {
  getChatHistory,
  sendChatMessage
} from "../controllers/chatController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import chatFanMiddleware from "../middleware/chatFanMiddleware.js";
import chatRateLimiter from "../middleware/chatRateLimiter.js";
import validateChatMessage from "../validators/chatValidator.js";

const router = Router({ mergeParams: true });

router.get("/", getChatHistory);
router.post(
  "/",
  authMiddleware,
  chatFanMiddleware,
  validateChatMessage,
  chatRateLimiter,
  sendChatMessage
);

export default router;