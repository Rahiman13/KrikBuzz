import { createRateLimiter } from "./rateLimiter.js";

const askMatchRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  limit: 10,
  scope: "ask-match",
  keyGenerator: (req) => req.user.id,
  message: "Too many Ask Match requests. Please try again later."
});

export default askMatchRateLimiter;
