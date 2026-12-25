import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { once } from "node:events";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import Prediction from "../models/Prediction.js";
import User from "../models/User.js";

const testSecret = "isolated-prediction-tests-secret-with-more-than-32-bytes";
const envKeys = ["JWT_SECRET", "JWT_EXPIRES_IN", "NODE_ENV"];
const originalEnvironment = Object.fromEntries(
  envKeys.map((key) => [key, process.env[key]])
);
const fanId = "000000000000000000000001";
const tieFanId = "000000000000000000000002";
const thirdFanId = "000000000000000000000003";

process.env.JWT_SECRET = testSecret;
process.env.JWT_EXPIRES_IN = "1h";
process.env.NODE_ENV = "test";

const makeQuery = (result) => ({
  select() {
    return this;
  },
  session() {
    return this;
  },
  lean() {
    return Promise.resolve(result);
  },
  then(resolve, reject) {
    return Promise.resolve(result).then(resolve, reject);
  }
});

const users = new Map([
  [
    fanId,
    {
      _id: new mongoose.Types.ObjectId(fanId),
      id: fanId,
      name: "Rahiman",
      email: "private@example.test",
      role: "fan"
    }
  ],
  [
    tieFanId,
    {
      _id: new mongoose.Types.ObjectId(tieFanId),
      id: tieFanId,
      name: "Second Fan",
      email: "also-private@example.test",
      role: "fan"
    }
  ],
  [
    thirdFanId,
    {
      _id: new mongoose.Types.ObjectId(thirdFanId),
      id: thirdFanId,
      name: "Third Fan",
      email: "hidden@example.test",
      role: "fan"
    }
  ],
  [
    "000000000000000000000004",
    {
      _id: new mongoose.Types.ObjectId("000000000000000000000004"),
      id: "000000000000000000000004",
      name: "Admin",
      email: "admin-private@example.test",
      role: "admin"
    }
  ]
]);

let app;
let server;
let baseUrl;
let predictionService;
let originalMethods;
let store;
let transactionTail = Promise.resolve();

const resetStore = ({
  match = {
    matchId: "demo",
    status: "live",
    currentInnings: 1,
    legalBalls: 0,
    predictionLockVersion: 0,
    simulationState: { oversLimit: 3, inningsLimit: 2 }
  },
  balls = [],
  predictions = []
} = {}) => {
  store = { match, balls, predictions };
  transactionTail = Promise.resolve();
};

const copyStore = () => ({
  match: store.match ? { ...store.match, simulationState: { ...store.match.simulationState } } : null,
  balls: store.balls.map((ball) => ({ ...ball })),
  predictions: store.predictions.map((prediction) => ({ ...prediction }))
});

const restoreStore = (snapshot) => {
  store.match = snapshot.match;
  store.balls = snapshot.balls;
  store.predictions = snapshot.predictions;
};

const makeSession = async () => ({
  withTransaction: async (operation) => {
    const previous = transactionTail;
    let release;
    transactionTail = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    const snapshot = copyStore();

    try {
      return await operation();
    } catch (error) {
      restoreStore(snapshot);
      throw error;
    } finally {
      release();
    }
  },
  endSession: async () => {}
});

