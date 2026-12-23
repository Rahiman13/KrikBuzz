import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import WebSocket from "ws";
import { createChatService } from "../services/chatService.js";
import { createCommentaryService } from "../services/ai/commentaryService.js";
import { createLeaderboardBroadcaster } from "../services/leaderboardService.js";
import {
  createConnectionManager
} from "../websocket/connectionManager.js";
import {
  createEventBroadcaster
} from "../websocket/eventBroadcaster.js";
import {
  createWebSocketServer,
  heartbeatTick
} from "../websocket/websocketServer.js";

const jwtSecret = "isolated-websocket-test-secret-at-least-32-bytes";
const fanId = "000000000000000000000001";
const adminId = "000000000000000000000002";
const matchIds = new Set(["match-one", "match-two"]);

const makeBall = (matchId, seq, overrides = {}) => ({
  matchId,
  seq,
  innings: 1,
  over: Math.floor((seq - 1) / 6),
  ball: ((seq - 1) % 6) + 1,
  batsman: "Batter A",
  bowler: "Bowler A",
  runs: 0,
  extras: 0,
  extrasType: null,
  totalRuns: 0,
  isWicket: false,
  wicketType: null,
  isLegalDelivery: true,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  ...overrides
});

const makeQuery = (getValue) => ({
  select() {
    return this;
  },
  sort() {
    return this;
  },
  limit() {
    return this;
  },
  lean() {
    return Promise.resolve(getValue());
  },
  then(resolve, reject) {
    return Promise.resolve(getValue()).then(resolve, reject);
  }
});

const waitFor = async (predicate, timeoutMs = 1000) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Timed out waiting for WebSocket state");
};

