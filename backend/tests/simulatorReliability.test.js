import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import {
  acquireSimulationLease,
  allocateNextSequence,
  createInningsManager,
  getSimulationStatus,
  isSimulationRunning,
  releaseSimulationLease,
  renewSimulationLease,
  startSimulation,
  stopSimulation
} from "../simulator/simulationManager.js";

const makeQuery = (result) => ({
  select() {
    return this;
  },
  sort() {
    return this;
  },
  lean() {
    return Promise.resolve(result);
  },
  then(resolve, reject) {
    return Promise.resolve(result).then(resolve, reject);
  }
});
let originalMatchMethods;
let originalBallMethods;
let originalReadyState;
let originalStartSession;

before(() => {
  originalMatchMethods = {
    exists: Match.exists,
    findOne: Match.findOne,
    findOneAndUpdate: Match.findOneAndUpdate,
    updateOne: Match.updateOne
  };
  originalBallMethods = {
    findOne: Ball.findOne,
    create: Ball.create
  };
  originalReadyState = mongoose.connection.readyState;
  originalStartSession = mongoose.startSession;
});

after(async () => {
  await stopSimulation();
  Match.findOne = originalMatchMethods.findOne;
  Match.exists = originalMatchMethods.exists;
  Match.findOneAndUpdate = originalMatchMethods.findOneAndUpdate;
  Match.updateOne = originalMatchMethods.updateOne;
  Ball.findOne = originalBallMethods.findOne;
  Ball.create = originalBallMethods.create;
  mongoose.startSession = originalStartSession;
  mongoose.connection.readyState = originalReadyState;
});

const installLeaseStore = () => {
  const match = {
    status: "scheduled",
    lastBallSeq: 0,
    simulatorLease: { fencingToken: 0 }
  };

  Match.findOneAndUpdate = (filter, update) => {
    if (filter.$or) {
      const now = filter.$or[2]["simulatorLease.expiresAt"].$lte;
      const leaseIsActive =
        match.simulatorLease.expiresAt &&
        match.simulatorLease.expiresAt > now;
      if (leaseIsActive) {
        return makeQuery(null);
      }

      match.simulatorLease.ownerId =
        update.$set["simulatorLease.ownerId"];
      match.simulatorLease.expiresAt =
        update.$set["simulatorLease.expiresAt"];
      match.simulatorLease.fencingToken +=
        update.$inc["simulatorLease.fencingToken"];
      return makeQuery({
        simulatorLease: { ...match.simulatorLease }
      });
    }

    const now = filter["simulatorLease.expiresAt"].$gt;
    const ownsLease =
      match.simulatorLease.ownerId ===
        filter["simulatorLease.ownerId"] &&
      match.simulatorLease.fencingToken ===
        filter["simulatorLease.fencingToken"] &&
      match.simulatorLease.expiresAt > now;

    if (!ownsLease) {
      return makeQuery(null);
    }

    if (update.$inc?.lastBallSeq) {
      match.lastBallSeq += update.$inc.lastBallSeq;
      return makeQuery({ lastBallSeq: match.lastBallSeq });
    }

    match.simulatorLease.expiresAt =
      update.$set["simulatorLease.expiresAt"];
    return makeQuery({ simulatorLease: { ...match.simulatorLease } });
  };

  return match;
};

test("only one instance acquires an active simulator lease", async () => {
  const match = installLeaseStore();
  const now = new Date("2026-12-22T00:00:00.000Z");
  const [first, second] = await Promise.all([
    acquireSimulationLease({
      ownerId: "instance-a",
      leaseDurationMs: 1000,
      now
    }),
    acquireSimulationLease({
      ownerId: "instance-b",
      leaseDurationMs: 1000,
      now
    })
  ]);

  assert.ok(first);
  assert.equal(first.ownerId, "instance-a");
  assert.equal(second, null);
  assert.equal(match.simulatorLease.fencingToken, 1);
});