const installModelMocks = () => {
  Match.findOne = ({ matchId }) =>
    makeQuery(
      store.match?.matchId === matchId
        ? {
            ...store.match,
            simulationState: { ...store.match.simulationState }
          }
        : null
    );
  Match.exists = async ({ matchId }) =>
    store.match?.matchId === matchId ? { _id: matchId } : null;
  Match.findOneAndUpdate = (filter, update) => {
    const inningsAllowed = filter.$or.some((condition) => {
      if (condition.currentInnings?.$lt !== undefined) {
        return store.match.currentInnings < condition.currentInnings.$lt;
      }
      return (
        store.match.currentInnings === condition.currentInnings &&
        store.match.legalBalls <= condition.legalBalls.$lte
      );
    });

    if (
      !store.match ||
      store.match.matchId !== filter.matchId ||
      store.match.status !== filter.status ||
      !inningsAllowed
    ) {
      return makeQuery(null);
    }

    store.match.predictionLockVersion =
      (store.match.predictionLockVersion || 0) +
      update.$inc.predictionLockVersion;
    return makeQuery({ _id: "demo" });
  };
  Match.updateOne = async () => ({ matchedCount: 1 });

  Ball.findOne = ({ matchId, innings, over }) =>
    makeQuery(
      store.balls.find(
        (ball) =>
          ball.matchId === matchId &&
          ball.innings === innings &&
          ball.over === over
      ) || null
    );
  Ball.aggregate = (pipeline = []) => ({
    session: async () => {
      const matchFilter = pipeline[0]?.$match || {
        matchId: "demo",
        innings: 1,
        over: 0
      };
      const selectedBalls = store.balls.filter(
        (ball) =>
          ball.matchId === matchFilter.matchId &&
          ball.innings === matchFilter.innings &&
          ball.over === matchFilter.over
      );
      if (selectedBalls.length === 0) {
        return [];
      }
      return [
        {
          totalRuns: selectedBalls.reduce(
            (total, ball) =>
              total +
              (ball.totalRuns ??
                (ball.runs || 0) + (ball.extras || 0)),
            0
          ),
          deliveryCount: selectedBalls.length,
          legalBalls: selectedBalls.filter(
            (ball) =>
              ball.isLegalDelivery !== false &&
              ball.extrasType !== "wide" &&
              ball.extrasType !== "no-ball"
          ).length
        }
      ];
    }
  });

  Prediction.findOne = ({ userId, matchId, innings, over }) =>
    makeQuery(
      store.predictions.find(
        (prediction) =>
          String(prediction.userId) === String(userId) &&
          prediction.matchId === matchId &&
          prediction.innings === innings &&
          prediction.over === over
      ) || null
    );
  Prediction.create = async ([data]) => {
    const duplicate = store.predictions.some(
      (prediction) =>
        String(prediction.userId) === String(data.userId) &&
        prediction.matchId === data.matchId &&
        prediction.innings === data.innings &&
        prediction.over === data.over
    );
    if (duplicate) {
      const error = new Error("duplicate prediction");
      error.code = 11000;
      throw error;
    }

    const id = new mongoose.Types.ObjectId();
    const now = new Date();
    const prediction = {
      _id: id,
      id: id.toString(),
      ...data,
      createdAt: now,
      updatedAt: now
    };
    store.predictions.push(prediction);
    return [prediction];
  };
  Prediction.find = ({ userId, matchId, innings, over, status }) => {
    const filtered = store.predictions
      .filter(
        (prediction) =>
          (userId === undefined ||
            String(prediction.userId) === String(userId)) &&
          prediction.matchId === matchId &&
          (innings === undefined || prediction.innings === innings) &&
          (over === undefined || prediction.over === over) &&
          (status === undefined || prediction.status === status)
      )
      .map((prediction) => ({ ...prediction }));
    const query = makeQuery(filtered);
    query.sort = (spec = {}) => {
      const entries = Object.entries(spec);
      filtered.sort((a, b) => {
        for (const [key, dir] of entries) {
          const av = a[key] instanceof Date ? a[key].getTime() : a[key];
          const bv = b[key] instanceof Date ? b[key].getTime() : b[key];
          if (av !== bv) return av < bv ? -dir : dir;
        }
        return 0;
      });
      return query;
    };
    return query;
  };
  Prediction.bulkWrite = async (operations) => {
    let modifiedCount = 0;
    for (const { updateOne } of operations) {
      const prediction = store.predictions.find(
        (item) =>
          String(item._id) === String(updateOne.filter._id) &&
          item.status === updateOne.filter.status
      );
      if (prediction) {
        Object.assign(prediction, updateOne.update.$set);
        modifiedCount += 1;
      }
    }
    return { modifiedCount };
  };
  Prediction.aggregate = async () => {
    const grouped = new Map();
    for (const prediction of store.predictions) {
      if (prediction.matchId !== "demo" || prediction.status !== "scored") {
        continue;
      }
      const key = String(prediction.userId);
      const entry = grouped.get(key) || { totalPoints: 0, predictionsCount: 0 };
      entry.totalPoints += prediction.points;
      entry.predictionsCount += 1;
      grouped.set(key, entry);
    }

    return [...grouped.entries()]
      .sort(
        ([firstId, first], [secondId, second]) =>
          second.totalPoints - first.totalPoints ||
          firstId.localeCompare(secondId)
      )
      .map(([id, totals]) => ({
        name: users.get(id)?.name,
        ...totals
      }))
      .filter((entry) => entry.name);
  };
  User.findById = (id) => makeQuery(users.get(id.toString()) || null);
};

const listen = async (application) => {
  const instance = application.listen(0, "127.0.0.1");
  await once(instance, "listening");
  return {
    server: instance,
    baseUrl: `http://127.0.0.1:${instance.address().port}`
  };
};

