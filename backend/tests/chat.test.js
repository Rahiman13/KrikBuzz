import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { once } from "node:events";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

const jwtSecret = "isolated-chat-tests-jwt-secret-at-least-32-bytes";
const envKeys = [
  "JWT_SECRET",
  "JWT_EXPIRES_IN",
  "NODE_ENV",
  "REDIS_URL",
  "AI_PROVIDER",
  "AI_API_KEY",
  "AI_BASE_URL",
  "AI_MODEL",
  "AI_MODERATION_TIMEOUT_MS",
  "AI_ASK_MATCH_TIMEOUT_MS"
];
const originalEnvironment = Object.fromEntries(
  envKeys.map((key) => [key, process.env[key]])
);
const originalFetch = globalThis.fetch;
const fanId = "000000000000000000000001";
const secondFanId = "000000000000000000000002";
const adminId = "000000000000000000000004";
const userRecords = new Map(
  [
    [fanId, "Rahiman", "fan"],
    [secondFanId, "Second Fan", "fan"],
    [adminId, "Admin", "admin"]
  ].map(([id, name, role]) => [
    id,
    {
      _id: new mongoose.Types.ObjectId(id),
      id,
      name,
      email: `${role}-${id.slice(-2)}@private.test`,
      role
    }
  ])
);

for (const [key, value] of Object.entries({
  JWT_SECRET: jwtSecret,
  JWT_EXPIRES_IN: "1h",
  NODE_ENV: "test",
  REDIS_URL: "",
  AI_PROVIDER: "openai",
  AI_API_KEY: "test-only-moderation-key",
  AI_BASE_URL: "https://moderation.invalid/v1",
  AI_MODEL: "test-moderation-model",
  AI_MODERATION_TIMEOUT_MS: "1000",
  AI_ASK_MATCH_TIMEOUT_MS: "1000"
})) {
  process.env[key] = value;
}

const createQuery = (getValue) => {
  let value = getValue();
  return {
    select() {
      return this;
    },
    sort(sortOrder) {
      const direction = sortOrder.createdAt;
      value = [...value].sort((first, second) => {
        const timeOrder = first.createdAt - second.createdAt;
        const order =
          timeOrder ||
          first._id.toString().localeCompare(second._id.toString());
        return order * direction;
      });
      return this;
    },
    limit(limit) {
      value = value.slice(0, limit);
      return this;
    },
    lean() {
      return Promise.resolve(value);
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    }
  };
};

const matchesHistoryFilter = (message, filter) => {
  if (
    message.matchId !== filter.matchId ||
    message.moderationStatus !== filter.moderationStatus
  ) {
    return false;
  }
  if (!filter.$or) {
    return true;
  }

  return filter.$or.some((condition) => {
    if (condition.createdAt?.$lt) {
      return message.createdAt < condition.createdAt.$lt;
    }
    return (
      message.createdAt.getTime() === condition.createdAt.getTime() &&
      message._id.toString() < condition._id.$lt.toString()
    );
  });
};

let app;
let ChatMessage;
let ChatRateLimit;
let User;
let Match;
let moderateChatMessage;
let consumeChatMessageSlot;
let server;
let baseUrl;
let savedMessages = [];
let rateLimitTimestamps = new Map();
let rateLimitQueue = Promise.resolve();
let moderationDecision = { allowed: true, reason: null };
let moderationFailure = null;
let moderationCalls = 0;
let originalMethods;

const nativeFetch = originalFetch;

const resetState = () => {
  savedMessages = [];
  rateLimitTimestamps = new Map();
  rateLimitQueue = Promise.resolve();
  moderationDecision = { allowed: true, reason: null };
  moderationFailure = null;
  moderationCalls = 0;
};

const tokenFor = (userId) =>
  jwt.sign({ sub: userId }, jwtSecret, { expiresIn: "1h" });

const postChat = async (body, userId = fanId) => {
  const headers = { "content-type": "application/json" };
  if (userId) {
    headers.authorization = `Bearer ${tokenFor(userId)}`;
  }

  const response = await nativeFetch(`${baseUrl}/api/matches/demo/chat`, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });
  return { response, body: await response.json() };
};