test("leases are isolated by match and a stopped match rejects its old leader", async () => {
  const savedFindOneAndUpdate = Match.findOneAndUpdate;
  const stores = new Map(
    ["match-alpha", "match-beta"].map((matchId) => [
      matchId,
      {
        matchId,
        status: "scheduled",
        simulationPaused: false,
        lastBallSeq: 0,
        simulatorLease: { fencingToken: 0 }
      }
    ])
  );

  Match.findOneAndUpdate = (filter, update) => {
    const match = stores.get(filter.matchId);
    if (!match) {
      return makeQuery(null);
    }

    if (filter.$or) {
      const now = filter.$or[2]["simulatorLease.expiresAt"].$lte;
      const active =
        match.simulatorLease.expiresAt &&
        match.simulatorLease.expiresAt > now;
      if (
        active ||
        !["scheduled", "live"].includes(match.status) ||
        match.simulationPaused
      ) {
        return makeQuery(null);
      }
      Object.assign(match, {
        status: "live",
        simulationPaused: false
      });
      match.simulatorLease.ownerId =
        update.$set["simulatorLease.ownerId"];
      match.simulatorLease.expiresAt =
        update.$set["simulatorLease.expiresAt"];
      match.simulatorLease.fencingToken +=
        update.$inc["simulatorLease.fencingToken"];
      return makeQuery({ simulatorLease: { ...match.simulatorLease } });
    }

    const now = filter["simulatorLease.expiresAt"].$gt;
    const hasLease =
      match.status === "live" &&
      !match.simulationPaused &&
      match.simulatorLease.ownerId ===
        filter["simulatorLease.ownerId"] &&
      match.simulatorLease.fencingToken ===
        filter["simulatorLease.fencingToken"] &&
      match.simulatorLease.expiresAt > now;
    if (!hasLease) {
      return makeQuery(null);
    }

    if (update.$inc?.lastBallSeq) {
      match.lastBallSeq += update.$inc.lastBallSeq;
      return makeQuery({ lastBallSeq: match.lastBallSeq });
    }
    match.simulatorLease.expiresAt =
      update.$set["simulatorLease.expiresAt"];
    return makeQuery({ simulatorLease: { ...match.simulatorLease } });
  };

  try {
    const now = new Date();
    const [firstAlpha, secondAlpha, firstBeta] = await Promise.all([
      acquireSimulationLease({
        ownerId: "instance-a",
        matchId: "match-alpha",
        now
      }),
      acquireSimulationLease({
        ownerId: "instance-b",
        matchId: "match-alpha",
        now
      }),
      acquireSimulationLease({
        ownerId: "instance-a",
        matchId: "match-beta",
        now
      })
    ]);

    assert.ok(firstAlpha);
    assert.equal(secondAlpha, null);
    assert.ok(firstBeta);
    assert.equal(firstAlpha.matchId, "match-alpha");
    assert.equal(firstBeta.matchId, "match-beta");

    const alpha = stores.get("match-alpha");
    alpha.status = "paused";
    alpha.simulationPaused = true;
    assert.equal(
      await renewSimulationLease({ lease: firstAlpha, now }),
      null
    );
    await assert.rejects(
      allocateNextSequence(undefined, firstAlpha, now),
      { name: "SimulationLeaseLostError" }
    );
    assert.equal(alpha.lastBallSeq, 0);
  } finally {
    Match.findOneAndUpdate = savedFindOneAndUpdate;
  }
});