const tokenFor = (userId) =>
  jwt.sign({ sub: userId }, testSecret, { expiresIn: "1h" });

const postPrediction = async (
  body,
  token = tokenFor(fanId),
  matchId = "demo"
) => {
  const response = await fetch(
    `${baseUrl}/api/matches/${matchId}/predictions`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(body)
    }
  );
  return { response, body: await response.json() };
};

before(async () => {
  const [appModule, predictionServiceModule] = await Promise.all([
    import("../app.js"),
    import("../services/predictionService.js")
  ]);
  app = appModule.default;
  predictionService = predictionServiceModule;
  originalMethods = {
    matchFindOne: Match.findOne,
    matchExists: Match.exists,
    matchFindOneAndUpdate: Match.findOneAndUpdate,
    matchUpdateOne: Match.updateOne,
    ballFindOne: Ball.findOne,
    ballAggregate: Ball.aggregate,
    predictionFindOne: Prediction.findOne,
    predictionCreate: Prediction.create,
    predictionFind: Prediction.find,
    predictionBulkWrite: Prediction.bulkWrite,
    predictionAggregate: Prediction.aggregate,
    userFindById: User.findById,
    startSession: mongoose.startSession
  };
  installModelMocks();
  mongoose.startSession = makeSession;
  resetStore();
  const listening = await listen(app);
  server = listening.server;
  baseUrl = listening.baseUrl;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }

  Match.findOne = originalMethods.matchFindOne;
  Match.exists = originalMethods.matchExists;
  Match.findOneAndUpdate = originalMethods.matchFindOneAndUpdate;
  Match.updateOne = originalMethods.matchUpdateOne;
  Ball.findOne = originalMethods.ballFindOne;
  Ball.aggregate = originalMethods.ballAggregate;
  Prediction.findOne = originalMethods.predictionFindOne;
  Prediction.create = originalMethods.predictionCreate;
  Prediction.find = originalMethods.predictionFind;
  Prediction.bulkWrite = originalMethods.predictionBulkWrite;
  Prediction.aggregate = originalMethods.predictionAggregate;
  User.findById = originalMethods.userFindById;
  mongoose.startSession = originalMethods.startSession;

  for (const key of envKeys) {
    if (originalEnvironment[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = originalEnvironment[key];
    }
  }
});

test("submits a valid pending fan prediction", async () => {
  resetStore();
  const { response, body } = await postPrediction({
    innings: 1,
    over: 1,
    bucket: "6-10"
  });

  assert.equal(response.status, 201);
  assert.equal(body.prediction.bucket, "6-10");
  assert.equal(body.prediction.points, 0);
  assert.equal(body.prediction.status, "pending");
  assert.equal(store.predictions.length, 1);
});

test("rejects invalid bucket and client-assigned scoring fields", async () => {
  resetStore();
  const invalidBucket = await postPrediction({
    innings: 1,
    over: 1,
    bucket: "5-10"
  });
  const assignedPoints = await postPrediction({
    innings: 1,
    over: 1,
    bucket: "6-10",
    points: 99,
    status: "scored"
  });

  assert.equal(invalidBucket.response.status, 400);
  assert.equal(assignedPoints.response.status, 400);
  assert.equal(store.predictions.length, 0);
});

test("rejects duplicate and concurrent submissions for the same fan and over", async () => {
  resetStore();
  const request = {
    innings: 1,
    over: 1,
    bucket: "0-5"
  };
  const responses = await Promise.all([
    postPrediction(request),
    postPrediction(request)
  ]);

  assert.deepEqual(
    responses.map(({ response }) => response.status).sort(),
    [201, 409]
  );
  assert.equal(store.predictions.length, 1);

  const duplicate = await postPrediction(request);
  assert.equal(duplicate.response.status, 409);
});

test("locks an over after even an illegal first delivery and scopes locks by innings", async () => {
  resetStore({
    balls: [
      {
        matchId: "demo",
        innings: 1,
        over: 0,
        isLegalDelivery: false,
        extrasType: "wide"
      }
    ]
  });
  const locked = await postPrediction({
    innings: 1,
    over: 1,
    bucket: "0-5"
  });
  assert.equal(locked.response.status, 409);

  store.match.currentInnings = 2;
  store.match.legalBalls = 0;
  const nextInnings = await postPrediction({
    innings: 2,
    over: 1,
    bucket: "6-10"
  });
  assert.equal(nextInnings.response.status, 201);
});