before(async () => {
  const [
    appModule,
    chatMessageModule,
    chatRateLimitModule,
    userModule,
    matchModule,
    moderationModule,
    rateLimitModule
  ] = await Promise.all([
    import("../app.js"),
    import("../models/ChatMessage.js"),
    import("../models/ChatRateLimit.js"),
    import("../models/User.js"),
    import("../models/Match.js"),
    import("../services/ai/moderationService.js"),
    import("../services/chatRateLimitService.js")
  ]);
  app = appModule.default;
  ChatMessage = chatMessageModule.default;
  ChatRateLimit = chatRateLimitModule.default;
  User = userModule.default;
  Match = matchModule.default;
  moderateChatMessage = moderationModule.moderateChatMessage;
  consumeChatMessageSlot = rateLimitModule.consumeChatMessageSlot;
  originalMethods = {
    userFindById: User.findById,
    userFind: User.find,
    matchExists: Match.exists,
    chatCreate: ChatMessage.create,
    chatFind: ChatMessage.find,
    chatFindOne: ChatMessage.findOne,
    limitUpdateOne: ChatRateLimit.updateOne,
    limitFindOneAndUpdate: ChatRateLimit.findOneAndUpdate
  };

  User.findById = (id) =>
    createQuery(() => userRecords.get(id.toString()) || null);
  User.find = ({ _id }) =>
    createQuery(() => {
      const ids = new Set(_id.$in.map((value) => value.toString()));
      return [...userRecords.values()]
        .filter((user) => ids.has(user._id.toString()))
        .map(({ _id: userObjectId, name }) => ({
          _id: userObjectId,
          name
        }));
    });
  Match.exists = async ({ matchId }) =>
    matchId === "demo" ? { _id: new mongoose.Types.ObjectId() } : null;

  ChatMessage.create = async (values) => {
    const now = new Date();
    const savedMessage = {
      ...values,
      _id: new mongoose.Types.ObjectId(),
      userId: new mongoose.Types.ObjectId(values.userId),
      createdAt: now,
      updatedAt: now
    };
    savedMessages.push(savedMessage);
    return savedMessage;
  };
  ChatMessage.find = (filter) =>
    createQuery(() =>
      savedMessages.filter((message) =>
        matchesHistoryFilter(message, filter)
      )
    );
  ChatMessage.findOne = (filter) =>
    createQuery(
      () =>
        savedMessages.find(
          (message) =>
            message._id.toString() === filter._id.toString() &&
            message.matchId === filter.matchId &&
            message.moderationStatus === filter.moderationStatus
        ) || null
    );

  ChatRateLimit.updateOne = async ({ _id: userId }) => {
    const key = userId.toString();
    if (!rateLimitTimestamps.has(key)) {
      rateLimitTimestamps.set(key, []);
    }
    return { acknowledged: true };
  };
  ChatRateLimit.findOneAndUpdate = (filter) => {
    const operation = rateLimitQueue.then(() => {
      const key = filter._id.toString();
      const now = Date.now();
      const recent = (rateLimitTimestamps.get(key) || []).filter(
        (timestamp) => now - timestamp < 10_000
      );
      if (recent.length >= 5) {
        rateLimitTimestamps.set(key, recent);
        return null;
      }

      recent.push(now);
      rateLimitTimestamps.set(key, recent);
      return { _id: new mongoose.Types.ObjectId() };
    });
    rateLimitQueue = operation.then(
      () => undefined,
      () => undefined
    );
    return createQuery(() => operation);
  };

  globalThis.fetch = async (_url, options) => {
    moderationCalls += 1;
    if (moderationFailure) {
      throw moderationFailure;
    }
    const request = JSON.parse(options.body);
    assert.equal(request.model, "test-moderation-model");
    assert.equal(options.headers.authorization, "Bearer test-only-moderation-key");
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify(moderationDecision)
            }
          }
        ]
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }

  User.findById = originalMethods.userFindById;
  User.find = originalMethods.userFind;
  Match.exists = originalMethods.matchExists;
  ChatMessage.create = originalMethods.chatCreate;
  ChatMessage.find = originalMethods.chatFind;
  ChatMessage.findOne = originalMethods.chatFindOne;
  ChatRateLimit.updateOne = originalMethods.limitUpdateOne;
  ChatRateLimit.findOneAndUpdate = originalMethods.limitFindOneAndUpdate;
  globalThis.fetch = originalFetch;

  for (const key of envKeys) {
    if (originalEnvironment[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = originalEnvironment[key];
    }
  }
});