test("lease renewal extends expiry and an expired lease can be taken over", async () => {
  const match = installLeaseStore();
  const start = new Date("2026-12-22T00:00:00.000Z");
  const oldLease = await acquireSimulationLease({
    ownerId: "instance-a",
    leaseDurationMs: 1000,
    now: start
  });
  const renewedLease = await renewSimulationLease({
    lease: oldLease,
    leaseDurationMs: 1000,
    now: new Date(start.getTime() + 500)
  });

  assert.equal(
    renewedLease.expiresAt.getTime(),
    start.getTime() + 1500
  );

  const newLease = await acquireSimulationLease({
    ownerId: "instance-b",
    leaseDurationMs: 1000,
    now: new Date(start.getTime() + 1600)
  });
  assert.equal(newLease.fencingToken, oldLease.fencingToken + 1);
  assert.equal(
    await renewSimulationLease({
      lease: oldLease,
      leaseDurationMs: 1000,
      now: new Date(start.getTime() + 1601)
    }),
    null
  );
  await assert.rejects(
    allocateNextSequence(undefined, oldLease, new Date(start.getTime() + 1601)),
    { name: "SimulationLeaseLostError" }
  );
  assert.equal(match.lastBallSeq, 0);
});

test("a standby instance retries and takes over after the current lease expires", async () => {
  const store = installTransactionalStore({
    activeLease: {
      ownerId: "previous-instance",
      fencingToken: 3,
      expiresAt: new Date(Date.now() + 40)
    }
  });
  mongoose.connection.readyState = 1;

  const started = await startSimulation({
    intervalMs: 1000,
    leaseDurationMs: 500,
    leaseRenewIntervalMs: 10,
    random: () => 0.5
  });
  assert.equal(started, false);

  await waitFor(() => isSimulationRunning());
  assert.notEqual(
    store.match.simulatorLease.ownerId,
    "previous-instance"
  );
  assert.equal(store.match.simulatorLease.fencingToken, 4);
  await stopSimulation();
});