test("requires authentication and denies admin prediction submissions", async () => {
  resetStore();
  const missingToken = await postPrediction(
    { innings: 1, over: 1, bucket: "0-5" },
    null
  );
  const adminToken = tokenFor("000000000000000000000004");
  const admin = await postPrediction(
    { innings: 1, over: 1, bucket: "0-5" },
    adminToken
  );

  assert.equal(missingToken.response.status, 401);
  assert.equal(admin.response.status, 403);
  assert.equal(store.predictions.length, 0);
});

test("validates match state and innings/over bounds", async () => {
  resetStore({ match: { ...store.match, status: "scheduled" } });
  const notLive = await postPrediction({
    innings: 1,
    over: 1,
    bucket: "0-5"
  });
  assert.equal(notLive.response.status, 409);

  resetStore();
  const invalidValues = await postPrediction({
    innings: 0,
    over: 0,
    bucket: "0-5"
  });
  assert.equal(invalidValues.response.status, 400);

  const unknownMatch = await postPrediction(
    { innings: 1, over: 1, bucket: "0-5" },
    tokenFor(fanId),
    "missing"
  );
  assert.equal(unknownMatch.response.status, 404);
});

test("scores exact, adjacent, and incorrect buckets once using scoped total runs including extras", async () => {
  resetStore({
    predictions: [
      {
        _id: new mongoose.Types.ObjectId(),
        userId: fanId,
        matchId: "demo",
        innings: 1,
        over: 1,
        bucket: "11+",
        points: 0,
        status: "pending"
      },
      {
        _id: new mongoose.Types.ObjectId(),
        userId: tieFanId,
        matchId: "demo",
        innings: 1,
        over: 1,
        bucket: "6-10",
        points: 0,
        status: "pending"
      },
      {
        _id: new mongoose.Types.ObjectId(),
        userId: thirdFanId,
        matchId: "demo",
        innings: 1,
        over: 1,
        bucket: "0-5",
        points: 0,
        status: "pending"
      }
    ],
    balls: [
      { matchId: "demo", innings: 1, over: 0, runs: 1, extras: 0, totalRuns: 1, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 0, runs: 0, extras: 1, extrasType: "wide", totalRuns: 1, isLegalDelivery: false },
      { matchId: "demo", innings: 1, over: 0, runs: 4, extras: 1, extrasType: "no-ball", totalRuns: 5, isLegalDelivery: false },
      { matchId: "demo", innings: 1, over: 0, runs: 0, extras: 2, extrasType: "bye", totalRuns: 2, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 0, runs: 1, extras: 0, totalRuns: 1, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 0, runs: 1, extras: 0, totalRuns: 1, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 0, runs: 2, extras: 0, totalRuns: 2, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 0, runs: 0, extras: 0, totalRuns: 0, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 1, runs: 0, extras: 100, totalRuns: 100, isLegalDelivery: true },
      { matchId: "demo", innings: 2, over: 0, runs: 0, extras: 100, totalRuns: 100, isLegalDelivery: true }
    ]
  });

  const firstScore = await predictionService.scoreCompletedOver({
    matchId: "demo",
    innings: 1,
    over: 1,
    session: {}
  });
  const secondScore = await predictionService.scoreCompletedOver({
    matchId: "demo",
    innings: 1,
    over: 1,
    session: {}
  });

  assert.equal(firstScore.totalRuns, 13);
  assert.equal(firstScore.legalBalls, 6);
  assert.equal(firstScore.scoredCount, 3);
  assert.deepEqual(
    store.predictions.map(({ points }) => points),
    [10, 3, 0]
  );
  assert.equal(secondScore.scoredCount, 0);
  assert.ok(store.predictions.every(({ status }) => status === "scored"));
});

