import dotenv from "dotenv";

dotenv.config();

const configuredAiProvider = (process.env.AI_PROVIDER || "openai")
  .trim()
  .toLowerCase();
const configuredAiBaseUrl = process.env.AI_BASE_URL?.trim();
const isOpenAiDefaultBase =
  configuredAiBaseUrl?.replace(/\/+$/, "") === "https://api.openai.com/v1";
const defaultAiBaseUrl =
  configuredAiProvider === "gemini"
    ? "https://generativelanguage.googleapis.com/v1beta"
    : "https://api.openai.com/v1";
const aiBaseUrl =
  !configuredAiBaseUrl ||
  (configuredAiProvider === "gemini" && isOpenAiDefaultBase)
    ? defaultAiBaseUrl
    : configuredAiBaseUrl;

export const parseTrustProxySetting = (rawValue) => {
  if (rawValue === undefined || rawValue === null) {
    return false;
  }
  const normalized = String(rawValue).trim().toLowerCase();
  if (!normalized || normalized === "false" || normalized === "0") {
    return false;
  }
  if (/^[1-9]\d*$/.test(normalized)) {
    const hops = Number(normalized);
    if (Number.isSafeInteger(hops) && hops <= 10) {
      return hops;
    }
  }
  throw new Error(
    "TRUST_PROXY must be false/0 or a positive integer hop count between 1 and 10"
  );
};

export const env = {
  PORT: Number(process.env.PORT || 5000),
  NODE_ENV: process.env.NODE_ENV || "development",
  TRUST_PROXY: process.env.TRUST_PROXY?.trim() || "false",
  MONGODB_URI: process.env.MONGODB_URI,
  JWT_SECRET: process.env.JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "7d",
  CLIENT_URL: process.env.CLIENT_URL || "http://localhost:5173",
  REDIS_URL: process.env.REDIS_URL?.trim() || "",
  AI_PROVIDER: configuredAiProvider,
  AI_API_KEY: process.env.AI_API_KEY,
  AI_BASE_URL: aiBaseUrl,
  AI_MODEL:
    process.env.AI_MODEL ||
    (configuredAiProvider === "gemini" ? "gemini-2.5-flash" : "gpt-4o-mini"),
  AI_MODERATION_TIMEOUT_MS: Number(
    process.env.AI_MODERATION_TIMEOUT_MS || 5000
  ),
  AI_ASK_MATCH_TIMEOUT_MS: Number(
    process.env.AI_ASK_MATCH_TIMEOUT_MS || 10000
  ),
  AI_COMMENTARY_TIMEOUT_MS: Number(
    process.env.AI_COMMENTARY_TIMEOUT_MS || 10000
  ),
  COMMENTARY_MAX_ATTEMPTS: Number(
    process.env.COMMENTARY_MAX_ATTEMPTS || 3
  ),
  COMMENTARY_RETRY_DELAY_MS: Number(
    process.env.COMMENTARY_RETRY_DELAY_MS || 1000
  ),
  COMMENTARY_LEASE_MS: Number(process.env.COMMENTARY_LEASE_MS || 30000),
  COMMENTARY_POLL_INTERVAL_MS: Number(
    process.env.COMMENTARY_POLL_INTERVAL_MS || 1000
  )
};

const jwtExpiryPattern = /^[1-9]\d*(?:ms|s|m|h|d|w|y)$/i;

export const validateJwtConfiguration = (secret, expiresIn) => {
  if (typeof secret !== "string" || Buffer.byteLength(secret.trim(), "utf8") < 32) {
    throw new Error("JWT_SECRET must be a non-empty value of at least 32 bytes");
  }

  if (typeof expiresIn !== "string" || !jwtExpiryPattern.test(expiresIn.trim())) {
    throw new Error(
      "JWT_EXPIRES_IN must be a positive duration such as 30m, 7d, or 1y"
    );
  }
};

export const validateEnv = () => {
  if (!["openai", "gemini"].includes(env.AI_PROVIDER)) {
    throw new Error("AI_PROVIDER must be either openai or gemini");
  }

  if (env.REDIS_URL) {
    let redisUrl;
    try {
      redisUrl = new URL(env.REDIS_URL);
    } catch {
      throw new Error("REDIS_URL must be a valid redis:// or rediss:// URL");
    }
    if (
      !["redis:", "rediss:"].includes(redisUrl.protocol) ||
      !redisUrl.hostname
    ) {
      throw new Error("REDIS_URL must be a valid redis:// or rediss:// URL");
    }
  }

  const missingVariables = ["MONGODB_URI"].filter(
    (name) => !process.env[name]?.trim()
  );

  if (missingVariables.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missingVariables.join(", ")}`
    );
  }

  validateJwtConfiguration(env.JWT_SECRET, env.JWT_EXPIRES_IN);

  if (!Number.isInteger(env.PORT) || env.PORT < 1 || env.PORT > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }

  parseTrustProxySetting(env.TRUST_PROXY);

  if (
    !Number.isSafeInteger(env.AI_MODERATION_TIMEOUT_MS) ||
    env.AI_MODERATION_TIMEOUT_MS < 1
  ) {
    throw new Error("AI_MODERATION_TIMEOUT_MS must be a positive integer");
  }
  if (
    !Number.isSafeInteger(env.AI_ASK_MATCH_TIMEOUT_MS) ||
    env.AI_ASK_MATCH_TIMEOUT_MS < 1
  ) {
    throw new Error("AI_ASK_MATCH_TIMEOUT_MS must be a positive integer");
  }
  if (
    !Number.isSafeInteger(env.AI_COMMENTARY_TIMEOUT_MS) ||
    env.AI_COMMENTARY_TIMEOUT_MS < 1
  ) {
    throw new Error("AI_COMMENTARY_TIMEOUT_MS must be a positive integer");
  }
  if (
    !Number.isSafeInteger(env.COMMENTARY_MAX_ATTEMPTS) ||
    env.COMMENTARY_MAX_ATTEMPTS < 1
  ) {
    throw new Error("COMMENTARY_MAX_ATTEMPTS must be a positive integer");
  }
  if (
    !Number.isSafeInteger(env.COMMENTARY_RETRY_DELAY_MS) ||
    env.COMMENTARY_RETRY_DELAY_MS < 0
  ) {
    throw new Error("COMMENTARY_RETRY_DELAY_MS must be a non-negative integer");
  }
  if (
    !Number.isSafeInteger(env.COMMENTARY_LEASE_MS) ||
    env.COMMENTARY_LEASE_MS < 1
  ) {
    throw new Error("COMMENTARY_LEASE_MS must be a positive integer");
  }
  if (env.COMMENTARY_LEASE_MS <= env.AI_COMMENTARY_TIMEOUT_MS) {
    throw new Error(
      "COMMENTARY_LEASE_MS must be longer than AI_COMMENTARY_TIMEOUT_MS"
    );
  }
  if (
    !Number.isSafeInteger(env.COMMENTARY_POLL_INTERVAL_MS) ||
    env.COMMENTARY_POLL_INTERVAL_MS < 1
  ) {
    throw new Error("COMMENTARY_POLL_INTERVAL_MS must be a positive integer");
  }
};
