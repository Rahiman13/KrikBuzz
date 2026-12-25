import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { generateDelivery } from "../simulator/ballSimulator.js";
import {
  calculateScore,
  formatOvers
} from "../simulator/scoreCalculator.js";
import {
  DEFAULT_BATTERS,
  DEFAULT_BOWLER,
  InningsManager
} from "../simulator/inningsManager.js";
import mongoose from "mongoose";

const makeRandom = (values) => {
  let index = 0;
  return () => {
    assert.ok(index < values.length, "random sequence was exhausted");
    const value = values[index];
    index += 1;
    return value;
  };
};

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

const legalDot = () => ({
  runs: 0,
  extras: 0,
  totalRuns: 0,
  isWicket: false,
  isLegalDelivery: true
});

let Match;
let Ball;
let allocateNextSequence;
let startSimulation;
let stopSimulation;
let isSimulationRunning;
let originalMatchMethods;
let originalBallFindOne;
let originalBallCreate;
let originalReadyState;
let originalStartSession;
let leaseReleaseCount = 0;

before(async () => {
  [
    { default: Match },
    { default: Ball },
    {
      allocateNextSequence,
      startSimulation,
      stopSimulation,
      isSimulationRunning
    }
  ] = await Promise.all([
    import("../models/Match.js"),
    import("../models/Ball.js"),
    import("../simulator/simulationManager.js")
  ]);

  originalMatchMethods = {
    findOne: Match.findOne,
    findOneAndUpdate: Match.findOneAndUpdate,
    updateOne: Match.updateOne
  };
  originalBallFindOne = Ball.findOne;
  originalBallCreate = Ball.create;
  originalReadyState = mongoose.connection.readyState;
  originalStartSession = mongoose.startSession;
});

after(async () => {
  await stopSimulation();
  Match.findOne = originalMatchMethods.findOne;
  Match.findOneAndUpdate = originalMatchMethods.findOneAndUpdate;
  Match.updateOne = originalMatchMethods.updateOne;
  Ball.findOne = originalBallFindOne;
  Ball.create = originalBallCreate;
  mongoose.startSession = originalStartSession;
  mongoose.connection.readyState = originalReadyState;
});

test("generates legal, wide, no-ball, bye, and leg-bye deliveries deterministically", () => {
  const legal = generateDelivery({
    seq: 1,
    random: makeRandom([0.99, 0.2])
  });
  const wide = generateDelivery({
    seq: 2,
    random: makeRandom([0])
  });
  const noBall = generateDelivery({
    seq: 3,
    random: makeRandom([0.03, 0.99])
  });
  const bye = generateDelivery({
    seq: 4,
    random: makeRandom([0.05, 0.9])
  });
  const legBye = generateDelivery({
    seq: 5,
    random: makeRandom([0.06, 0.2])
  });

  assert.equal(legal.isLegalDelivery, true);
  assert.equal(legal.totalRuns, 0);
  assert.equal(wide.extrasType, "wide");
  assert.equal(wide.isLegalDelivery, false);
  assert.equal(wide.totalRuns, 1);
  assert.equal(noBall.extrasType, "no-ball");
  assert.equal(noBall.isLegalDelivery, false);
  assert.equal(noBall.runs, 6);
  assert.equal(noBall.totalRuns, 7);
  assert.equal(bye.extrasType, "bye");
  assert.equal(bye.isLegalDelivery, true);
  assert.equal(legBye.extrasType, "leg-bye");
  assert.equal(legBye.isLegalDelivery, true);
});

test("generates a wicket without making the delivery illegal", () => {
  const wicket = generateDelivery({
    seq: 6,
    random: makeRandom([0.99, 0.99, 0.4])
  });

  assert.equal(wicket.isWicket, true);
  assert.equal(wicket.wicketType, "caught");
  assert.equal(wicket.isLegalDelivery, true);
  assert.equal(wicket.totalRuns, 0);
});

test("calculates runs, team wickets, legal balls, overs, and run rate", () => {
  const score = calculateScore([
    { totalRuns: 1, extrasType: "wide", isLegalDelivery: false },
    { totalRuns: 5, extrasType: "no-ball", isLegalDelivery: false },
    { totalRuns: 2, extrasType: "bye", isLegalDelivery: true },
    { totalRuns: 4, isLegalDelivery: true },
    {
      totalRuns: 0,
      isWicket: true,
      wicketType: "retired hurt",
      isLegalDelivery: true
    },
    {
      totalRuns: 0,
      isWicket: true,
      wicketType: "bowled",
      isLegalDelivery: true
    }
  ]);

  assert.deepEqual(score, {
    runs: 12,
    wickets: 1,
    legalBalls: 4,
    overs: "0.4",
    runRate: 18
  });
  assert.deepEqual(calculateScore([]), {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: "0.0",
    runRate: 0
  });
  assert.equal(formatOvers(7), "1.1");
});

