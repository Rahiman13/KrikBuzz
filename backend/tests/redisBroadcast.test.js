import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import WebSocket from "ws";
import { createEventBroadcaster } from "../websocket/eventBroadcaster.js";
import { createConnectionManager } from "../websocket/connectionManager.js";
import { createRateLimiter } from "../middleware/rateLimiter.js";
import {
  createDistributedRateLimitConsumer
} from "../services/distributedRateLimitService.js";
import {
  createRedisEventTransport,
  REDIS_EVENT_CHANNEL
} from "../websocket/redisEventTransport.js";

class FakeRedisNetwork {
  constructor() {
    this.clients = [];
    this.subscriptions = new Map();
    this.rateLimitCounters = new Map();
  }

  createClient() {
    const client = new FakeRedisClient(this);
    this.clients.push(client);
    return client;
  }

  addSubscription(client, channel, listener) {
    let subscribers = this.subscriptions.get(channel);
    if (!subscribers) {
      subscribers = new Map();
      this.subscriptions.set(channel, subscribers);
    }
    subscribers.set(client, listener);
  }

  removeSubscription(client, channel) {
    const subscribers = this.subscriptions.get(channel);
    subscribers?.delete(client);
    if (subscribers?.size === 0) {
      this.subscriptions.delete(channel);
    }
  }

  publish(channel, message) {
    const subscribers = [...(this.subscriptions.get(channel)?.entries() || [])];
    for (const [, listener] of subscribers) {
      queueMicrotask(() => listener(message, channel));
    }
    return subscribers.length;
  }

  consumeRateLimit(key, windowMs) {
    const now = Date.now();
    let counter = this.rateLimitCounters.get(key);
    if (!counter || counter.expiresAt <= now) {
      counter = { count: 0, expiresAt: now + windowMs };
      this.rateLimitCounters.set(key, counter);
    }
    counter.count += 1;
    return [counter.count, Math.max(0, counter.expiresAt - now)];
  }
}

class FakeRedisClient extends EventEmitter {
  constructor(network) {
    super();
    this.network = network;
    this.isOpen = false;
    this.isReady = false;
    this.subscriptions = new Map();
    this.closeCalls = 0;
  }

  duplicate() {
    return this.network.createClient();
  }

  async connect() {
    this.isOpen = true;
    this.isReady = true;
    this.emit("ready");
  }

  async subscribe(channel, listener) {
    this.subscriptions.set(channel, listener);
    this.network.addSubscription(this, channel, listener);
  }

  async unsubscribe(channel) {
    this.network.removeSubscription(this, channel);
    this.subscriptions.delete(channel);
  }

  async publish(channel, message) {
    if (!this.isReady) {
      throw new Error("not connected");
    }
    return this.network.publish(channel, message);
  }

  async eval(_script, { keys, arguments: args }) {
    if (!this.isReady) {
      throw new Error("not connected");
    }
    return this.network.consumeRateLimit(keys[0], Number(args[0]));
  }

  async quit() {
    for (const channel of this.subscriptions.keys()) {
      this.network.removeSubscription(this, channel);
    }
    this.isOpen = false;
    this.isReady = false;
    this.emit("end");
  }

  async close() {
    this.closeCalls += 1;
    await this.quit();
  }

  destroy() {
    void this.quit();
  }

  disconnectForTest() {
    for (const channel of this.subscriptions.keys()) {
      this.network.removeSubscription(this, channel);
    }
    this.isReady = false;
    this.emit("reconnecting");
  }

  reconnectForTest() {
    this.isOpen = true;
    this.isReady = true;
    for (const [channel, listener] of this.subscriptions) {
      this.network.addSubscription(this, channel, listener);
    }
    this.emit("ready");
  }
}

const makeTransport = (network, options = {}) => {
  const errors = [];
  const transport = createRedisEventTransport({
    redisUrl: "redis://user:secret@localhost:6379",
    createRedisClient: () => network.createClient(),
    logError: (error) => errors.push(error),
    ...options
  });
  return { transport, errors };
};

const makeSocket = () => {
  const messages = [];
  const socket = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    send(message, callback) {
      messages.push(JSON.parse(message));
      callback?.();
    },
    close(code, reason) {
      this.closeInfo = { code, reason };
      this.readyState = WebSocket.CLOSED;
    },
    terminate() {
      this.readyState = WebSocket.CLOSED;
    }
  };
  return { socket, messages };
};

const addLocalSubscriber = (manager, matchId, since = 0) => {
  const localSocket = makeSocket();
  const subscription = manager.addConnection(localSocket.socket, {
    matchId,
    since,
    user: { id: "local-user", role: "fan" }
  });
  manager.finishReplay(subscription);
  return localSocket;
};