test("simulation managers run independently per match and reject duplicate starts", async () => {
  const savedMatchMethods = {
    findOne: Match.findOne,
    findOneAndUpdate: Match.findOneAndUpdate,
    updateOne: Match.updateOne
  };
  const savedBallFindOne = Ball.findOne;
  const savedReadyState = mongoose.connection.readyState;
  const records = new Map(
    ["admin-match-a", "admin-match-b"].map((matchId) => [
      matchId,
      {
        matchId,
        format: "T20",
        status: "scheduled",
        simulationPaused: false,
        currentInnings: 1,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        lastBallSeq: 0,
        simulatorLease: { fencingToken: 0 },
        simulationState: {
          striker: "Saved Striker",
          nonStriker: "Saved Non-striker",
          nextBatterIndex: 2,
          currentBowler: "Saved Bowler",
          oversLimit: 20,
          inningsLimit: 2,
          inningsStatus: "not_started"
        }
      }
    ])
  );

  Match.findOne = ({ matchId }) => makeQuery(records.get(matchId) || null);
  Match.findOneAndUpdate = (filter, update) => {
    const record = records.get(filter.matchId);
    if (!record) {
      return makeQuery(null);
    }

    if (filter.$or) {
      const now = filter.$or[2]["simulatorLease.expiresAt"].$lte;
      if (
        (record.simulatorLease.expiresAt &&
          record.simulatorLease.expiresAt > now) ||
        !["scheduled", "live"].includes(record.status) ||
        record.simulationPaused
      ) {
        return makeQuery(null);
      }
      record.status = update.$set.status;
      record.simulationPaused = update.$set.simulationPaused;
      record.simulatorLease.ownerId =
        update.$set["simulatorLease.ownerId"];
      record.simulatorLease.expiresAt =
        update.$set["simulatorLease.expiresAt"];
      record.simulatorLease.fencingToken +=
        update.$inc["simulatorLease.fencingToken"];
      return makeQuery({
        simulatorLease: { ...record.simulatorLease }
      });
    }

    const leaseMatches =
      record.status === "live" &&
      !record.simulationPaused &&
      record.simulatorLease.ownerId ===
        filter["simulatorLease.ownerId"] &&
      record.simulatorLease.fencingToken ===
        filter["simulatorLease.fencingToken"] &&
      record.simulatorLease.expiresAt >
        filter["simulatorLease.expiresAt"].$gt;
    if (!leaseMatches) {
      return makeQuery(null);
    }

    if (update.$set?.["simulatorLease.expiresAt"]) {
      record.simulatorLease.expiresAt =
        update.$set["simulatorLease.expiresAt"];
      return makeQuery({ simulatorLease: { ...record.simulatorLease } });
    }
    record.lastBallSeq += update.$inc.lastBallSeq;
    return makeQuery({ lastBallSeq: record.lastBallSeq });
  };
  Match.updateOne = async (filter, update) => {
    const record = records.get(filter.matchId);
    if (!record) {
      return { matchedCount: 0 };
    }
    if (update.$unset) {
      if (
        record.simulatorLease.ownerId !==
          filter["simulatorLease.ownerId"] ||
        record.simulatorLease.fencingToken !==
          filter["simulatorLease.fencingToken"]
      ) {
        return { matchedCount: 0 };
      }
      delete record.simulatorLease.ownerId;
      delete record.simulatorLease.expiresAt;
      return { matchedCount: 1 };
    }
    if (
      record.status !== "live" ||
      record.simulationPaused ||
      record.simulatorLease.ownerId !==
        filter["simulatorLease.ownerId"] ||
      record.simulatorLease.fencingToken !==
        filter["simulatorLease.fencingToken"]
    ) {
      return { matchedCount: 0 };
    }
    if (update.$max) {
      record.lastBallSeq = Math.max(
        record.lastBallSeq,
        update.$max.lastBallSeq
      );
    } else {
      for (const [field, value] of Object.entries(update.$set)) {
        if (field === "simulationState.inningsStatus") {
          record.simulationState.inningsStatus = value;
        } else {
          record[field] = value;
        }
      }
    }
    return { matchedCount: 1 };
  };
  Ball.findOne = () => ({
    sort() {
      return this;
    },
    select() {
      return this;
    },
    lean() {
      return Promise.resolve(null);
    }
  });
  mongoose.connection.readyState = 1;

  try {
    const [started, duplicateStart] = await Promise.all([
      startSimulation({
        matchId: "admin-match-a",
        intervalMs: 60000,
        leaseDurationMs: 1000,
        leaseRenewIntervalMs: 500,
        enqueueCommentary: () => {}
      }),
      startSimulation({
        matchId: "admin-match-a",
        intervalMs: 60000,
        leaseDurationMs: 1000,
        leaseRenewIntervalMs: 500,
        enqueueCommentary: () => {}
      })
    ]);
    const secondMatchStarted = await startSimulation({
      matchId: "admin-match-b",
      intervalMs: 60000,
      leaseDurationMs: 1000,
      leaseRenewIntervalMs: 500,
      enqueueCommentary: () => {}
    });

    assert.equal(started, true);
    assert.equal(duplicateStart, false);
    assert.equal(secondMatchStarted, true);
    assert.equal(isSimulationRunning("admin-match-a"), true);
    assert.equal(isSimulationRunning("admin-match-b"), true);
    assert.equal(getSimulationStatus("admin-match-a"), "running");

    await stopSimulation({ matchId: "admin-match-a" });
    assert.equal(isSimulationRunning("admin-match-a"), false);
    assert.equal(isSimulationRunning("admin-match-b"), true);
    await stopSimulation();
    assert.equal(isSimulationRunning("admin-match-b"), false);
  } finally {
    await stopSimulation();
    Match.findOne = savedMatchMethods.findOne;
    Match.findOneAndUpdate = savedMatchMethods.findOneAndUpdate;
    Match.updateOne = savedMatchMethods.updateOne;
    Ball.findOne = savedBallFindOne;
    mongoose.connection.readyState = savedReadyState;
  }
});

test("lease release remains safe after the match is completed", async () => {
  const store = installTransactionalStore({
    activeLease: {
      ownerId: "instance-a",
      fencingToken: 2,
      expiresAt: new Date(Date.now() + 1000)
    }
  });
  store.match.status = "completed";

  const released = await releaseSimulationLease({
    ownerId: "instance-a",
    fencingToken: 2
  });

  assert.equal(released, true);
  assert.equal(store.match.simulatorLease.ownerId, undefined);
});