const startTestServer = async (
  t,
  {
    loadBalls = async () => [],
    knownMatches = matchIds,
    heartbeatIntervalMs = 30000,
    canAcceptConnections = () => true
  } = {}
) => {
  const manager = createConnectionManager();
  const queuedBroadcasts = [];
  const errors = [];
  const broadcaster = createEventBroadcaster({
    manager,
    schedule: (callback) => queuedBroadcasts.push(callback),
    logError: (error) => errors.push(error)
  });
  const server = createServer();
  const userRecords = new Map([
    [
      fanId,
      {
        _id: new mongoose.Types.ObjectId(fanId),
        id: fanId,
        name: "Rahiman",
        role: "fan"
      }
    ],
    [
      adminId,
      {
        _id: new mongoose.Types.ObjectId(adminId),
        id: adminId,
        name: "Admin",
        role: "admin"
      }
    ]
  ]);
  const webSocketService = createWebSocketServer(server, {
    matchModel: {
      findOne: ({ matchId }) =>
        makeQuery(() =>
          knownMatches.has(matchId) ? { lastBallSeq: 500 } : null
        )
    },
    userModel: {
      findById: (id) =>
        makeQuery(() => userRecords.get(id.toString()) || null)
    },
    jwtSecret,
    manager,
    loadBalls,
    heartbeatIntervalMs,
    canAcceptConnections,
    logError: (error) => errors.push(error)
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const baseUrl = `ws://127.0.0.1:${address.port}/ws`;

  t.after(async () => {
    await webSocketService.close();
    await new Promise((resolve) => server.close(resolve));
  });

  return {
    baseUrl,
    broadcaster,
    errors,
    manager,
    queuedBroadcasts,
    userRecords
  };
};

const tokenFor = (id = fanId) =>
  jwt.sign({ sub: id }, jwtSecret, { expiresIn: "1h" });

const openSocket = async (
  baseUrl,
  { matchId = "match-one", since = 0, token = tokenFor() } = {}
) => {
  const url = `${baseUrl}?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  const socket = new WebSocket(url, [
    "krikbuzz.v1",
    `bearer.${token}`
  ]);
  const messages = [];
  socket.on("message", (data) => messages.push(JSON.parse(data.toString())));
  await once(socket, "open");
  return { socket, messages };
};

const rejectedConnectionStatus = async (url, protocols) => {
  const socket = new WebSocket(url, protocols);
  socket.on("error", () => {});
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Upgrade did not fail")), 1000);
    socket.once("unexpected-response", (_request, response) => {
      clearTimeout(timer);
      response.resume();
      resolve(response.statusCode);
    });
    socket.once("open", () => {
      clearTimeout(timer);
      socket.close();
      resolve(101);
    });
  });
};

const flushBroadcastQueue = (queuedBroadcasts) => {
  while (queuedBroadcasts.length > 0) {
    queuedBroadcasts.shift()();
  }
};

test("accepts authenticated fan and admin WebSocket connections", async (t) => {
  const { baseUrl, manager } = await startTestServer(t);
  const fan = await openSocket(baseUrl);
  const admin = await openSocket(baseUrl, { token: tokenFor(adminId) });

  assert.equal(manager.getConnectionCount("match-one"), 2);
  fan.socket.close();
  admin.socket.close();
});

test("rejects malformed, unknown, and non-existent match subscriptions", async (t) => {
  const { baseUrl } = await startTestServer(t);
  const authProtocols = ["krikbuzz.v1", `bearer.${tokenFor()}`];

  assert.equal(
    await rejectedConnectionStatus(
      `${baseUrl}?matchId=bad%20id&since=0`,
      authProtocols
    ),
    400
  );
  assert.equal(
    await rejectedConnectionStatus(
      `${baseUrl}?matchId=missing&since=0`,
      authProtocols
    ),
    404
  );
  assert.equal(
    await rejectedConnectionStatus(
      `${baseUrl}?matchId=match-one&since=wat`,
      authProtocols
    ),
    400
  );
  assert.equal(
    await rejectedConnectionStatus(
      `${baseUrl}?matchId=match-one&since=0&token=secret`,
      authProtocols
    ),
    400
  );
  assert.equal(
    await rejectedConnectionStatus(
      `${baseUrl}?matchId=match-one&since=501`,
      authProtocols
    ),
    400
  );
});

test("rejects missing and invalid JWT credentials", async (t) => {
  const { baseUrl } = await startTestServer(t);

  assert.equal(
    await rejectedConnectionStatus(
      `${baseUrl}?matchId=match-one&since=0`,
      []
    ),
    401
  );
  assert.equal(
    await rejectedConnectionStatus(
      `${baseUrl}?matchId=match-one&since=0`,
      ["krikbuzz.v1", "bearer.not-a-jwt"]
    ),
    401
  );
});

test("rejects WebSocket connections while the shared event transport is unavailable", async (t) => {
  const { baseUrl } = await startTestServer(t, {
    canAcceptConnections: () => false
  });

  assert.equal(
    await rejectedConnectionStatus(
      `${baseUrl}?matchId=match-one&since=0`,
      ["krikbuzz.v1", `bearer.${tokenFor()}`]
    ),
    503
  );
});

test("broadcasts each persisted ball once to subscribed clients only", async (t) => {
  const { baseUrl, broadcaster, manager, queuedBroadcasts } =
    await startTestServer(t);
  const first = await openSocket(baseUrl);
  const second = await openSocket(baseUrl);
  const otherMatch = await openSocket(baseUrl, { matchId: "match-two" });
  const ball = makeBall("match-one", 1, { runs: 4, totalRuns: 4 });

  broadcaster.publishBall(ball);
  broadcaster.publishBall(ball);
  flushBroadcastQueue(queuedBroadcasts);
  await waitFor(() => first.messages.length === 1 && second.messages.length === 1);
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.deepEqual(first.messages[0], {
    type: "ball",
    seq: 1,
    matchId: "match-one",
    data: {
      innings: 1,
      over: 0,
      ball: 1,
      batsman: "Batter A",
      bowler: "Bowler A",
      runs: 4,
      extras: 0,
      extrasType: null,
      totalRuns: 4,
      isWicket: false,
      wicketType: null,
      isLegalDelivery: true,
      createdAt: "2026-01-01T00:00:00.000Z"
    }
  });
  assert.equal(second.messages.length, 1);
  assert.equal(otherMatch.messages.length, 0);
  assert.equal(manager.getConnectionCount("match-one"), 2);
});

test("closes clients on ball sequence gaps so reconnect replay can recover", async (t) => {
  const { baseUrl, broadcaster, manager, queuedBroadcasts } =
    await startTestServer(t);
  const client = await openSocket(baseUrl);

  broadcaster.publishBall(makeBall("match-one", 1));
  flushBroadcastQueue(queuedBroadcasts);
  await waitFor(() => client.messages.length === 1);
  broadcaster.publishBall(makeBall("match-one", 3));
  flushBroadcastQueue(queuedBroadcasts);
  await waitFor(() => manager.getConnectionCount("match-one") === 0);

  assert.deepEqual(
    client.messages.map((message) => message.seq),
    [1]
  );
});

test("replays in sequence order and deduplicates live events buffered during replay", async (t) => {
  let releaseHistory;
  const historyReady = new Promise((resolve) => {
    releaseHistory = resolve;
  });
  const context = await startTestServer(t, {
    loadBalls: async () => {
      await historyReady;
      return [
        makeBall("match-one", 103),
        makeBall("match-one", 101),
        makeBall("match-one", 102)
      ];
    }
  });
  const client = await openSocket(context.baseUrl, { since: 100 });
  await waitFor(() => context.manager.getConnectionCount("match-one") === 1);

  context.broadcaster.publishBall(makeBall("match-one", 102));
  context.broadcaster.publishBall(makeBall("match-one", 104));
  flushBroadcastQueue(context.queuedBroadcasts);
  releaseHistory();
  await waitFor(() => client.messages.length === 4);

  assert.deepEqual(
    client.messages.map((message) => message.seq),
    [101, 102, 103, 104]
  );
});

test("replays all missed balls after the supplied sequence", async (t) => {
  const context = await startTestServer(t, {
    loadBalls: async (matchId, since) => {
      assert.equal(matchId, "match-one");
      assert.equal(since, "1");
      return [makeBall("match-one", 3), makeBall("match-one", 2)];
    }
  });
  const client = await openSocket(context.baseUrl, { since: 1 });
  await waitFor(() => client.messages.length === 2);

  assert.deepEqual(
    client.messages.map((message) => message.seq),
    [2, 3]
  );
});

test("approved chat persists before broadcasting and blocked chat is not broadcast", async (t) => {
  const context = await startTestServer(t);
  const client = await openSocket(context.baseUrl);
  let savedMessages = 0;
  const messageId = new mongoose.Types.ObjectId();
  const approvedService = createChatService({
    moderate: async () => ({ allowed: true, reason: null }),
    onChatMessageReady: context.broadcaster.publishChat,
    logError: (error) => context.errors.push(error)
  });
  const matchModel = (await import("../models/Match.js")).default;
  const chatMessageModel = (await import("../models/ChatMessage.js")).default;
  const originalMatchExists = matchModel.exists;
  const originalCreate = chatMessageModel.create;
  matchModel.exists = async () => ({ _id: "match-one" });
  chatMessageModel.create = async (fields) => {
    savedMessages += 1;
    return {
      ...fields,
      _id: messageId,
      createdAt: new Date("2026-01-01T00:00:01.000Z")
    };
  };
  t.after(() => {
    matchModel.exists = originalMatchExists;
    chatMessageModel.create = originalCreate;
  });

  await approvedService.sendChatMessage({
    matchId: "match-one",
    user: { id: fanId, name: "Rahiman" },
    text: "A fine boundary"
  });
  flushBroadcastQueue(context.queuedBroadcasts);
  await waitFor(() => client.messages.length === 1);
  assert.equal(savedMessages, 1);
  assert.equal(client.messages[0].type, "chat");
  assert.equal(client.messages[0].data.messageId, messageId.toString());
  assert.deepEqual(client.messages[0].data.user, { name: "Rahiman" });

  const blockedService = createChatService({
    moderate: async () => ({
      allowed: false,
      reason: "Abusive language"
    }),
    onChatMessageReady: context.broadcaster.publishChat
  });
  await assert.rejects(
    blockedService.sendChatMessage({
      matchId: "match-one",
      user: { id: fanId, name: "Rahiman" },
      text: "blocked"
    }),
    { statusCode: 422 }
  );
  assert.equal(savedMessages, 1);
  assert.equal(context.queuedBroadcasts.length, 0);
});

test("broadcasts leaderboard data from the existing leaderboard service hook", async (t) => {
  const context = await startTestServer(t);
  const client = await openSocket(context.baseUrl);
  const scheduled = [];
  const entries = [
    {
      rank: 1,
      user: { name: "Rahiman" },
      totalPoints: 10,
      predictionsCount: 1
    }
  ];
  const enqueue = createLeaderboardBroadcaster({
    getLeaderboard: async () => entries,
    publish: context.broadcaster.publishLeaderboard,
    schedule: (callback) => scheduled.push(callback),
    logError: (error) => context.errors.push(error)
  });

  enqueue("match-one");
  scheduled.shift()();
  await waitFor(() => context.queuedBroadcasts.length === 1);
  flushBroadcastQueue(context.queuedBroadcasts);
  await waitFor(() => client.messages.length === 1);

  assert.deepEqual(client.messages[0], {
    type: "leaderboard",
    matchId: "match-one",
    data: entries
  });
});

test("broadcasts commentary only after the commentary service persists completion", async (t) => {
  const context = await startTestServer(t);
  const client = await openSocket(context.baseUrl);
  const ball = makeBall("match-one", 1);
  let commentaryRecord;
  const query = (value) => makeQuery(() => value);
  const service = createCommentaryService({
    ballModel: {
      findOne: () => query(ball),
      aggregate: async () => [{ runs: 0, wickets: 0, legalBalls: 1 }]
    },
    matchModel: {
      findOne: () =>
        query({
          title: "Test Match",
          teamA: "Harbor Hawks",
          teamB: "Valley Strikers"
        })
    },
    commentaryModel: {
      find: () => ({
        ...query([]),
        sort() {
          return this;
        },
        limit() {
          return this;
        }
      }),
      findOne: () => query(commentaryRecord),
      findOneAndUpdate: async (_filter, update) => {
        if (
          !commentaryRecord ||
          commentaryRecord.generationStatus !== "pending"
        ) {
          return null;
        }
        Object.assign(commentaryRecord, update.$set);
        commentaryRecord.attemptCount += update.$inc.attemptCount;
        return commentaryRecord;
      },
      updateOne: async (filter, update, options = {}) => {
        if (!commentaryRecord && options.upsert) {
          commentaryRecord = {
            ...update.$setOnInsert,
            _id: new mongoose.Types.ObjectId(),
            text: "",
            provider: "configured-ai",
            createdAt: new Date("2026-01-01T00:00:02.000Z")
          };
          return { matchedCount: 0, upsertedCount: 1 };
        }
        if (
          !commentaryRecord ||
          (filter.generationStatus &&
            commentaryRecord.generationStatus !== filter.generationStatus) ||
          (filter.leaseToken &&
            commentaryRecord.leaseToken !== filter.leaseToken)
        ) {
          return { matchedCount: 0 };
        }
        Object.assign(commentaryRecord, update.$set || {});
        for (const field of Object.keys(update.$unset || {})) {
          delete commentaryRecord[field];
        }
        return { matchedCount: 1 };
      }
    },
    complete: async () => "A composed shot finds space.",
    onCommentaryReady: context.broadcaster.publishCommentary,
    logError: (error) => context.errors.push(error)
  });

  service.enqueueBallCommentary({ matchId: "match-one", ballSeq: 1 });
  await service.waitForCommentaryQueue();
  await service.stop();
  assert.equal(commentaryRecord.generationStatus, "completed");
  flushBroadcastQueue(context.queuedBroadcasts);
  await waitFor(() => client.messages.length === 1);

  assert.equal(client.messages[0].type, "commentary");
  assert.equal(client.messages[0].ballSeq, 1);
  assert.equal(client.messages[0].data.text, "A composed shot finds space.");
});

test("disconnect cleanup removes match subscriptions", async (t) => {
  const { baseUrl, manager } = await startTestServer(t);
  const { socket } = await openSocket(baseUrl);
  assert.equal(manager.getConnectionCount("match-one"), 1);

  const closed = once(socket, "close");
  socket.close();
  await closed;
  await waitFor(() => manager.getConnectionCount("match-one") === 0);
  assert.equal(manager.getConnectionCount("match-one"), 0);
});

test("heartbeat pings live clients and terminates stale clients", async (t) => {
  const { baseUrl } = await startTestServer(t, {
    heartbeatIntervalMs: 15
  });
  const { socket } = await openSocket(baseUrl);
  let pingCount = 0;
  socket.on("ping", () => {
    pingCount += 1;
  });

  await new Promise((resolve) => setTimeout(resolve, 55));
  assert.equal(socket.readyState, WebSocket.OPEN);
  assert.ok(pingCount >= 2);

  let terminated = false;
  heartbeatTick([
    {
      isAlive: false,
      terminate() {
        terminated = true;
      }
    }
  ]);
  assert.equal(terminated, true);
});

test("connection manager closes slow subscribers rather than accumulating unbounded data", async (t) => {
  const manager = createConnectionManager({ maxBufferedBytes: 4 });
  let closedWith;
  const socket = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 5,
    close(code, reason) {
      closedWith = { code, reason };
    },
    send() {},
    terminate() {}
  };
  const subscription = manager.addConnection(socket, {
    matchId: "match-one",
    since: 0,
    user: { id: fanId, name: "Rahiman", role: "fan" }
  });
  manager.finishReplay(subscription);
  manager.broadcast({
    type: "chat",
    matchId: "match-one",
    data: { messageId: "msg-1" }
  });
  assert.equal(subscription.closing, true);
  assert.equal(closedWith.code, 1013);
});