const ballEvent = (matchId = "match-one", seq = 9) => ({
  type: "ball",
  seq,
  matchId,
  data: {
    innings: 1,
    over: 1,
    ball: 3,
    batsman: "Batter A",
    bowler: "Bowler A",
    runs: 4,
    extras: 0,
    extrasType: null,
    totalRuns: 4,
    isWicket: false,
    wicketType: null,
    isLegalDelivery: true
  }
});

const waitFor = async (predicate) => {
  const deadline = Date.now() + 1000;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Timed out waiting for Redis event state");
};

const invokeMiddleware = (middleware, { ip = "192.0.2.10", userId } = {}) =>
  new Promise((resolve, reject) => {
    const response = {
      headers: new Map(),
      set(name, value) {
        this.headers.set(name.toLowerCase(), value);
        return this;
      },
      status(statusCode) {
        this.statusCode = statusCode;
        return this;
      },
      json(body) {
        this.body = body;
        resolve(this);
        return this;
      }
    };
    const request = {
      ip,
      user: userId ? { id: userId } : undefined
    };
    Promise.resolve(
      middleware(request, response, () => {
        response.statusCode = 200;
        resolve(response);
      })
    ).catch(reject);
  });

const createRedisRateLimiter = (
  transport,
  { scope, limit, windowMs, keyGenerator } = {}
) =>
  createRateLimiter({
    scope,
    limit,
    windowMs,
    keyGenerator,
    message: "Too many test requests.",
    consume: createDistributedRateLimitConsumer(() => transport),
    redisConfigured: () => true,
    nodeEnvironment: () => "test"
  });

test("initializes distinct Redis publisher and subscriber connections", async () => {
  const network = new FakeRedisNetwork();
  const { transport } = makeTransport(network);
  await transport.start();

  assert.equal(network.clients.length, 2);
  assert.notEqual(network.clients[0], network.clients[1]);
  assert.equal(transport.isReady, true);
  assert.equal(
    network.subscriptions.get(REDIS_EVENT_CHANNEL).size,
    1
  );

  await transport.close();
});

test("publishes persisted events to another instance with sequence intact", async () => {
  const network = new FakeRedisNetwork();
  const receivedA = [];
  const receivedB = [];
  const first = makeTransport(network, { onEvent: (event) => receivedA.push(event) });
  const second = makeTransport(network, { onEvent: (event) => receivedB.push(event) });
  await Promise.all([first.transport.start(), second.transport.start()]);

  const event = ballEvent("match-one", 73);
  first.transport.publish(event);
  await waitFor(() => receivedA.length === 1 && receivedB.length === 1);

  assert.equal(receivedA[0].seq, 73);
  assert.equal(receivedB[0].seq, 73);
  assert.deepEqual(receivedB[0], event);
  await Promise.all([first.transport.close(), second.transport.close()]);
});

test("relays chat, leaderboard, and commentary payloads through Redis unchanged", async () => {
  const network = new FakeRedisNetwork();
  const received = [];
  const first = makeTransport(network);
  const second = makeTransport(network, {
    onEvent: (event) => received.push(event)
  });
  await Promise.all([first.transport.start(), second.transport.start()]);
  const events = [
    {
      type: "chat",
      matchId: "match-one",
      data: {
        messageId: "message-1",
        user: { name: "Rahiman" },
        text: "Good shot",
        createdAt: "2026-01-01T00:00:00.000Z"
      }
    },
    {
      type: "leaderboard",
      matchId: "match-one",
      data: [
        {
          rank: 1,
          user: { name: "Rahiman" },
          totalPoints: 10,
          predictionsCount: 2
        }
      ]
    },
    {
      type: "commentary",
      matchId: "match-one",
      ballSeq: 9,
      data: {
        ballSeq: 9,
        innings: 1,
        over: 2,
        ball: 3,
        text: "A crisp boundary.",
        createdAt: "2026-01-01T00:00:01.000Z"
      }
    }
  ];

  for (const event of events) {
    first.transport.publish(event);
  }
  await waitFor(() => received.length === events.length);

  assert.deepEqual(received, events);
  await Promise.all([first.transport.close(), second.transport.close()]);
});

