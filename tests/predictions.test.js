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
  Ball.aggregate = () => ({
    session: async () => {
      const selectedBalls = store.balls.filter(
        (ball) =>
          ball.matchId === "demo" &&
          ball.innings === 1 &&
          ball.over === 0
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
          deliveryCount: selectedBalls.length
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
  Prediction.find = ({ matchId, innings, over, status }) =>
    makeQuery(
      store.predictions
        .filter(
          (prediction) =>
            prediction.matchId === matchId &&
            prediction.innings === innings &&
            prediction.over === over &&
            prediction.status === status
        )
        .map(({ _id, bucket }) => ({ _id, bucket }))
    );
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
      { matchId: "demo", innings: 1, over: 0, runs: 4, extras: 2, totalRuns: 6 },
      { matchId: "demo", innings: 1, over: 0, runs: 5, extras: 2, totalRuns: 7 },
      { matchId: "demo", innings: 1, over: 1, runs: 0, extras: 100, totalRuns: 100 },
      { matchId: "demo", innings: 2, over: 0, runs: 0, extras: 100, totalRuns: 100 }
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
  assert.equal(firstScore.scoredCount, 3);
  assert.deepEqual(
    store.predictions.map(({ points }) => points),
    [10, 3, 0]
  );
  assert.equal(secondScore.scoredCount, 0);
  assert.ok(store.predictions.every(({ status }) => status === "scored"));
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