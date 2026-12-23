import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { once } from "node:events";

const matches = [
  {
    _id: "internal-match-a",
    __v: 0,
    matchId: "match-a",
    title: "First Fixture",
    teamA: "Harbor Hawks",
    teamB: "Valley Strikers",
    status: "live",
    currentInnings: 1,
    runs: 18,
    wickets: 1,
    legalBalls: 12,
    createdAt: new Date("2026-01-02T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z")
  },
  {
    _id: "internal-match-b",
    __v: 0,
    matchId: "match-b",
    title: "Second Fixture",
    teamA: "North XI",
    teamB: "South XI",
    status: "scheduled",
    currentInnings: 1,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z")
  }
];

const balls = [
  {
    _id: "internal-ball-3",
    __v: 0,
    matchId: "match-a",
    seq: 3,
    innings: 1,
    over: 0,
    ball: 3,
    batsman: "Batter A",
    bowler: "Bowler A",
    runs: 1,
    extras: 0,
    totalRuns: 1,
    isWicket: false,
    wicketType: null,
    isLegalDelivery: true,
    createdAt: new Date("2026-01-02T00:00:03.000Z")
  },
  {
    _id: "internal-ball-1",
    __v: 0,
    matchId: "match-a",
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
    wicketType: null,
    isLegalDelivery: true,
    createdAt: new Date("2026-01-02T00:00:01.000Z")
  },
  {
    _id: "internal-ball-2",
    __v: 0,
    matchId: "match-a",
    seq: 2,
    innings: 1,
    over: 0,
    ball: 2,
    batsman: "Batter A",
    bowler: "Bowler A",
    runs: 4,
    extras: 0,
    totalRuns: 4,
    isWicket: false,
    wicketType: null,
    isLegalDelivery: true,
    createdAt: new Date("2026-01-02T00:00:02.000Z")
  }
];

const createQuery = (records) => {
  let result = Array.isArray(records) ? [...records] : records;

  return {
    select() {
      return this;
    },
    sort(sortOrder) {
      const [[field, direction]] = Object.entries(sortOrder);
      result = [...result].sort((first, second) => {
        const comparison =
          first[field] < second[field] ? -1 : first[field] > second[field] ? 1 : 0;
        return comparison * direction;
      });
      return this;
    },
    lean() {
      return Promise.resolve(result);
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    }
  };
};

