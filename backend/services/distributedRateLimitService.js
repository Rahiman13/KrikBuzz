import { createHash } from "node:crypto";

let configuredStore;

export class RateLimitStoreUnavailableError extends Error {
  constructor() {
    super("Distributed rate limiting is unavailable");
    this.name = "RateLimitStoreUnavailableError";
  }
}

export const configureDistributedRateLimitStore = (store) => {
  if (
    store !== null &&
    store !== undefined &&
    typeof store.consumeRateLimit !== "function"
  ) {
    throw new TypeError("Rate-limit store must provide consumeRateLimit");
  }
  configuredStore = store || undefined;
};

export const getDistributedRateLimitStatus = () => ({
  configured: Boolean(configuredStore),
  ready: Boolean(configuredStore && configuredStore.isReady === true)
});

export const createDistributedRateLimitConsumer = (
  getStore = () => configuredStore
) =>
  async ({ scope, identity, limit, windowMs } = {}) => {
    if (
      typeof scope !== "string" ||
      !/^[a-z0-9][a-z0-9-]{0,63}$/.test(scope) ||
      typeof identity !== "string" ||
      !identity.trim() ||
      identity.length > 512 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      !Number.isSafeInteger(windowMs) ||
      windowMs < 1
    ) {
      throw new TypeError("Invalid distributed rate-limit request");
    }

    const store = getStore();
    if (
      !store ||
      store.isReady !== true ||
      typeof store.consumeRateLimit !== "function"
    ) {
      throw new RateLimitStoreUnavailableError();
    }

    const identityHash = createHash("sha256")
      .update(identity.trim())
      .digest("hex");
    const key = `krikbuzz:rate-limit:v1:${scope}:${identityHash}`;

    let result;
    try {
      result = await store.consumeRateLimit({ key, windowMs });
    } catch {
      throw new RateLimitStoreUnavailableError();
    }
    if (
      !result ||
      !Number.isSafeInteger(result.count) ||
      result.count < 1 ||
      !Number.isSafeInteger(result.ttlMs) ||
      result.ttlMs < 0
    ) {
      throw new RateLimitStoreUnavailableError();
    }

    return {
      allowed: result.count <= limit,
      remaining: Math.max(0, limit - result.count),
      retryAfterMs: result.ttlMs
    };
  };

export const consumeDistributedRateLimit =
  createDistributedRateLimitConsumer();
