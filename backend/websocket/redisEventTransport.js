import { createHash, randomUUID } from "node:crypto";
import { createClient } from "redis";
import { connectionManager } from "./connectionManager.js";

export const REDIS_EVENT_CHANNEL = "krikbuzz:events:v1";

const MAX_PENDING_EVENTS = 10000;
const MAX_PENDING_EVENT_BYTES = 32 * 1024 * 1024;
const MAX_RECENT_EVENT_KEYS = 20000;
const MAX_EVENT_BYTES = 256 * 1024;
const DEFAULT_CONNECT_TIMEOUT_MS = 10000;
const DEFAULT_CLOSE_FLUSH_TIMEOUT_MS = 5000;
const RATE_LIMIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return { count, redis.call('PTTL', KEYS[1]) }
`;

const isValidMatchId = (matchId) =>
  typeof matchId === "string" &&
  /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(matchId);

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isTimestamp = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

const VALID_MATCH_STATE_EVENTS = new Set([
  "over_completed",
  "innings_completed",
  "innings_declared",
  "innings_break",
  "follow_on_available",
  "follow_on_decided",
  "innings_started",
  "target_updated",
  "status_changed",
  "match_completed",
  "result_available"
]);

const isValidEvent = (event) => {
  if (!event || typeof event !== "object" || !isValidMatchId(event.matchId)) {
    return false;
  }

  if (event.type === "ball") {
    const data = event.data;
    return (
      Number.isSafeInteger(event.seq) &&
      event.seq > 0 &&
      isRecord(data) &&
      Number.isSafeInteger(data.innings) &&
      data.innings > 0 &&
      Number.isSafeInteger(data.over) &&
      data.over >= 0 &&
      Number.isSafeInteger(data.ball) &&
      data.ball > 0 &&
      typeof data.batsman === "string" &&
      typeof data.bowler === "string" &&
      Number.isSafeInteger(data.runs) &&
      data.runs >= 0 &&
      Number.isSafeInteger(data.extras) &&
      data.extras >= 0 &&
      Number.isSafeInteger(data.totalRuns) &&
      data.totalRuns >= 0 &&
      typeof data.isWicket === "boolean" &&
      typeof data.isLegalDelivery === "boolean" &&
      (data.extrasType === null ||
        ["wide", "no-ball", "bye", "leg-bye"].includes(data.extrasType)) &&
      (data.wicketType === null || typeof data.wicketType === "string")
    );
  }
  if (event.type === "chat") {
    const data = event.data;
    return (
      isRecord(data) &&
      typeof data.messageId === "string" &&
      Boolean(data.messageId) &&
      isRecord(data.user) &&
      typeof data.user.name === "string" &&
      Boolean(data.user.name.trim()) &&
      typeof data.text === "string" &&
      Boolean(data.text.trim()) &&
      data.text.length <= 500 &&
      isTimestamp(data.createdAt)
    );
  }
  if (event.type === "leaderboard") {
    return (
      Array.isArray(event.data) &&
      event.data.every(
        (entry) =>
          Number.isSafeInteger(entry?.rank) &&
          entry.rank > 0 &&
          isRecord(entry.user) &&
          typeof entry.user.name === "string" &&
          Number.isSafeInteger(entry.totalPoints) &&
          Number.isSafeInteger(entry.predictionsCount) &&
          entry.predictionsCount >= 0
      )
    );
  }
  if (event.type === "commentary") {
    const data = event.data;
    return (
      Number.isSafeInteger(event.ballSeq) &&
      event.ballSeq > 0 &&
      isRecord(data) &&
      data.ballSeq === event.ballSeq &&
      Number.isSafeInteger(data.innings) &&
      data.innings > 0 &&
      Number.isSafeInteger(data.over) &&
      data.over > 0 &&
      Number.isSafeInteger(data.ball) &&
      data.ball > 0 &&
      typeof data.text === "string" &&
      Boolean(data.text.trim()) &&
      data.text.length <= 280 &&
      (data.createdAt === undefined || isTimestamp(data.createdAt))
    );
  }
  if (event.type === "match_state") {
    const data = event.data;
    return (
      isRecord(data) &&
      typeof data.event === "string" &&
      VALID_MATCH_STATE_EVENTS.has(data.event) &&
      (data.timestamp === undefined || isTimestamp(data.timestamp))
    );
  }
  return false;
};

const semanticEventKey = (event) => {
  if (event.type === "ball") {
    return `ball:${event.matchId}:${event.seq}`;
  }
  if (event.type === "chat") {
    return `chat:${event.matchId}:${event.data.messageId}`;
  }
  if (event.type === "commentary") {
    return `commentary:${event.matchId}:${event.ballSeq}`;
  }
  if (event.type === "match_state") {
    const digest = createHash("sha256")
      .update(JSON.stringify(event.data))
      .digest("hex");
    return `match_state:${event.matchId}:${event.data.event}:${digest}`;
  }
  const digest = createHash("sha256")
    .update(JSON.stringify(event.data))
    .digest("hex");
  return `leaderboard:${event.matchId}:${digest}`;
};

export class RedisEventTransportError extends Error {
  constructor(message) {
    super(message);
    this.name = "RedisEventTransportError";
  }
}

export const createRedisEventTransport = ({
  redisUrl,
  manager = connectionManager,
  onEvent = (event) => manager.broadcast(event),
  createRedisClient = createClient,
  channel = REDIS_EVENT_CHANNEL,
  connectTimeoutMs = DEFAULT_CONNECT_TIMEOUT_MS,
  maxPendingEvents = MAX_PENDING_EVENTS,
  maxPendingEventBytes = MAX_PENDING_EVENT_BYTES,
  idFactory = randomUUID,
  logError = (error) =>
    console.error(
      `Redis event transport failed (${error.name || "Error"})`
    )
} = {}) => {
  if (
    typeof redisUrl !== "string" ||
    !redisUrl.trim() ||
    typeof onEvent !== "function" ||
    typeof createRedisClient !== "function" ||
    typeof channel !== "string" ||
    !channel.trim() ||
    !Number.isSafeInteger(connectTimeoutMs) ||
    connectTimeoutMs < 1 ||
    !Number.isSafeInteger(maxPendingEvents) ||
    maxPendingEvents < 1 ||
    !Number.isSafeInteger(maxPendingEventBytes) ||
    maxPendingEventBytes < 1 ||
    typeof idFactory !== "function" ||
    typeof logError !== "function"
  ) {
    throw new TypeError("Invalid Redis event transport configuration");
  }

  let publisher;
  let subscriber;
  let started = false;
  let closing = false;
  let closed = false;
  let subscriptionConfigured = false;
  let subscriptionReady = false;
  let readyState = false;
  let drainingPromise;
  let retryTimer;
  const pendingEvents = [];
  let pendingEventBytes = 0;
  const recentKeys = new Set();
  const recentKeyOrder = [];

  const isReady = () =>
    started &&
    !closed &&
    publisher?.isReady === true &&
    subscriber?.isReady === true &&
    subscriptionReady;

  const logRedisError = (operation, error) => {
    logError(
      new RedisEventTransportError(
        `Redis ${operation} failed (${error?.name || "Error"})`
      )
    );
  };

  const rememberKey = (key) => {
    if (recentKeys.has(key)) {
      return false;
    }
    recentKeys.add(key);
    recentKeyOrder.push(key);
    while (recentKeyOrder.length > MAX_RECENT_EVENT_KEYS) {
      recentKeys.delete(recentKeyOrder.shift());
    }
    return true;
  };

  const receiveMessage = (message, receivedChannel) => {
    if (receivedChannel !== channel || typeof message !== "string") {
      return;
    }

    let envelope;
    try {
      if (Buffer.byteLength(message, "utf8") > MAX_EVENT_BYTES) {
        throw new Error("Oversized event");
      }
      envelope = JSON.parse(message);
    } catch {
      logError(new RedisEventTransportError("Rejected malformed Redis event"));
      return;
    }

    if (
      envelope?.version !== 1 ||
      typeof envelope.id !== "string" ||
      !envelope.id ||
      !isValidEvent(envelope.event)
    ) {
      logError(new RedisEventTransportError("Rejected malformed Redis event"));
      return;
    }

    const eventKey = semanticEventKey(envelope.event);
    const duplicate =
      recentKeys.has(envelope.id) || recentKeys.has(eventKey);
    rememberKey(envelope.id);
    rememberKey(eventKey);
    if (duplicate) {
      return;
    }

    try {
      onEvent(envelope.event);
    } catch (error) {
      logRedisError("local event delivery", error);
    }
  };

  const scheduleRetry = () => {
    if (closed || retryTimer || !isReady()) {
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void drainQueue();
    }, 500);
    retryTimer.unref?.();
  };

  async function drainQueue() {
    if (drainingPromise) {
      return drainingPromise;
    }
    if (!isReady() || pendingEvents.length === 0) {
      return;
    }

    const currentDrain = (async () => {
      while (isReady() && pendingEvents.length > 0) {
        const pending = pendingEvents[0];
        try {
          await publisher.publish(channel, pending.message);
          pendingEvents.shift();
          pendingEventBytes -= pending.bytes;
        } catch (error) {
          logRedisError("publish", error);
          scheduleRetry();
          break;
        }
      }
    })();
    drainingPromise = currentDrain;
    try {
      await currentDrain;
    } finally {
      if (drainingPromise === currentDrain) {
        drainingPromise = undefined;
      }
      if (pendingEvents.length > 0 && isReady() && !retryTimer) {
        queueMicrotask(() => void drainQueue());
      }
    }
  }

  function refreshReadiness() {
    const nextReady = isReady();
    if (nextReady === readyState) {
      return;
    }
    const previousReady = readyState;
    readyState = nextReady;
    if (previousReady && !nextReady) {
      manager.closeAll(
        1012,
        "Live event service interrupted; reconnect to replay match events"
      );
    }
    if (nextReady) {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = undefined;
      }
      void drainQueue();
    }
  }

  const attachClientEvents = (client, name) => {
    client.on("error", (error) => {
      logRedisError(`${name} connection`, error);
      refreshReadiness();
    });
    client.on("ready", () => {
      if (name === "subscriber" && subscriptionConfigured) {
        subscriptionReady = true;
      }
      refreshReadiness();
    });
    client.on("reconnecting", () => {
      if (name === "subscriber") {
        subscriptionReady = false;
      }
      refreshReadiness();
    });
    client.on("end", () => {
      if (name === "subscriber") {
        subscriptionReady = false;
      }
      refreshReadiness();
    });
  };

  const closeClient = async (client) => {
    if (!client) {
      return;
    }
    const closeConnection =
      typeof client.close === "function"
        ? () => client.close()
        : typeof client.quit === "function"
          ? () => client.quit()
          : null;
    if (!client.isOpen || !closeConnection) {
      client.destroy?.();
      return;
    }

    let timeout;
    try {
      await Promise.race([
        closeConnection(),
        new Promise((resolve) => {
          timeout = setTimeout(() => {
            client.destroy?.();
            resolve();
          }, 1000);
        })
      ]);
    } catch {
      client.destroy?.();
    } finally {
      clearTimeout(timeout);
    }
  };

  const transport = {
    get isReady() {
      return isReady();
    },
    get pendingEventCount() {
      return pendingEvents.length;
    },
    async start() {
      if (started || publisher || subscriber || closed) {
        throw new Error("Redis event transport cannot be started twice");
      }

      let timeout;
      try {
        const redisUrlObject = new URL(redisUrl);
        if (
          !["redis:", "rediss:"].includes(redisUrlObject.protocol) ||
          !redisUrlObject.hostname
        ) {
          throw new Error("Invalid Redis URL");
        }

        const reconnectStrategy = (retries) =>
          Math.min(100 * 2 ** Math.min(retries, 5), 2000);
        publisher = createRedisClient({
          url: redisUrl,
          socket: { reconnectStrategy }
        });
        subscriber = publisher.duplicate();
        attachClientEvents(publisher, "publisher");
        attachClientEvents(subscriber, "subscriber");

        const connectPromise = Promise.all([
          publisher.connect(),
          subscriber.connect()
        ]);
        await Promise.race([
          connectPromise,
          new Promise((_, reject) => {
            timeout = setTimeout(
              () => reject(new Error("Redis connection timed out")),
              connectTimeoutMs
            );
          })
        ]);

        await subscriber.subscribe(channel, receiveMessage);
        subscriptionConfigured = true;
        subscriptionReady = subscriber.isReady === true;
        started = true;
        refreshReadiness();
        if (!isReady()) {
          throw new Error("Redis connections are not ready");
        }
        return transport;
      } catch {
        closed = true;
        started = false;
        await Promise.all([closeClient(subscriber), closeClient(publisher)]);
        throw new RedisEventTransportError(
          "Redis is configured but the event transport could not connect. Check Redis availability and REDIS_URL."
        );
      } finally {
        clearTimeout(timeout);
      }
    },
    publish(event) {
      if (closing || closed || !started) {
        throw new RedisEventTransportError(
          "Redis event transport is not running"
        );
      }
      if (!isValidEvent(event)) {
        throw new TypeError("Invalid event for Redis publication");
      }
      if (pendingEvents.length >= maxPendingEvents) {
        throw new RedisEventTransportError(
          "Redis event queue is full; persisted events may require replay"
        );
      }

      const envelope = {
        version: 1,
        id: idFactory(),
        event
      };
      const message = JSON.stringify(envelope);
      if (Buffer.byteLength(message, "utf8") > MAX_EVENT_BYTES) {
        throw new RedisEventTransportError(
          "Redis event exceeds the maximum message size"
        );
      }
      const bytes = Buffer.byteLength(message, "utf8");
      if (pendingEventBytes + bytes > maxPendingEventBytes) {
        throw new RedisEventTransportError(
          "Redis event queue is full; persisted events may require replay"
        );
      }
      pendingEvents.push({ message, bytes });
      pendingEventBytes += bytes;
      void drainQueue();
    },
    async consumeRateLimit({ key, windowMs } = {}) {
      if (
        closing ||
        closed ||
        !isReady() ||
        typeof key !== "string" ||
        !key.startsWith("krikbuzz:rate-limit:v1:") ||
        !Number.isSafeInteger(windowMs) ||
        windowMs < 1
      ) {
        throw new RedisEventTransportError(
          "Redis rate limiting is unavailable"
        );
      }

      try {
        const result = await publisher.eval(RATE_LIMIT_SCRIPT, {
          keys: [key],
          arguments: [String(windowMs)]
        });
        const count = Number(result?.[0]);
        const ttlMs = Number(result?.[1]);
        if (
          !Number.isSafeInteger(count) ||
          count < 1 ||
          !Number.isSafeInteger(ttlMs) ||
          ttlMs < 0
        ) {
          throw new Error("Invalid Redis rate-limit result");
        }
        return { count, ttlMs };
      } catch (error) {
        logRedisError("rate-limit operation", error);
        throw new RedisEventTransportError(
          "Redis rate limiting is unavailable"
        );
      }
    },
    async flush() {
      await drainQueue();
      return pendingEvents.length;
    },
    async close() {
      if (closing || closed) {
        return;
      }
      closing = true;
      let flushTimeout;
      try {
        await Promise.race([
          transport.flush(),
          new Promise((resolve) => {
            flushTimeout = setTimeout(
              resolve,
              DEFAULT_CLOSE_FLUSH_TIMEOUT_MS
            );
          })
        ]);
      } catch (error) {
        logRedisError("shutdown flush", error);
      } finally {
        clearTimeout(flushTimeout);
      }
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = undefined;
      }
      if (pendingEvents.length > 0) {
        logError(
          new RedisEventTransportError(
            `${pendingEvents.length} Redis events remain unpublished at shutdown; Pub/Sub is not durable`
          )
        );
      }
      closed = true;
      started = false;
      subscriptionReady = false;
      refreshReadiness();

      if (subscriber?.isReady && typeof subscriber.unsubscribe === "function") {
        try {
          await subscriber.unsubscribe(channel);
        } catch (error) {
          logRedisError("unsubscribe", error);
        }
      }
      await Promise.all([closeClient(subscriber), closeClient(publisher)]);
      pendingEvents.length = 0;
      pendingEventBytes = 0;
    }
  };

  return transport;
};
