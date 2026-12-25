import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import { consumeDistributedRateLimit } from "../services/distributedRateLimitService.js";
import { errorResponse } from "../utils/apiResponse.js";

const defaultWindowMs = 15 * 60 * 1000;
const defaultRequestLimit = 100;
const authenticationRequestLimit = 10;

const retryAfterSeconds = (milliseconds) =>
  Math.max(1, Math.ceil(milliseconds / 1000));

const sendUnavailable = (res) =>
  res
    .status(503)
    .json(errorResponse("Rate limiting service temporarily unavailable"));

export const createRateLimiter = ({
  windowMs = defaultWindowMs,
  limit = defaultRequestLimit,
  message = "Too many requests. Please try again later.",
  keyGenerator,
  scope = "general",
  consume = consumeDistributedRateLimit,
  redisConfigured = () => Boolean(env.REDIS_URL),
  nodeEnvironment = () => env.NODE_ENV
} = {}) => {
  const processLocalLimiter = rateLimit({
    windowMs,
    limit,
    ...(keyGenerator ? { keyGenerator } : {}),
    standardHeaders: true,
    legacyHeaders: false,
    handler(req, res) {
      const resetTime = req.rateLimit?.resetTime;
      const milliseconds =
        resetTime instanceof Date
          ? resetTime.getTime() - Date.now()
          : windowMs;
      res.set("Retry-After", String(retryAfterSeconds(milliseconds)));
      res.status(429).json(errorResponse(message));
    }
  });
  return async (req, res, next) => {
    if (!redisConfigured()) {
      if (!["development", "test"].includes(nodeEnvironment())) {
        return sendUnavailable(res);
      }
      return processLocalLimiter(req, res, next);
    }

    const identity = keyGenerator ? keyGenerator(req) : ipKeyGenerator(req.ip);
    if (typeof identity !== "string" || !identity.trim()) {
      return sendUnavailable(res);
    }

    try {
      const result = await consume({
        scope,
        identity,
        limit,
        windowMs
      });
      const retrySeconds = retryAfterSeconds(result.retryAfterMs);
      res.set("RateLimit-Limit", String(limit));
      res.set("RateLimit-Remaining", String(result.remaining));
      res.set("RateLimit-Reset", String(retrySeconds));
      if (!result.allowed) {
        res.set("Retry-After", String(retrySeconds));
        return res.status(429).json(errorResponse(message));
      }
      return next();
    } catch {
      return sendUnavailable(res);
    }
  };
};

export const signupRateLimiter = createRateLimiter({
  limit: authenticationRequestLimit,
  scope: "auth-signup",
  message: "Too many signup attempts. Please try again later."
});

export const loginRateLimiter = createRateLimiter({
  limit: authenticationRequestLimit,
  scope: "auth-login",
  message: "Too many login attempts. Please try again later."
});