test("restores innings, legal-ball over, strike, bowler, and limits", () => {
  const innings = createInningsManager({
    currentInnings: 2,
    runs: 42,
    wickets: 3,
    legalBalls: 7,
    simulationState: {
      striker: "Saved Striker",
      nonStriker: "Saved Non-striker",
      nextBatterIndex: 5,
      currentBowler: "Saved Bowler",
      oversLimit: 15,
      inningsLimit: 2,
      inningsStatus: "in_progress"
    }
  });

  assert.deepEqual(innings.getDeliveryContext(), {
    innings: 2,
    over: 1,
    ball: 2,
    batsman: "Saved Striker",
    bowler: "Saved Bowler"
  });
  assert.equal(innings.getState().runs, 42);
  assert.equal(innings.getState().wickets, 3);
  assert.equal(innings.getState().overs, "1.1");
  assert.equal(innings.oversLimit, 15);
});

const installTransactionalStore = ({
  failScoreUpdate = false,
  existingBall,
  activeLease
} = {}) => {
  const store = {
    match: {
      matchId: "demo",
      status: "scheduled",
      currentInnings: 1,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      lastBallSeq: 0,
      simulatorLease: {
        ownerId: activeLease?.ownerId,
        expiresAt: activeLease?.expiresAt,
        fencingToken: activeLease?.fencingToken || 0
      },
      simulationState: {
        striker: "Demo Batter 1",
        nonStriker: "Demo Batter 2",
        nextBatterIndex: 2,
        currentBowler: "Demo Bowler",
        oversLimit: 1,
        inningsLimit: 1,
        inningsStatus: "in_progress"
      }
    },
    balls: existingBall ? [{ ...existingBall }] : []
  };

  const hasLease = (filter) => {
    const expiry = filter["simulatorLease.expiresAt"]?.$gt;
    return (
      store.match.simulatorLease.ownerId ===
        filter["simulatorLease.ownerId"] &&
      store.match.simulatorLease.fencingToken ===
        filter["simulatorLease.fencingToken"] &&
      (!expiry || store.match.simulatorLease.expiresAt > expiry)
    );
  };

  Match.findOne = () =>
    makeQuery({
      ...store.match,
      simulationState: { ...store.match.simulationState }
    });
  Match.exists = async ({ matchId, status }) =>
    matchId === store.match.matchId &&
    status?.$in.includes(store.match.status)
      ? { _id: store.match.matchId }
      : null;
  Match.findOneAndUpdate = (filter, update) => {
    if (filter.$or) {
      const now = filter.$or[2]["simulatorLease.expiresAt"].$lte;
      if (
        store.match.simulatorLease.expiresAt &&
        store.match.simulatorLease.expiresAt > now
      ) {
        return makeQuery(null);
      }

      store.match.simulatorLease.ownerId =
        update.$set["simulatorLease.ownerId"];
      store.match.simulatorLease.expiresAt =
        update.$set["simulatorLease.expiresAt"];
      store.match.simulatorLease.fencingToken +=
        update.$inc["simulatorLease.fencingToken"];
      return makeQuery({
        simulatorLease: { ...store.match.simulatorLease }
      });
    }

    if (!hasLease(filter)) {
      return makeQuery(null);
    }
    store.match.lastBallSeq += update.$inc.lastBallSeq;
    return makeQuery({ lastBallSeq: store.match.lastBallSeq });
  };
  Match.updateOne = async (filter, update) => {
    if (update.$unset) {
      if (hasLease(filter)) {
        delete store.match.simulatorLease.ownerId;
        delete store.match.simulatorLease.expiresAt;
        return { matchedCount: 1 };
      }
      return { matchedCount: 0 };
    }

    if (!hasLease(filter)) {
      return { matchedCount: 0 };
    }
    if (update.$max) {
      store.match.lastBallSeq = Math.max(
        store.match.lastBallSeq,
        update.$max.lastBallSeq
      );
      return { matchedCount: 1 };
    }
    if (failScoreUpdate && update.$set?.simulationState) {
      return { matchedCount: 0 };
    }
    if (
      filter.lastBallSeq !== undefined &&
      filter.lastBallSeq !== store.match.lastBallSeq
    ) {
      return { matchedCount: 0 };
    }

    Object.assign(store.match, update.$set);
    if (update.$set?.["simulationState.inningsStatus"]) {
      store.match.simulationState.inningsStatus =
        update.$set["simulationState.inningsStatus"];
    }
    return { matchedCount: 1 };
  };
  Ball.findOne = () =>
    makeQuery(
      store.balls.length
        ? { seq: Math.max(...store.balls.map((ball) => ball.seq)) }
        : null
    );
  Ball.create = async ([delivery]) => {
    if (
      store.balls.some(
        (ball) =>
          ball.matchId === delivery.matchId && ball.seq === delivery.seq
      )
    ) {
      const error = new Error("Duplicate match sequence");
      error.code = 11000;
      throw error;
    }
    store.balls.push({ ...delivery });
    return [delivery];
  };
  mongoose.startSession = async () => ({
    withTransaction: async (operation) => {
      const snapshot = structuredClone(store);
      try {
        await operation();
      } catch (error) {
        store.match = snapshot.match;
        store.balls = snapshot.balls;
        throw error;
      }
    },
    endSession: async () => {}
  });

  return store;
};

