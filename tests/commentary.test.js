import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { once } from "node:events";
import mongoose from "mongoose";

const originalMethods = {};
const originalEnvironment = {
  NODE_ENV: process.env.NODE_ENV
};
process.env.NODE_ENV = "test";

const makeQuery = (getValue) => {
  let value = getValue();
  return {
    select() {
      return this;
    },
    sort(sortOrder) {
      const direction = sortOrder.ballSeq;
      value = [...value].sort(
        (first, second) =>
          (first.ballSeq - second.ballSeq) * direction
      );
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

const makeEvent = (overrides = {}) => ({
  matchId: "demo",
  match: {
    title: "Demo Match",
    teamA: "Harbor Hawks",
    teamB: "Valley Strikers"
  },
  innings: 1,
  over: 2,
  ball: 1,
  batter: "Batter A",
  bowler: "Bowler A",
  runs: 4,
  extras: 0,
  extrasType: null,
  totalRuns: 4,
  isWicket: false,
  wicketType: null,
  scoreboard: { innings: 1, runs: 24, wickets: 1, overs: "2.1" },
  recentCommentary: [],
  ...overrides
});

const waitForCondition = async (predicate, timeoutMs = 1000) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Timed out waiting for commentary job state");
};

const makeFakeModels = () => {
  const balls = [
    {
      matchId: "demo",
      seq: 12,
      innings: 1,
      over: 1,
      ball: 1,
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
  ];
  const commentaries = [];
  const match = {
    matchId: "demo",
    title: "Demo Match",
    teamA: "Harbor Hawks",
    teamB: "Valley Strikers"
  };
  const ballModel = {
    findOne: (filter) =>
      makeQuery(
        () =>
          balls.find(
            (ball) => ball.matchId === filter.matchId && ball.seq === filter.seq
          ) || null
      ),
    aggregate: async (pipeline) => {
      const match = pipeline[0].$match;
      const eligible = balls.filter(
        (ball) =>
          ball.matchId === match.matchId &&
          ball.innings === match.innings &&
          ball.seq <= match.seq.$lte
      );
      return [
        {
          runs: eligible.reduce((sum, ball) => sum + ball.totalRuns, 0),
          wickets: eligible.filter((ball) => ball.isWicket).length,
          legalBalls: eligible.filter((ball) => ball.isLegalDelivery).length
        }
      ];
    }
  };
  const commentaryModel = {
    find: (filter) =>
      makeQuery(() =>
        commentaries.filter((record) => {
          if (record.matchId !== filter.matchId) {
            return false;
          }
          if (filter.generationStatus === "completed") {
            return (
              record.generationStatus === "completed" &&
              record.ballSeq < filter.ballSeq.$lt
            );
          }
          if (filter.generationStatus?.$in) {
            return (
              filter.generationStatus.$in.includes(record.generationStatus) &&
              record.text !== "" &&
              (filter.ballSeq?.$lt === undefined ||
                record.ballSeq < filter.ballSeq.$lt)
            );
          }
          return false;
        })
      ),
    findOne: (filter) =>
      makeQuery(
        () =>
          commentaries.find(
            (record) =>
              record.matchId === filter.matchId &&
              record.ballSeq === filter.ballSeq
          ) || null
      ),
    findOneAndUpdate: async (_filter, update) => {
      const now = new Date();
      const record = commentaries.find((item) => {
        if (item.generationStatus === "pending") {
          return !item.nextAttemptAt || item.nextAttemptAt <= now;
        }
        return (
          item.generationStatus === "processing" &&
          (!item.leaseExpiresAt || item.leaseExpiresAt <= now)
        );
      });
      if (!record) {
        return null;
      }
      Object.assign(record, update.$set);
      record.attemptCount += update.$inc.attemptCount;
      return { ...record };
    },
    updateOne: async (filter, update, options = {}) => {
      let record = commentaries.find(
        (item) =>
          item.matchId === filter.matchId && item.ballSeq === filter.ballSeq
      );
      if (!record && options.upsert) {
        const now = new Date();
        record = {
          ...update.$setOnInsert,
          _id: new mongoose.Types.ObjectId(),
          text: "",
          provider: "configured-ai",
          createdAt: now,
          updatedAt: now
        };
        commentaries.push(record);
        return { matchedCount: 0, upsertedCount: 1 };
      }
      if (!record) {
        record = commentaries.find((item) => {
          if (
            filter._id &&
            item._id.toString() !== filter._id.toString()
          ) {
            return false;
          }
          if (
            filter.generationStatus &&
            item.generationStatus !== filter.generationStatus
          ) {
            return false;
          }
          if (filter.leaseToken && item.leaseToken !== filter.leaseToken) {
            return false;
          }
          if (
            filter.leaseExpiresAt?.$gt &&
            item.leaseExpiresAt <= filter.leaseExpiresAt.$gt
          ) {
            return false;
          }
          return true;
        });
      }
      if (!record) {
        return { matchedCount: 0 };
      }
      Object.assign(record, update.$set || {}, { updatedAt: new Date() });
      for (const field of Object.keys(update.$unset || {})) {
        delete record[field];
      }
      return { matchedCount: 1 };
    }
  };
  const matchModel = {
    findOne: ({ matchId }) =>
      makeQuery(() => (match.matchId === matchId ? match : null)),
    exists: async ({ matchId }) =>
      match.matchId === matchId ? { _id: new mongoose.Types.ObjectId() } : null
  };

  return { balls, commentaries, ballModel, commentaryModel, matchModel };
};

let app;
let Commentary;
let Match;
let baseUrl;
let server;
let getRecentCommentary;
let generateCommentaryText;
let createFallbackCommentary;
let createCommentaryService;
let requestAiCompletion;

before(async () => {
  const [
    appModule,
    commentaryModel,
    matchModel,
    commentaryService,
    providerModule
  ] = await Promise.all([
    import("../app.js"),
    import("../models/Commentary.js"),
    import("../models/Match.js"),
    import("../services/ai/commentaryService.js"),
    import("../services/ai/aiProvider.js")
  ]);
  app = appModule.default;
  Commentary = commentaryModel.default;
  Match = matchModel.default;
  getRecentCommentary = commentaryService.getRecentCommentary;
  generateCommentaryText = commentaryService.generateCommentaryText;
  createFallbackCommentary = commentaryService.createFallbackCommentary;
  createCommentaryService = commentaryService.createCommentaryService;
  requestAiCompletion = providerModule.requestAiCompletion;

  originalMethods.commentaryFind = Commentary.find;
  originalMethods.matchExists = Match.exists;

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
  Commentary.find = originalMethods.commentaryFind;
  Match.exists = originalMethods.matchExists;

  if (originalEnvironment.NODE_ENV === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = originalEnvironment.NODE_ENV;
  }
});

test("generates short commentary using the supplied event and scoreboard only", async () => {
  const event = makeEvent();
  let request;
  const text = await generateCommentaryText(event, {
    complete: async (value) => {
      request = value;
      return "Batter A threads the covers for four.";
    }
  });

  assert.equal(text, "Batter A threads the covers for four.");
  const input = JSON.parse(request.messages[1].content);
  assert.equal(input.matchId, "demo");
  assert.equal(input.scoreboard.runs, 24);
  assert.equal(input.batter, "Batter A");
  assert.match(request.messages[0].content, /Never invent names/);
});

test("fallback commentary handles sixes, fours, wickets, dots, and extras", () => {
  assert.match(
    createFallbackCommentary(
      makeEvent({ runs: 6, totalRuns: 6, batter: "Batter B" })
    ),
    /Batter B.*six/
  );
  assert.match(
    createFallbackCommentary(makeEvent({ runs: 4, totalRuns: 4 })),
    /boundary for four/
  );
  assert.match(
    createFallbackCommentary(
      makeEvent({ isWicket: true, wicketType: "caught" })
    ),
    /Wicket!.*caught/
  );
  assert.equal(
    createFallbackCommentary(makeEvent({ runs: 0, totalRuns: 0 })),
    "No run from the delivery."
  );
  assert.match(
    createFallbackCommentary(
      makeEvent({
        runs: 0,
        extras: 1,
        extrasType: "wide",
        totalRuns: 1
      })
    ),
    /wide adds 1 run/
  );
});

test("fallback commentary handles missing player information", () => {
  const text = createFallbackCommentary(
    makeEvent({ batter: null, bowler: null, runs: 6, totalRuns: 6 })
  );

  assert.match(text, /The batter/);
  assert.equal(text.includes("undefined"), false);
});

test("provider timeout and provider failure are converted to safe errors", async () => {
  const config = {
    messages: [{ role: "user", content: "Commentary test" }],
    apiKey: "test-key",
    baseUrl: "https://provider.invalid/v1",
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
    requestAiCompletion(config),
    (error) =>
      error.statusCode === 503 &&
      error.message === "AI provider is temporarily unavailable."
  );
  await assert.rejects(
    requestAiCompletion({
      ...config,
      timeoutMs: 100,
      fetchImpl: async () => {
        throw new Error("private provider response");
      }
    }),
    (error) =>
      error.statusCode === 503 &&
      !error.message.includes("private provider")
  );
});

test("commentary processing is asynchronous and uses persisted ball data", async () => {
  const models = makeFakeModels();
  let signalStarted;
  const started = new Promise((resolve) => {
    signalStarted = resolve;
  });
  let releaseProvider;
  const workerErrors = [];
  const readyMessages = [];
  const service = createCommentaryService({
    ...models,
    workerCount: 1,
    logError: (error) => workerErrors.push(error),
    onCommentaryReady: (message) => {
      assert.equal(models.commentaries[0].generationStatus, "completed");
      assert.equal(
        models.commentaries[0].text,
        "A cover drive races away for four."
      );
      readyMessages.push(message);
    },
    complete: async (request) => {
      const event = JSON.parse(request.messages[1].content);
      assert.equal(event.batter, "Batter A");
      assert.equal(event.scoreboard.runs, 4);
      signalStarted();
      return new Promise((resolve) => {
        releaseProvider = resolve;
      });
    }
  });

  const result = service.enqueueBallCommentary({
    matchId: "demo",
    ballSeq: 12
  });
  assert.equal(result, true);
  await Promise.race([
    started,
    service.waitForCommentaryQueue().then(() => {
      throw new Error(
        `Commentary worker stopped before provider call: ${workerErrors
          .map(({ message }) => message)
          .join("; ")}`
      );
    })
  ]);
  assert.equal(models.commentaries[0].generationStatus, "processing");
  assert.equal(models.commentaries[0].matchId, "demo");
  assert.equal(models.commentaries[0].ballSeq, 12);
  assert.equal(models.commentaries[0].innings, 1);
  assert.equal(models.commentaries[0].over, 1);
  assert.equal(models.commentaries[0].ball, 1);

  let queueResolved = false;
  const queueFinished = service.waitForCommentaryQueue().then(() => {
    queueResolved = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(queueResolved, false);

  releaseProvider("A cover drive races away for four.");
  await queueFinished;
  assert.equal(models.commentaries[0].generationStatus, "completed");
  assert.equal(
    models.commentaries[0].text,
    "A cover drive races away for four."
  );
  assert.equal(readyMessages.length, 1);
  await service.stop();
});

test("permanently invalid persisted context fails once without an AI retry", async () => {
  const models = makeFakeModels();
  models.matchModel.findOne = () => makeQuery(() => null);
  let providerCalls = 0;
  const service = createCommentaryService({
    ...models,
    complete: async () => {
      providerCalls += 1;
      return "This must not run.";
    },
    retryDelayMs: 0,
    logError: () => {}
  });

  service.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await service.waitForCommentaryQueue();

  assert.equal(providerCalls, 0);
  assert.equal(models.commentaries[0].generationStatus, "failed");
  assert.equal(models.commentaries[0].attemptCount, 1);
  assert.equal(models.commentaries[0].lastError, "persisted-match-not-found");
  await service.stop();
});

test("provider failure stores a safe fallback with failed status", async () => {
  const models = makeFakeModels();
  let providerCalls = 0;
  const service = createCommentaryService({
    ...models,
    logError: () => {},
    retryDelayMs: 0,
    pollIntervalMs: 5,
    complete: async () => {
      providerCalls += 1;
      throw new Error("provider unavailable");
    }
  });

  service.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await service.waitForCommentaryQueue();

  assert.equal(models.commentaries.length, 1);
  assert.equal(models.commentaries[0].attemptCount, 3);
  assert.equal(models.commentaries[0].generationStatus, "failed");
  assert.equal(models.commentaries[0].provider, "fallback");
  assert.match(models.commentaries[0].text, /boundary for four/);
  assert.equal(providerCalls, 3);
  await service.stop();
});

test("duplicate events create one commentary and make one AI request", async () => {
  const models = makeFakeModels();
  let providerCalls = 0;
  const errors = [];
  const readyMessages = [];
  const service = createCommentaryService({
    ...models,
    workerCount: 2,
    logError: (error) => errors.push(error),
    onCommentaryReady: (message) => readyMessages.push(message),
    complete: async () => {
      providerCalls += 1;
      return "A crisp drive races away for four.";
    }
  });

  service.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  service.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await service.waitForCommentaryQueue();

  assert.equal(models.commentaries.length, 1);
  assert.deepEqual(errors, []);
  assert.equal(providerCalls, 1);
  assert.equal(readyMessages.length, 1);
  assert.equal(readyMessages[0].type, "commentary");
  await service.stop();
});

test("separate workers cannot claim and generate the same active job", async () => {
  const models = makeFakeModels();
  let signalStarted;
  const started = new Promise((resolve) => {
    signalStarted = resolve;
  });
  let releaseProvider;
  let providerCalls = 0;
  const firstWorker = createCommentaryService({
    ...models,
    workerId: "worker-one",
    complete: async () => {
      providerCalls += 1;
      signalStarted();
      return new Promise((resolve) => {
        releaseProvider = resolve;
      });
    },
    logError: () => {}
  });
  const secondWorker = createCommentaryService({
    ...models,
    workerId: "worker-two",
    complete: async () => {
      providerCalls += 1;
      return "This must not be generated twice.";
    },
    logError: () => {}
  });

  firstWorker.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await started;
  secondWorker.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await secondWorker.waitForCommentaryQueue();
  assert.equal(providerCalls, 1);

  releaseProvider("A cover drive races away for four.");
  await firstWorker.waitForCommentaryQueue();
  assert.equal(models.commentaries[0].generationStatus, "completed");
  assert.equal(models.commentaries[0].attemptCount, 1);
  await firstWorker.stop();
  await secondWorker.stop();
});

test("simultaneous duplicate enqueue settles on both independent workers", async () => {
  const models = makeFakeModels();
  let providerCalls = 0;
  const createWorker = (workerId) =>
    createCommentaryService({
      ...models,
      workerId,
      complete: async () => {
        providerCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return "Generated once for this saved ball.";
      },
      logError: () => {}
    });
  const firstWorker = createWorker("concurrent-worker-one");
  const secondWorker = createWorker("concurrent-worker-two");

  firstWorker.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  secondWorker.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await Promise.all([
    firstWorker.waitForCommentaryQueue(),
    secondWorker.waitForCommentaryQueue()
  ]);

  assert.equal(providerCalls, 1);
  assert.equal(models.commentaries.length, 1);
  assert.equal(models.commentaries[0].generationStatus, "completed");
  await firstWorker.stop();
  await secondWorker.stop();
});

test("a worker that loses its lease cannot complete or broadcast the job", async () => {
  const models = makeFakeModels();
  let signalStarted;
  const started = new Promise((resolve) => {
    signalStarted = resolve;
  });
  let releaseProvider;
  const broadcasts = [];
  const service = createCommentaryService({
    ...models,
    complete: async () => {
      signalStarted();
      return new Promise((resolve) => {
        releaseProvider = resolve;
      });
    },
    onCommentaryReady: (event) => broadcasts.push(event),
    logError: () => {}
  });

  service.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await started;
  models.commentaries[0].leaseToken = "replacement-lease";
  models.commentaries[0].leaseExpiresAt = new Date(Date.now() + 30000);
  releaseProvider("A stale worker must not publish.");
  await service.waitForCommentaryQueue();

  assert.equal(models.commentaries[0].generationStatus, "processing");
  assert.equal(models.commentaries[0].text, "");
  assert.deepEqual(broadcasts, []);
  await service.stop();
});

test("expired processing leases are reclaimed with a new attempt", async () => {
  const models = makeFakeModels();
  models.commentaries.push({
    matchId: "demo",
    ballSeq: 12,
    innings: 1,
    over: 1,
    ball: 1,
    text: "",
    generationStatus: "processing",
    attemptCount: 1,
    leaseOwner: "crashed-worker",
    leaseToken: "expired-token",
    leaseExpiresAt: new Date(Date.now() - 1000),
    createdAt: new Date()
  });
  const service = createCommentaryService({
    ...models,
    complete: async () => "A recovered delivery is covered.",
    logError: () => {}
  });

  service.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await service.waitForCommentaryQueue();

  assert.equal(models.commentaries.length, 1);
  assert.equal(models.commentaries[0].generationStatus, "completed");
  assert.equal(models.commentaries[0].attemptCount, 2);
  assert.equal(models.commentaries[0].leaseToken, undefined);
  await service.stop();
});

test("startup resumes persisted pending jobs without re-enqueueing a ball", async () => {
  const models = makeFakeModels();
  models.commentaries.push({
    matchId: "demo",
    ballSeq: 12,
    innings: 1,
    over: 1,
    ball: 1,
    text: "",
    generationStatus: "pending",
    attemptCount: 0,
    nextAttemptAt: new Date(Date.now() - 1000),
    createdAt: new Date()
  });
  let providerCalls = 0;
  const service = createCommentaryService({
    ...models,
    complete: async () => {
      providerCalls += 1;
      return "A saved delivery is played away.";
    },
    logError: () => {}
  });

  service.start();
  await waitForCondition(
    () => models.commentaries[0].generationStatus === "completed"
  );
  await service.waitForCommentaryQueue();

  assert.equal(providerCalls, 1);
  assert.equal(models.commentaries[0].attemptCount, 1);
  await service.stop();
});

test("completed commentary is not generated again after duplicate enqueue", async () => {
  const models = makeFakeModels();
  models.commentaries.push({
    matchId: "demo",
    ballSeq: 12,
    innings: 1,
    over: 1,
    ball: 1,
    text: "Previously generated commentary.",
    generationStatus: "completed",
    attemptCount: 1,
    createdAt: new Date()
  });
  let providerCalls = 0;
  const service = createCommentaryService({
    ...models,
    complete: async () => {
      providerCalls += 1;
      return "Duplicate generation.";
    },
    logError: () => {}
  });

  service.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await service.waitForCommentaryQueue();

  assert.equal(providerCalls, 0);
  assert.equal(models.commentaries[0].text, "Previously generated commentary.");
  await service.stop();
});

test("retry delay is applied before another AI attempt", async () => {
  const models = makeFakeModels();
  const callTimes = [];
  const service = createCommentaryService({
    ...models,
    maxAttempts: 2,
    retryDelayMs: 20,
    pollIntervalMs: 2,
    complete: async () => {
      callTimes.push(Date.now());
      if (callTimes.length === 1) {
        throw new Error("temporary provider failure");
      }
      return "The retry succeeds.";
    },
    logError: () => {}
  });

  service.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await service.waitForCommentaryQueue();

  assert.equal(callTimes.length, 2);
  assert.ok(callTimes[1] - callTimes[0] >= 15);
  assert.equal(models.commentaries[0].generationStatus, "completed");
  await service.stop();
});

test("a commentary database failure does not stop later queued jobs", async () => {
  const models = makeFakeModels();
  const updateOne = models.commentaryModel.updateOne;
  const errors = [];
  let shouldFail = true;
  models.commentaryModel.updateOne = async (...args) => {
    if (shouldFail) {
      shouldFail = false;
      throw new Error("temporary database failure");
    }
    return updateOne(...args);
  };
  const service = createCommentaryService({
    ...models,
    workerCount: 1,
    logError: (error) => errors.push(error),
    complete: async () => "A cover drive races away for four."
  });

  service.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  service.enqueueBallCommentary({ matchId: "demo", ballSeq: 12 });
  await service.waitForCommentaryQueue();

  assert.equal(errors.length, 1);
  assert.equal(models.commentaries.length, 1);
  assert.equal(models.commentaries[0].generationStatus, "completed");
  await service.stop();
});

test("commentary API paginates in chronological order and hides provider details", async () => {
  const records = [1, 2, 3].map((ballSeq) => ({
    ballSeq,
    innings: 1,
    over: 0,
    ball: ballSeq,
    text: `Commentary ${ballSeq}`,
    provider: "private-provider",
    generationStatus: "completed",
    matchId: "demo",
    createdAt: new Date(`2026-01-01T00:00:0${ballSeq}.000Z`)
  }));
  Commentary.find = (filter) =>
    makeQuery(() =>
      records.filter(
        (record) =>
          record.matchId === filter.matchId &&
          filter.generationStatus.$in.includes(record.generationStatus) &&
          record.text !== "" &&
          (filter.ballSeq?.$lt === undefined ||
            record.ballSeq < filter.ballSeq.$lt)
      )
    );
  Match.exists = async ({ matchId }) =>
    matchId === "demo" ? { _id: new mongoose.Types.ObjectId() } : null;

  const firstResponse = await fetch(
    `${baseUrl}/api/matches/demo/commentary?limit=2`
  );
  const firstPage = await firstResponse.json();
  assert.equal(firstResponse.status, 200);
  assert.deepEqual(
    firstPage.commentary.map((item) => item.ballSeq),
    [2, 3]
  );
  assert.equal(firstPage.commentary[0].over, 1);
  assert.ok(firstPage.nextCursor);
  assert.equal(JSON.stringify(firstPage).includes("private-provider"), false);

  const secondResponse = await fetch(
    `${baseUrl}/api/matches/demo/commentary?limit=2&before=${firstPage.nextCursor}`
  );
  const secondPage = await secondResponse.json();
  assert.deepEqual(
    secondPage.commentary.map((item) => item.ballSeq),
    [1]
  );
  assert.equal(secondPage.nextCursor, null);
});

test("commentary API returns an empty list and rejects unknown matches", async () => {
  Commentary.find = () => makeQuery(() => []);
  Match.exists = async ({ matchId }) =>
    matchId === "demo" ? { _id: new mongoose.Types.ObjectId() } : null;

  const emptyResponse = await fetch(
    `${baseUrl}/api/matches/demo/commentary`
  );
  const emptyBody = await emptyResponse.json();
  assert.equal(emptyResponse.status, 200);
  assert.deepEqual(emptyBody.commentary, []);

  const missingResponse = await fetch(
    `${baseUrl}/api/matches/missing/commentary`
  );
  assert.equal(missingResponse.status, 404);
});

test("commentary schema enforces one record per saved ball", () => {
  assert.ok(
    Commentary.schema.indexes().some(
      ([keys, options]) =>
        keys.matchId === 1 &&
        keys.ballSeq === 1 &&
        options.unique === true
    )
  );
  assert.deepEqual(
    Commentary.schema.path("generationStatus").enumValues,
    ["pending", "processing", "completed", "failed"]
  );
  assert.ok(Commentary.schema.path("attemptCount"));
  assert.ok(Commentary.schema.path("leaseExpiresAt"));
});