test("saves a trimmed message after approval without exposing private user data", async () => {
  resetState();
  const { response, body } = await postChat({ text: "  Great boundary!  " });

  assert.equal(response.status, 201);
  assert.equal(body.success, true);
  assert.equal(body.chatMessage.text, "Great boundary!");
  assert.equal(body.chatMessage.user.name, "Rahiman");
  assert.equal(body.chatMessage.matchId, "demo");
  assert.equal(savedMessages.length, 1);
  assert.equal(savedMessages[0].moderationStatus, "approved");
  assert.equal(moderationCalls, 1);
  assert.equal(JSON.stringify(body).includes("@private.test"), false);
  assert.equal(JSON.stringify(body).includes("moderation-key"), false);
});

test("rejects empty, oversized, and malformed message bodies", async () => {
  resetState();
  const empty = await postChat({ text: " \t " });
  const oversized = await postChat({ text: "x".repeat(501) });
  const malformed = await postChat({ text: "valid", role: "admin" });

  assert.equal(empty.response.status, 400);
  assert.equal(oversized.response.status, 400);
  assert.equal(malformed.response.status, 400);
  assert.equal(moderationCalls, 0);
  assert.equal(savedMessages.length, 0);
});

test("returns 404 for an unknown match", async () => {
  resetState();
  const response = await nativeFetch(
    `${baseUrl}/api/matches/missing/chat`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${tokenFor(fanId)}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ text: "Is this match available?" })
    }
  );

  assert.equal(response.status, 404);
  assert.equal(moderationCalls, 0);
  assert.equal(savedMessages.length, 0);
});

test("requires authentication and denies admin chat submissions", async () => {
  resetState();
  const unauthenticated = await postChat({ text: "Hello" }, null);
  const admin = await postChat({ text: "Hello" }, adminId);

  assert.equal(unauthenticated.response.status, 401);
  assert.equal(admin.response.status, 403);
  assert.equal(moderationCalls, 0);
  assert.equal(savedMessages.length, 0);
});

test("allows five messages in ten seconds and rejects the sixth with 429", async () => {
  resetState();
  const results = [];
  for (let index = 0; index < 6; index += 1) {
    results.push(await postChat({ text: `Message ${index}` }));
  }

  assert.deepEqual(
    results.map(({ response }) => response.status),
    [201, 201, 201, 201, 201, 429]
  );
  assert.equal(results[5].response.headers.get("retry-after"), "10");
  assert.equal(savedMessages.length, 5);
  assert.equal(moderationCalls, 5);
});

test("concurrent submissions cannot exceed the per-user limit", async () => {
  resetState();
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, index) =>
      postChat({ text: `Concurrent ${index}` }, secondFanId)
    )
  );
  const statuses = results.map(({ response }) => response.status);

  assert.equal(statuses.filter((status) => status === 201).length, 5);
  assert.equal(statuses.filter((status) => status === 429).length, 3);
  assert.equal(savedMessages.length, 5);
  assert.equal(moderationCalls, 5);
});

test("returns the specified 422 response and does not persist blocked content", async () => {
  resetState();
  moderationDecision = { allowed: false, reason: "Abusive language" };
  const { response, body } = await postChat({ text: "Moderation test" });

  assert.equal(response.status, 422);
  assert.deepEqual(body, {
    success: false,
    message: "Your message was blocked by moderation."
  });
  assert.equal(savedMessages.length, 0);
});