test("rotates strike for odd runs and at the end of six legal balls", () => {
  const innings = new InningsManager({ oversLimit: 2 });
  innings.applyDelivery({
    runs: 1,
    extras: 0,
    totalRuns: 1,
    isLegalDelivery: true
  });
  assert.equal(innings.getState().striker, DEFAULT_BATTERS[1]);

  let finalDelivery;
  for (let ball = 0; ball < 5; ball += 1) {
    finalDelivery = innings.applyDelivery(legalDot());
  }

  assert.equal(finalDelivery.overCompleted, true);
  assert.equal(innings.getState().legalBalls, 6);
  assert.equal(innings.getState().striker, DEFAULT_BATTERS[0]);
  assert.deepEqual(innings.getDeliveryContext(), {
    innings: 1,
    over: 1,
    ball: 1,
    batsman: DEFAULT_BATTERS[0],
    bowler: "Demo Bowler"
  });
});

test("illegal deliveries do not advance the ball count; byes rotate strike", () => {
  const innings = new InningsManager({ oversLimit: 1 });
  innings.applyDelivery({
    runs: 0,
    extras: 1,
    extrasType: "wide",
    totalRuns: 1,
    isLegalDelivery: false
  });
  assert.equal(innings.getState().legalBalls, 0);
  assert.equal(innings.getDeliveryContext().ball, 1);

  innings.applyDelivery({
    runs: 0,
    extras: 1,
    extrasType: "bye",
    totalRuns: 1,
    isLegalDelivery: true
  });
  assert.equal(innings.getState().legalBalls, 1);
  assert.equal(innings.getState().striker, DEFAULT_BATTERS[1]);
});

test("innings finish after the over limit or ten team wickets and reset cleanly", () => {
  const overLimitedInnings = new InningsManager({ oversLimit: 1 });
  let lastDelivery;
  for (let ball = 0; ball < 6; ball += 1) {
    lastDelivery = overLimitedInnings.applyDelivery(legalDot());
  }
  assert.equal(lastDelivery.inningsComplete, true);
  assert.equal(overLimitedInnings.getState().overs, "1.0");

  const allOutInnings = new InningsManager({ oversLimit: 20 });
  for (let wicket = 0; wicket < 10; wicket += 1) {
    lastDelivery = allOutInnings.applyDelivery({
      runs: 0,
      extras: 0,
      totalRuns: 0,
      isWicket: true,
      wicketType: "bowled",
      isLegalDelivery: true
    });
  }
  assert.equal(lastDelivery.inningsComplete, true);
  assert.equal(allOutInnings.getState().wickets, 10);

  const nextInnings = allOutInnings.startNextInnings(2);
  assert.equal(nextInnings.innings, 2);
  assert.equal(nextInnings.runs, 0);
  assert.equal(nextInnings.wickets, 0);
  assert.equal(nextInnings.legalBalls, 0);
});

test("allocates sequence numbers atomically from persisted match state", async () => {
  let persistedSequence = 24;
  const lease = { ownerId: "test-owner", fencingToken: 1 };
  Match.findOneAndUpdate = (filter, update, options) => {
    assert.equal(filter.matchId, "demo");
    assert.equal(filter["simulatorLease.ownerId"], lease.ownerId);
    assert.equal(filter["simulatorLease.fencingToken"], lease.fencingToken);
    assert.deepEqual(update, { $inc: { lastBallSeq: 1 } });
    assert.equal(options.returnDocument, "after");
    persistedSequence += update.$inc.lastBallSeq;
    return makeQuery({ lastBallSeq: persistedSequence });
  };

  assert.equal(await allocateNextSequence(undefined, lease), 25);
  assert.equal(await allocateNextSequence(undefined, lease), 26);
});