test("routes Redis events only to local clients subscribed to that match", async () => {
  const network = new FakeRedisNetwork();
  const firstManager = createConnectionManager();
  const secondManager = createConnectionManager();
  const firstMatch = addLocalSubscriber(firstManager, "match-one", 73);
  const wrongMatch = addLocalSubscriber(firstManager, "match-two");
  const remoteMatch = addLocalSubscriber(secondManager, "match-one", 73);
  const first = makeTransport(network, {
    manager: firstManager,
    onEvent: (event) => firstManager.broadcast(event)
  });
  const second = makeTransport(network, {
    manager: secondManager,
    onEvent: (event) => secondManager.broadcast(event)
  });
  await Promise.all([first.transport.start(), second.transport.start()]);
  assert.equal(network.subscriptions.get(REDIS_EVENT_CHANNEL).size, 2);

  const events = [
    ballEvent("match-one", 74),
    {
      type: "chat",
      matchId: "match-one",
      data: {
        messageId: "message-cross-instance",
        user: { name: "Rahiman" },
        text: "Good shot",
        createdAt: "2026-01-01T00:00:00.000Z"
      }
    },
    {
      type: "leaderboard",
      matchId: "match-one",
      data: [
        {
          rank: 1,
          user: { name: "Rahiman" },
          totalPoints: 10,
          predictionsCount: 2
        }
      ]
    },
    {
      type: "commentary",
      matchId: "match-one",
      ballSeq: 74,
      data: {
        ballSeq: 74,
        innings: 1,
        over: 2,
        ball: 3,
        text: "A crisp boundary.",
        createdAt: "2026-01-01T00:00:01.000Z"
      }
    }
  ];
  for (const event of events) {
    first.transport.publish(event);
  }
  await waitFor(
    () =>
      firstMatch.messages.length === events.length &&
      remoteMatch.messages.length === events.length
  );

  assert.equal(wrongMatch.messages.length, 0);
  assert.equal(firstMatch.messages[0].seq, 74);
  assert.equal(remoteMatch.messages[0].seq, 74);
  assert.deepEqual(
    firstMatch.messages.map(({ type }) => type),
    ["ball", "chat", "leaderboard", "commentary"]
  );
  assert.deepEqual(firstMatch.messages, remoteMatch.messages);
  await Promise.all([first.transport.close(), second.transport.close()]);
});

test("duplicate event publication is delivered once per local subscriber", async () => {
  const network = new FakeRedisNetwork();
  const received = [];
  let id = 0;
  const { transport } = makeTransport(network, {
    onEvent: (event) => received.push(event),
    idFactory: () => `envelope-${++id}`
  });
  await transport.start();
  const event = ballEvent("match-one", 75);

  transport.publish(event);
  transport.publish(event);
  await waitFor(() => received.length === 1);
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(received.length, 1);
  await transport.close();
});

test("event broadcaster uses Redis delivery without an independent local send", async () => {
  const network = new FakeRedisNetwork();
  const manager = createConnectionManager();
  const local = addLocalSubscriber(manager, "match-one", 75);
  const remoteManager = createConnectionManager();
  const remote = addLocalSubscriber(remoteManager, "match-one", 75);
  const transportA = makeTransport(network, {
    onEvent: (event) => manager.broadcast(event)
  });
  const transportB = makeTransport(network, {
    onEvent: (event) => remoteManager.broadcast(event)
  });
  await Promise.all([transportA.transport.start(), transportB.transport.start()]);

  const scheduled = [];
  const broadcaster = createEventBroadcaster({
    manager,
    schedule: (callback) => scheduled.push(callback)
  });
  broadcaster.setTransport(transportA.transport);
  broadcaster.publishBall({
    matchId: "match-one",
    seq: 76,
    innings: 1,
    over: 1,
    ball: 4,
    batsman: "Batter A",
    bowler: "Bowler A",
    runs: 1,
    extras: 0,
    totalRuns: 1,
    isWicket: false,
    isLegalDelivery: true
  });
  scheduled.shift()();
  await waitFor(
    () => local.messages.length === 1 && remote.messages.length === 1
  );

  assert.equal(local.messages.length, 1);
  assert.equal(remote.messages.length, 1);
  await Promise.all([transportA.transport.close(), transportB.transport.close()]);
});

test("event broadcaster retains local delivery when Redis transport is not configured", async () => {
  const manager = createConnectionManager();
  const local = addLocalSubscriber(manager, "match-one");
  const scheduled = [];
  const broadcaster = createEventBroadcaster({
    manager,
    schedule: (callback) => scheduled.push(callback)
  });

  broadcaster.publishBall({
    matchId: "match-one",
    seq: 1,
    innings: 1,
    over: 0,
    ball: 1,
    batsman: "Batter A",
    bowler: "Bowler A",
    runs: 0,
    extras: 0,
    totalRuns: 0,
    isWicket: false,
    isLegalDelivery: true
  });
  scheduled.shift()();

  assert.equal(local.messages.length, 1);
  assert.equal(local.messages[0].seq, 1);
});