const waitFor = async (predicate, timeoutMs = 1000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Timed out waiting for simulator state");
};

test("failed score update rolls back the ball and sequence allocation", async () => {
  const store = installTransactionalStore({ failScoreUpdate: true });
  let resolveAttempt;
  const attemptedScoreUpdate = new Promise((resolve) => {
    resolveAttempt = resolve;
  });
  const originalUpdateOne = Match.updateOne;
  Match.updateOne = async (...args) => {
    const result = await originalUpdateOne(...args);
    if (args[1].$set) {
      resolveAttempt();
    }
    return result;
  };
  mongoose.connection.readyState = 1;

  await startSimulation({
    intervalMs: 10,
    leaseDurationMs: 1000,
    leaseRenewIntervalMs: 500,
    random: () => 0.5,
    enqueueCommentary: () => {}
  });
  await attemptedScoreUpdate;
  await stopSimulation();

  assert.equal(store.balls.length, 0);
  assert.equal(store.match.lastBallSeq, 0);
  assert.equal(store.match.runs, 0);
});

test("sequence recovery avoids duplicate deliveries after restart", async () => {
  const store = installTransactionalStore({
    existingBall: { matchId: "demo", seq: 4 }
  });
  let resolveBallSaved;
  const committedBall = new Promise((resolve) => {
    resolveBallSaved = resolve;
  });
  const originalUpdateOne = Match.updateOne;
  Match.updateOne = async (...args) => {
    const result = await originalUpdateOne(...args);
    if (args[0].lastBallSeq === 5) {
      resolveBallSaved();
    }
    return result;
  };
  mongoose.connection.readyState = 1;

  await startSimulation({
    intervalMs: 10,
    leaseDurationMs: 1000,
    leaseRenewIntervalMs: 500,
    random: () => 0.5,
    enqueueCommentary: () => {}
  });
  await committedBall;
  await stopSimulation();

  const sequences = store.balls.map((ball) => ball.seq);
  assert.deepEqual(sequences, [4, 5]);
  assert.equal(new Set(sequences).size, sequences.length);
  assert.equal(store.match.lastBallSeq, 5);
  assert.ok(
    Ball.schema.indexes().some(
      ([keys, options]) =>
        keys.matchId === 1 && keys.seq === 1 && options.unique
    )
  );
  await assert.rejects(
    Ball.create([{ matchId: "demo", seq: 4 }]),
    (error) => error.code === 11000
  );
});