const listen = async (app) => {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`
  };
};

let app;
let Match;
let Ball;
let initializeDemoMatch;
let server;
let baseUrl;
let originalMatchMethods;
let originalBallFind;
let demoUpdateCount = 0;

before(async () => {
  [
    { default: app },
    { default: Match },
    { default: Ball },
    { initializeDemoMatch }
  ] = await Promise.all([
    import("../app.js"),
    import("../models/Match.js"),
    import("../models/Ball.js"),
    import("../services/demoMatchInitializer.js")
  ]);

  originalMatchMethods = {
    find: Match.find,
    findOne: Match.findOne,
    exists: Match.exists,
    updateOne: Match.updateOne
  };
  originalBallFind = Ball.find;

  Match.find = () => createQuery(matches);
  Match.findOne = ({ matchId }) =>
    createQuery(matches.find((match) => match.matchId === matchId) || null);
  Match.exists = async ({ matchId }) =>
    matches.some((match) => match.matchId === matchId)
      ? { _id: matchId }
      : null;
  Match.updateOne = async (filter, update, options) => {
    demoUpdateCount += 1;
    assert.equal(options.upsert, true);
    assert.equal(options.timestamps, false);
    assert.equal("$set" in update, false);

    if (!matches.some((match) => match.matchId === filter.matchId)) {
      matches.push({
        ...update.$setOnInsert,
        currentInnings: 1,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      });
    }

    return { acknowledged: true };
  };
  Ball.find = ({ matchId, seq }) =>
    createQuery(
      balls.filter(
        (ball) => ball.matchId === matchId && ball.seq > seq.$gt
      )
    );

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

  if (originalMatchMethods) {
    Match.find = originalMatchMethods.find;
    Match.findOne = originalMatchMethods.findOne;
    Match.exists = originalMatchMethods.exists;
    Match.updateOne = originalMatchMethods.updateOne;
  }
  if (originalBallFind) {
    Ball.find = originalBallFind;
  }
});

test("lists matches in newest-first order without MongoDB internals", async () => {
  const response = await fetch(`${baseUrl}/api/matches`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(
    body.matches.map((match) => match.matchId),
    ["match-a", "match-b"]
  );
  assert.equal("_id" in body.matches[0], false);
  assert.equal("__v" in body.matches[0], false);
});

test("fetches a match by matchId", async () => {
  const response = await fetch(`${baseUrl}/api/matches/match-a`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.match.matchId, "match-a");
  assert.equal(body.match.title, "First Fixture");
});

test("returns 404 for an unknown matchId", async () => {
  const response = await fetch(`${baseUrl}/api/matches/unknown-match`);
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.equal(body.success, false);
  assert.equal(body.message, "Match not found");
});

test("fetches all balls after since=0 in ascending sequence order", async () => {
  const response = await fetch(`${baseUrl}/api/matches/match-a/balls?since=0`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.balls.map((ball) => ball.seq), [1, 2, 3]);
  assert.equal("_id" in body.balls[0], false);
  assert.equal("__v" in body.balls[0], false);
});

test("fetches only balls with a sequence greater than since", async () => {
  const response = await fetch(`${baseUrl}/api/matches/match-a/balls?since=1`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.balls.map((ball) => ball.seq), [2, 3]);
});

test("rejects invalid since values", async () => {
  for (const since of ["-1", "1.5", "invalid", "", "9007199254740992"]) {
    const response = await fetch(
      `${baseUrl}/api/matches/match-a/balls?since=${since}`
    );
    const body = await response.json();

    assert.equal(response.status, 400, `since=${since}`);
    assert.equal(body.message, "since must be a non-negative integer");
  }
});

test("returns 404 when requesting balls for an unknown match", async () => {
  const response = await fetch(`${baseUrl}/api/matches/unknown-match/balls`);
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.equal(body.message, "Match not found");
});

test("match and ball schemas declare the required query indexes", () => {
  const matchIndexes = Match.schema.indexes();
  const ballIndexes = Ball.schema.indexes();

  assert.ok(
    matchIndexes.some(([keys, options]) => keys.matchId === 1 && options.unique)
  );
  assert.ok(
    ballIndexes.some(
      ([keys, options]) =>
        keys.matchId === 1 && keys.seq === 1 && options.unique
    )
  );
});

test("ball validation requires an existing parent match", async () => {
  const validBall = new Ball({
    matchId: "match-a",
    seq: 4,
    innings: 1,
    over: 0,
    ball: 4,
    batsman: "Batter A",
    bowler: "Bowler A"
  });
  await validBall.validate();

  const orphanBall = new Ball({
    matchId: "missing-match",
    seq: 1,
    innings: 1,
    over: 0,
    ball: 1,
    batsman: "Batter A",
    bowler: "Bowler A"
  });
  await assert.rejects(orphanBall.validate(), (error) => {
    assert.equal(error.name, "ValidationError");
    assert.equal(
      error.errors.matchId.message,
      "Ball must belong to an existing match"
    );
    return true;
  });
});

test("demo match initialization is idempotent and inserts no balls", async () => {
  await initializeDemoMatch();
  const demoMatch = matches.find((match) => match.matchId === "demo");

  assert.ok(demoMatch);
  assert.equal(demoMatch.status, "scheduled");
  assert.equal(demoMatch.runs, 0);

  demoMatch.status = "live";
  demoMatch.runs = 24;
  const previousBallCount = balls.length;

  await initializeDemoMatch();

  assert.equal(demoUpdateCount, 2);
  assert.equal(demoMatch.status, "live");
  assert.equal(demoMatch.runs, 24);
  assert.equal(balls.length, previousBallCount);
});