test("queues events during publisher disconnection and publishes them after reconnect", async () => {
  const network = new FakeRedisNetwork();
  const manager = createConnectionManager();
  const local = addLocalSubscriber(manager, "match-one");
  const remoteEvents = [];
  const first = makeTransport(network, {
    manager,
    onEvent: (event) => manager.broadcast(event)
  });
  const second = makeTransport(network, {
    onEvent: (event) => remoteEvents.push(event)
  });
  await Promise.all([first.transport.start(), second.transport.start()]);
  const publisher = network.clients[0];
  publisher.disconnectForTest();

  assert.equal(first.transport.isReady, false);
  assert.equal(local.socket.closeInfo.code, 1012);
  first.transport.publish(ballEvent("match-one", 77));
  assert.equal(first.transport.pendingEventCount, 1);

  publisher.reconnectForTest();
  await waitFor(() => remoteEvents.length === 1);

  assert.equal(remoteEvents[0].seq, 77);
  assert.equal(first.transport.pendingEventCount, 0);
  await Promise.all([first.transport.close(), second.transport.close()]);
});

test("subscriber disconnection closes local sockets so clients reconnect and replay", async () => {
  const network = new FakeRedisNetwork();
  const manager = createConnectionManager();
  const local = addLocalSubscriber(manager, "match-one");
  const { transport } = makeTransport(network, {
    manager,
    onEvent: (event) => manager.broadcast(event)
  });
  await transport.start();
  network.clients[1].disconnectForTest();

  assert.equal(transport.isReady, false);
  assert.equal(local.socket.closeInfo.code, 1012);
  assert.equal(manager.getConnectionCount("match-one"), 0);

  network.clients[1].reconnectForTest();
  await waitFor(() => transport.isReady);
  await transport.close();
});

test("reports a bounded event queue overflow instead of silently dropping", async () => {
  const network = new FakeRedisNetwork();
  const { transport } = makeTransport(network, { maxPendingEvents: 1 });
  await transport.start();
  network.clients[0].disconnectForTest();

  transport.publish(ballEvent("match-one", 78));
  assert.throws(
    () => transport.publish(ballEvent("match-one", 79)),
    /queue is full/
  );
  assert.equal(transport.pendingEventCount, 1);

  await transport.close();
});

test("closes Redis publisher and subscriber gracefully", async () => {
  const network = new FakeRedisNetwork();
  const { transport } = makeTransport(network);
  await transport.start();
  await transport.close();

  assert.equal(network.clients.every((client) => !client.isOpen), true);
  assert.equal(network.clients.every((client) => client.closeCalls === 1), true);
  assert.equal(transport.isReady, false);
});

test("Redis startup errors are clear and do not expose credentials", async () => {
  const network = new FakeRedisNetwork();
  const { transport } = makeTransport(network, {
    createRedisClient: () => {
      const client = network.createClient();
      client.connect = async () => {
        throw new Error("redis://user:secret@localhost connection refused");
      };
      return client;
    }
  });

  await assert.rejects(transport.start(), (error) => {
    assert.match(error.message, /Redis is configured/);
    assert.equal(error.message.includes("secret"), false);
    return true;
  });
});