test("keeps predictions pending when an over has fewer than 6 legal balls (including wides and no-balls)", async () => {
  resetStore({
    predictions: [
      {
        _id: new mongoose.Types.ObjectId(),
        userId: fanId,
        matchId: "demo",
        innings: 1,
        over: 6,
        bucket: "0-5",
        points: 0,
        status: "pending"
      }
    ],
    balls: [
      { matchId: "demo", innings: 1, over: 5, runs: 1, extras: 0, totalRuns: 1, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 5, runs: 0, extras: 1, extrasType: "wide", totalRuns: 1, isLegalDelivery: false },
      { matchId: "demo", innings: 1, over: 5, runs: 0, extras: 1, extrasType: "no-ball", totalRuns: 1, isLegalDelivery: false },
      { matchId: "demo", innings: 1, over: 5, runs: 0, extras: 1, extrasType: "wide", totalRuns: 1, isLegalDelivery: false },
      { matchId: "demo", innings: 1, over: 5, runs: 0, extras: 0, totalRuns: 0, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 5, runs: 0, extras: 0, totalRuns: 0, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 5, runs: 1, extras: 0, totalRuns: 1, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 5, runs: 0, extras: 0, totalRuns: 0, isLegalDelivery: true }
    ]
  });

  // 8 deliveries total, but only 5 legal balls — must stay pending!
  const premature = await predictionService.scoreCompletedOver({
    matchId: "demo",
    innings: 1,
    over: 6,
    session: {}
  });
  assert.equal(premature.scoredCount, 0);
  assert.equal(premature.skipped, "over_incomplete");
  assert.equal(premature.legalBalls, 5);
  assert.equal(store.predictions[0].status, "pending");
  assert.equal(store.predictions[0].points, 0);

  // Add the 6th legal ball — now settles!
  store.balls.push({
    matchId: "demo",
    innings: 1,
    over: 5,
    runs: 0,
    extras: 0,
    totalRuns: 0,
    isLegalDelivery: true
  });
  const settled = await predictionService.scoreCompletedOver({
    matchId: "demo",
    innings: 1,
    over: 6,
    session: {}
  });
  assert.equal(settled.scoredCount, 1);
  assert.equal(settled.totalRuns, 5);
  assert.equal(settled.legalBalls, 6);
  assert.equal(store.predictions[0].status, "scored");
  assert.equal(store.predictions[0].points, 10);
});

test("isolates innings 1 vs 2 and over 3 vs over 6 during settlement", async () => {
  resetStore({
    predictions: [
      {
        _id: new mongoose.Types.ObjectId(),
        userId: fanId,
        matchId: "demo",
        innings: 1,
        over: 3,
        bucket: "6-10",
        points: 0,
        status: "pending"
      },
      {
        _id: new mongoose.Types.ObjectId(),
        userId: fanId,
        matchId: "demo",
        innings: 1,
        over: 6,
        bucket: "0-5",
        points: 0,
        status: "pending"
      },
      {
        _id: new mongoose.Types.ObjectId(),
        userId: fanId,
        matchId: "demo",
        innings: 2,
        over: 3,
        bucket: "11+",
        points: 0,
        status: "pending"
      }
    ],
    balls: [
      // Innings 1, Over 3 (ballOver = 2): 6 legal balls, total 6 runs (exact 6-10 -> 10 pts)
      ...Array.from({ length: 6 }, () => ({
        matchId: "demo",
        innings: 1,
        over: 2,
        runs: 1,
        extras: 0,
        totalRuns: 1,
        isLegalDelivery: true
      })),
      // Innings 1, Over 6 (ballOver = 5): only 3 legal balls (incomplete)
      ...Array.from({ length: 3 }, () => ({
        matchId: "demo",
        innings: 1,
        over: 5,
        runs: 1,
        extras: 0,
        totalRuns: 1,
        isLegalDelivery: true
      })),
      // Innings 2, Over 3 (ballOver = 2): 6 legal balls, total 18 runs (exact 11+ -> 10 pts)
      ...Array.from({ length: 6 }, () => ({
        matchId: "demo",
        innings: 2,
        over: 2,
        runs: 3,
        extras: 0,
        totalRuns: 3,
        isLegalDelivery: true
      }))
    ]
  });

  const resInn1Over3 = await predictionService.scoreCompletedOver({
    matchId: "demo",
    innings: 1,
    over: 3,
    session: {}
  });
  assert.equal(resInn1Over3.scoredCount, 1);
  assert.equal(store.predictions[0].status, "scored");
  assert.equal(store.predictions[0].points, 10);
  // Over 6 and Innings 2 Over 3 must remain untouched
  assert.equal(store.predictions[1].status, "pending");
  assert.equal(store.predictions[2].status, "pending");

  const resInn2Over3 = await predictionService.scoreCompletedOver({
    matchId: "demo",
    innings: 2,
    over: 3,
    session: {}
  });
  assert.equal(resInn2Over3.scoredCount, 1);
  assert.equal(store.predictions[2].status, "scored");
  assert.equal(store.predictions[2].points, 10);
  assert.equal(store.predictions[1].status, "pending");
});