test("AI moderation times out and provider failures return a safe error", async () => {
  const config = {
    apiKey: "test-key",
    baseUrl: "https://moderation.invalid/v1",
    model: "test-model",
    timeoutMs: 5,
    fetchImpl: (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          { once: true }
        );
      })
  };

  await assert.rejects(
    moderateChatMessage("A message", config),
    (error) =>
      error.statusCode === 503 &&
      error.message === "Chat moderation is temporarily unavailable."
  );

  await assert.rejects(
    moderateChatMessage("A message", {
      ...config,
      timeoutMs: 100,
      fetchImpl: async () => {
        throw new Error("provider secret details");
      }
    }),
    (error) =>
      error.statusCode === 503 &&
      error.message === "Chat moderation is temporarily unavailable." &&
      !error.message.includes("provider secret")
  );
});

test("rejects malformed AI decisions instead of allowing the message", async () => {
  await assert.rejects(
    moderateChatMessage("A message", {
      apiKey: "test-key",
      baseUrl: "https://moderation.invalid/v1",
      model: "test-model",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({ allowed: true, reason: "unclear" })
                }
              }
            ]
          }),
          { status: 200 }
        )
    }),
    (error) => error.statusCode === 503
  );
});

test("chat history is approved-only, paginated, chronological, and privacy-safe", async () => {
  resetState();
  await postChat({ text: "First" });
  await postChat({ text: "Second" });
  await postChat({ text: "Third" });

  const firstResponse = await nativeFetch(
    `${baseUrl}/api/matches/demo/chat?limit=2`
  );
  const firstPage = await firstResponse.json();
  assert.equal(firstResponse.status, 200);
  assert.deepEqual(
    firstPage.messages.map((message) => message.text),
    ["Second", "Third"]
  );
  assert.ok(firstPage.nextCursor);
  assert.equal(JSON.stringify(firstPage).includes("@private.test"), false);

  const secondResponse = await nativeFetch(
    `${baseUrl}/api/matches/demo/chat?limit=2&before=${firstPage.nextCursor}`
  );
  const secondPage = await secondResponse.json();
  assert.equal(secondResponse.status, 200);
  assert.deepEqual(
    secondPage.messages.map((message) => message.text),
    ["First"]
  );
  assert.equal(secondPage.nextCursor, null);
});

test("rate-limit storage uses an atomic MongoDB window update and expiry index", async () => {
  const calls = {};
  const originalUpdateOne = ChatRateLimit.updateOne;
  const originalFindOneAndUpdate = ChatRateLimit.findOneAndUpdate;
  ChatRateLimit.updateOne = async (...args) => {
    calls.initialize = args;
    return { acknowledged: true };
  };
  ChatRateLimit.findOneAndUpdate = (filter, update, options) => {
    calls.filter = filter;
    calls.update = update;
    calls.options = options;
    return createQuery(() => ({ _id: new mongoose.Types.ObjectId() }));
  };

  try {
    assert.equal(
      await consumeChatMessageSlot(
        new mongoose.Types.ObjectId(fanId),
        new Date("2026-12-22T12:00:00.000Z")
      ),
      true
    );
    assert.equal(calls.initialize[2].upsert, true);
    assert.ok(calls.filter.$expr);
    assert.ok(calls.update[0].$set.timestamps.$concatArrays);
    assert.equal(calls.options.timestamps, false);
    assert.equal(calls.options.updatePipeline, true);
    assert.ok(
      ChatRateLimit.schema.indexes().some(
        ([keys, options]) =>
          keys.updatedAt === 1 && options.expireAfterSeconds === 3600
      )
    );
  } finally {
    ChatRateLimit.updateOne = originalUpdateOne;
    ChatRateLimit.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("chat message schema validates text and indexes match history", () => {
  const textPath = ChatMessage.schema.path("text");
  assert.equal(textPath.options.maxlength, 500);
  assert.ok(
    ChatMessage.schema.indexes().some(
      ([keys]) =>
        keys.matchId === 1 &&
        keys.moderationStatus === 1 &&
        keys.createdAt === -1
    )
  );
});