test("Redis rate limits are shared across instances and atomic under concurrency", async () => {
  const network = new FakeRedisNetwork();
  const first = makeTransport(network);
  const second = makeTransport(network);
  await Promise.all([first.transport.start(), second.transport.start()]);
  const loginLimiterA = createRedisRateLimiter(first.transport, {
    scope: "auth-login",
    limit: 10,
    windowMs: 15 * 60 * 1000
  });
  const loginLimiterB = createRedisRateLimiter(second.transport, {
    scope: "auth-login",
    limit: 10,
    windowMs: 15 * 60 * 1000
  });

  const responses = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      invokeMiddleware(index % 2 ? loginLimiterA : loginLimiterB, {
        ip: "198.51.100.30"
      })
    )
  );
  const allowed = responses.filter((response) => response.statusCode === 200);
  const rejected = responses.filter((response) => response.statusCode === 429);

  assert.equal(allowed.length, 10);
  assert.equal(rejected.length, 10);
  assert.equal(rejected[0].headers.get("retry-after"), "900");
  assert.equal(
    [...network.rateLimitCounters.keys()].some((key) =>
      key.includes("198.51.100.30")
    ),
    false
  );

  const signupLimiterA = createRedisRateLimiter(first.transport, {
    scope: "auth-signup",
    limit: 1,
    windowMs: 60000
  });
  const signupLimiterB = createRedisRateLimiter(second.transport, {
    scope: "auth-signup",
    limit: 1,
    windowMs: 60000
  });
  const signupResponses = await Promise.all([
    invokeMiddleware(signupLimiterA, { ip: "198.51.100.31" }),
    invokeMiddleware(signupLimiterB, { ip: "198.51.100.31" })
  ]);
  assert.deepEqual(
    signupResponses.map(({ statusCode }) => statusCode).sort(),
    [200, 429]
  );

  const askLimiterA = createRedisRateLimiter(first.transport, {
    scope: "ask-match",
    limit: 10,
    windowMs: 60000,
    keyGenerator: (request) => request.user.id
  });
  const askLimiterB = createRedisRateLimiter(second.transport, {
    scope: "ask-match",
    limit: 10,
    windowMs: 60000,
    keyGenerator: (request) => request.user.id
  });
  const askResponses = await Promise.all(
    Array.from({ length: 11 }, (_, index) =>
      invokeMiddleware(index % 2 ? askLimiterA : askLimiterB, {
        userId: "authenticated-user"
      })
    )
  );
  assert.equal(
    askResponses.filter(({ statusCode }) => statusCode === 200).length,
    10
  );
  assert.equal(
    askResponses.filter(({ statusCode }) => statusCode === 429).length,
    1
  );
  await Promise.all([first.transport.close(), second.transport.close()]);
});

test("Redis counters expire and different users and endpoint scopes remain independent", async () => {
  const network = new FakeRedisNetwork();
  const { transport } = makeTransport(network);
  await transport.start();
  const signupLimiter = createRedisRateLimiter(transport, {
    scope: "auth-signup",
    limit: 1,
    windowMs: 30
  });
  const loginLimiter = createRedisRateLimiter(transport, {
    scope: "auth-login",
    limit: 1,
    windowMs: 30
  });
  const askLimiter = createRedisRateLimiter(transport, {
    scope: "ask-match",
    limit: 1,
    windowMs: 30,
    keyGenerator: (req) => req.user.id
  });

  assert.equal(
    (await invokeMiddleware(signupLimiter, { ip: "198.51.100.31" })).statusCode,
    200
  );
  assert.equal(
    (await invokeMiddleware(signupLimiter, { ip: "198.51.100.31" })).statusCode,
    429
  );
  assert.equal(
    (await invokeMiddleware(signupLimiter, { ip: "198.51.100.32" })).statusCode,
    200
  );
  assert.equal(
    (await invokeMiddleware(loginLimiter, { ip: "198.51.100.31" })).statusCode,
    200
  );
  assert.equal(
    (await invokeMiddleware(askLimiter, { userId: "user-a" })).statusCode,
    200
  );
  assert.equal(
    (await invokeMiddleware(askLimiter, { userId: "user-b" })).statusCode,
    200
  );
  assert.equal(
    (await invokeMiddleware(askLimiter, { userId: "user-a" })).statusCode,
    429
  );

  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(
    (await invokeMiddleware(signupLimiter, { ip: "198.51.100.31" })).statusCode,
    200
  );
  await transport.close();
});

test("Redis rate limits fail closed without exposing connection errors", async () => {
  const network = new FakeRedisNetwork();
  const { transport } = makeTransport(network);
  await transport.start();
  const limiter = createRedisRateLimiter(transport, {
    scope: "auth-login",
    limit: 10,
    windowMs: 1000
  });
  network.clients[0].disconnectForTest();

  const result = await invokeMiddleware(limiter, { ip: "198.51.100.33" });
  assert.equal(result.statusCode, 503);
  assert.equal(result.body.message, "Rate limiting service temporarily unavailable");
  assert.equal(JSON.stringify(result.body).includes("secret"), false);
  await transport.close();
});

test("production rate limiting fails closed when Redis is not configured", async () => {
  const limiter = createRateLimiter({
    scope: "auth-login",
    limit: 10,
    redisConfigured: () => false,
    nodeEnvironment: () => "production"
  });
  const result = await invokeMiddleware(limiter, { ip: "198.51.100.34" });

  assert.equal(result.statusCode, 503);
  assert.equal(result.body.message, "Rate limiting service temporarily unavailable");

  const stagingLimiter = createRateLimiter({
    scope: "auth-login",
    limit: 10,
    redisConfigured: () => false,
    nodeEnvironment: () => "staging"
  });
  const stagingResult = await invokeMiddleware(stagingLimiter, {
    ip: "198.51.100.35"
  });
  assert.equal(stagingResult.statusCode, 503);
});