test("allows settling an incomplete final over when inningsComplete is true (all out)", async () => {
  resetStore({
    predictions: [
      {
        _id: new mongoose.Types.ObjectId(),
        userId: fanId,
        matchId: "demo",
        innings: 1,
        over: 4,
        bucket: "0-5",
        points: 0,
        status: "pending"
      }
    ],
    balls: [
      { matchId: "demo", innings: 1, over: 3, runs: 2, extras: 0, totalRuns: 2, isLegalDelivery: true },
      { matchId: "demo", innings: 1, over: 3, runs: 0, extras: 0, totalRuns: 0, isWicket: true, isLegalDelivery: true }
    ]
  });

  const settled = await predictionService.scoreCompletedOver({
    matchId: "demo",
    innings: 1,
    over: 4,
    session: {},
    inningsComplete: true
  });
  assert.equal(settled.scoredCount, 1);
  assert.equal(store.predictions[0].status, "scored");
  assert.equal(store.predictions[0].points, 10);
});

test("GET /api/matches/:id/predictions returns only the authenticated user's own predictions", async () => {
  const now = new Date();
  resetStore({
    predictions: [
      {
        _id: new mongoose.Types.ObjectId(),
        userId: fanId,
        matchId: "demo",
        innings: 1,
        over: 3,
        bucket: "6-10",
        points: 10,
        status: "scored",
        createdAt: now,
        updatedAt: now
      },
      {
        _id: new mongoose.Types.ObjectId(),
        userId: fanId,
        matchId: "demo",
        innings: 1,
        over: 6,
        bucket: "0-5",
        points: 0,
        status: "pending",
        createdAt: now,
        updatedAt: now
      },
      {
        _id: new mongoose.Types.ObjectId(),
        userId: tieFanId,
        matchId: "demo",
        innings: 1,
        over: 3,
        bucket: "11+",
        points: 3,
        status: "scored",
        createdAt: now,
        updatedAt: now
      }
    ]
  });

  const guestRes = await fetch(`${baseUrl}/api/matches/demo/predictions`);
  assert.equal(guestRes.status, 401);

  const missingRes = await fetch(`${baseUrl}/api/matches/missing/predictions`, {
    headers: { authorization: `Bearer ${tokenFor(fanId)}` }
  });
  assert.equal(missingRes.status, 404);

  const res = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
    headers: { authorization: `Bearer ${tokenFor(fanId)}` }
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.predictions.length, 2);
  assert.equal(body.predictions[0].over, 6);
  assert.equal(body.predictions[0].status, "pending");
  assert.equal(body.predictions[1].over, 3);
  assert.equal(body.predictions[1].status, "scored");
  assert.equal(body.predictions[1].points, 10);
});

test("leaderboard ranks by points, breaks ties by user ID, and exposes only names", async () => {
  resetStore({
    predictions: [
      {
        userId: tieFanId,
        matchId: "demo",
        status: "scored",
        points: 20
      },
      {
        userId: fanId,
        matchId: "demo",
        status: "scored",
        points: 30
      },
      {
        userId: tieFanId,
        matchId: "demo",
        status: "scored",
        points: 10
      },
      {
        userId: thirdFanId,
        matchId: "demo",
        status: "scored",
        points: 15
      },
      {
        userId: thirdFanId,
        matchId: "demo",
        status: "pending",
        points: 0
      }
    ]
  });

  const response = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.leaderboard, [
    {
      rank: 1,
      user: { name: "Rahiman" },
      totalPoints: 30,
      predictionsCount: 1
    },
    {
      rank: 2,
      user: { name: "Second Fan" },
      totalPoints: 30,
      predictionsCount: 2
    },
    {
      rank: 3,
      user: { name: "Third Fan" },
      totalPoints: 15,
      predictionsCount: 1
    }
  ]);
  assert.equal(JSON.stringify(body).includes("@example.test"), false);
});

test("prediction schema declares unique one-per-over and leaderboard indexes", () => {
  const indexes = Prediction.schema.indexes();

  assert.ok(
    indexes.some(
      ([keys, options]) =>
        keys.userId === 1 &&
        keys.matchId === 1 &&
        keys.innings === 1 &&
        keys.over === 1 &&
        options.unique
    )
  );
  assert.ok(
    indexes.some(
      ([keys]) =>
        keys.matchId === 1 && keys.status === 1 && keys.userId === 1
    )
  );
});