test("a simulation tick saves a ball and updates the persisted match score", async () => {
  leaseReleaseCount = 0;
  const demoMatch = {
    matchId: "demo",
    status: "scheduled",
    currentInnings: 1,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    lastBallSeq: 0,
    simulationLease: { fencingToken: 0 },
    simulationState: undefined
  };
  let savedBall;
  let resolveBallSaved;
  let commentaryWasEnqueued = false;
  let commentaryEvent;
  let broadcastBall;
  const ballSaved = new Promise((resolve) => {
    resolveBallSaved = resolve;
  });

  mongoose.connection.readyState = 1;
  Match.findOne = () =>
    makeQuery({
      ...demoMatch,
      simulationState: demoMatch.simulationState
        ? { ...demoMatch.simulationState }
        : undefined
    });
  Match.findOneAndUpdate = (filter, update) => {
    if (filter.$or) {
      demoMatch.simulationLease = {
        ...demoMatch.simulationLease,
        ...Object.fromEntries(
          Object.entries(update.$set).map(([key, value]) => [
            key.replace("simulatorLease.", ""),
            value
          ])
        ),
        fencingToken: demoMatch.simulationLease.fencingToken + 1
      };
      return makeQuery({
        simulatorLease: { ...demoMatch.simulationLease }
      });
    }

    assert.equal(filter.matchId, "demo");
    assert.equal(
      filter["simulatorLease.ownerId"],
      demoMatch.simulationLease.ownerId
    );
    demoMatch.lastBallSeq += update.$inc.lastBallSeq;
    return makeQuery({ lastBallSeq: demoMatch.lastBallSeq });
  };
  Match.updateOne = async (filter, update) => {
    if (update.$max) {
      demoMatch.lastBallSeq = Math.max(
        demoMatch.lastBallSeq,
        update.$max.lastBallSeq
      );
    }
    if (update.$set) {
      Object.assign(demoMatch, update.$set);
    }
    if (update.$unset) {
      leaseReleaseCount += 1;
      if (demoMatch.simulationLease) {
        delete demoMatch.simulationLease.ownerId;
        delete demoMatch.simulationLease.expiresAt;
      }
    }
    return { matchedCount: 1 };
  };
  Ball.findOne = () => makeQuery(null);
  Ball.create = async ([delivery]) => {
    savedBall = delivery;
    resolveBallSaved(delivery);
    return [delivery];
  };
  mongoose.startSession = async () => ({
    withTransaction: async (operation) => operation(),
    endSession: async () => {}
  });

  await startSimulation({
    intervalMs: 10,
    oversLimit: 1,
    inningsLimit: 1,
    leaseDurationMs: 1000,
    leaseRenewIntervalMs: 500,
    random: makeRandom([0.99, 0.2]),
    publishBall: (ball) => {
      broadcastBall = ball;
    },
    enqueueCommentary: (event) => {
      commentaryWasEnqueued = true;
      commentaryEvent = event;
      return new Promise(() => {});
    }
  });
  let timeout;
  await Promise.race([
    ballSaved,
    new Promise((resolve, reject) => {
      timeout = setTimeout(
        () => reject(new Error("simulation tick timed out")),
        1000
      );
    })
  ]);
  clearTimeout(timeout);
  await stopSimulation();

  assert.equal(savedBall.seq, 1);
  assert.equal(savedBall.isLegalDelivery, true);
  assert.equal(savedBall.totalRuns, 0);
  assert.equal(demoMatch.status, "live");
  assert.equal(demoMatch.legalBalls, 1);
  assert.equal(demoMatch.simulationState.striker, DEFAULT_BATTERS[0]);
  assert.equal(demoMatch.simulationState.currentBowler, DEFAULT_BOWLER);
  assert.equal(commentaryWasEnqueued, true);
  assert.deepEqual(commentaryEvent, { matchId: "demo", ballSeq: 1 });
  assert.equal(broadcastBall.seq, savedBall.seq);
  assert.equal(broadcastBall.matchId, savedBall.matchId);
  assert.equal(leaseReleaseCount, 1);
});

test("simulation requires MongoDB and prevents duplicate timers", async () => {
  mongoose.connection.readyState = 0;
  await assert.rejects(startSimulation(), /MongoDB must be connected/);
  assert.equal(isSimulationRunning(), false);

  mongoose.connection.readyState = 1;
  Match.findOne = () =>
    makeQuery({
      matchId: "demo",
      status: "scheduled",
      currentInnings: 1,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      simulationState: {
        striker: DEFAULT_BATTERS[0],
        nonStriker: DEFAULT_BATTERS[1],
        nextBatterIndex: 2,
        currentBowler: DEFAULT_BOWLER,
        oversLimit: 20,
        inningsLimit: 2,
        inningsStatus: "not_started"
      }
    });
  Ball.findOne = () => makeQuery(null);
  Match.findOneAndUpdate = (filter, update) => {
    if (filter.$or) {
      return makeQuery({
        simulatorLease: {
          ownerId: update.$set["simulatorLease.ownerId"],
          expiresAt: update.$set["simulatorLease.expiresAt"],
          fencingToken: 1
        }
      });
    }
    return makeQuery({ lastBallSeq: 1 });
  };
  Match.updateOne = async (filter, update) => {
    if (update.$unset) {
      return { matchedCount: 1 };
    }
    return { matchedCount: 1 };
  };

  const startResults = await Promise.all([
    startSimulation({ intervalMs: 60000, random: () => 0.5 }),
    startSimulation({ intervalMs: 60000, random: () => 0.5 })
  ]);

  assert.deepEqual(startResults, [true, false]);
  assert.equal(isSimulationRunning(), true);
  await stopSimulation();
  assert.equal(isSimulationRunning(), false);
});