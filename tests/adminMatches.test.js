import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { once } from "node:events";
import jwt from "jsonwebtoken";
import { USER_ROLES } from "../utils/constants.js";

const jwtSecret = "isolated-admin-api-tests-secret-at-least-32-bytes";
const environmentKeys = ["JWT_SECRET", "JWT_EXPIRES_IN", "NODE_ENV"];
const originalEnvironment = Object.fromEntries(
  environmentKeys.map((key) => [key, process.env[key]])
);
process.env.JWT_SECRET = jwtSecret;
process.env.JWT_EXPIRES_IN = "1h";
process.env.NODE_ENV = "test";

const matches = new Map();
const users = new Map([
  ["admin-test-user", { id: "admin-test-user", role: USER_ROLES.ADMIN }],
  ["fan-test-user", { id: "fan-test-user", role: USER_ROLES.FAN }]
]);

const makeQuery = (result) => {
  let value = result;
  return {
    select() {
      return this;
    },
    sort(sortOrder) {
      if (Array.isArray(value)) {
        const [field, direction] = Object.entries(sortOrder)[0];
        value = [...value].sort(
          (left, right) =>
            (left[field] < right[field] ? -1 : left[field] > right[field] ? 1 : 0) *
            direction
        );
      }
      return this;
    },
    skip(count) {
      if (Array.isArray(value)) {
        value = value.slice(count);
      }
      return this;
    },
    limit(count) {
      if (Array.isArray(value)) {
        value = value.slice(0, count);
      }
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

const listen = async (app) => {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`
  };
};

const matchInput = (matchId, overrides = {}) => ({
  matchId,
  teamA: "Harbor Hawks",
  teamB: "Valley Strikers",
  venue: "Harbor Ground",
  format: "T20",
  status: "scheduled",
  metadata: { competition: "Coastal Cup" },
  ...overrides
});

const tokenFor = (id) => jwt.sign({ sub: id }, jwtSecret, { expiresIn: "1h" });

let app;
let Match;
let User;
let createAdminMatchService;
let server;
let baseUrl;
let originalMatchMethods;
let originalFindById;

const request = async (path, { method = "GET", token, body } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { response, body: await response.json() };
};

before(async () => {
  [
    { default: app },
    { default: Match },
    { default: User },
    { createAdminMatchService }
  ] =
    await Promise.all([
      import("../app.js"),
      import("../models/Match.js"),
      import("../models/User.js"),
      import("../services/adminMatchService.js")
    ]);

  originalMatchMethods = {
    create: Match.create,
    find: Match.find,
    findOne: Match.findOne,
    findOneAndUpdate: Match.findOneAndUpdate,
    countDocuments: Match.countDocuments
  };
  originalFindById = User.findById;

  Match.create = async (data) => {
    if (matches.has(data.matchId)) {
      const error = new Error("duplicate match ID");
      error.code = 11000;
      error.keyPattern = { matchId: 1 };
      throw error;
    }
    const record = {
      ...data,
      currentInnings: 1,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      lastBallSeq: 0,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    matches.set(data.matchId, record);
    return record;
  };
  Match.find = () => makeQuery([...matches.values()]);
  Match.findOne = ({ matchId }) => makeQuery(matches.get(matchId) || null);
  Match.findOneAndUpdate = (filter, update) => {
    const record = matches.get(filter.matchId);
    if (!record) {
      return makeQuery(null);
    }
    if (
      filter.status?.$in &&
      !filter.status.$in.includes(record.status)
    ) {
      return makeQuery(null);
    }
    if (
      filter.status &&
      typeof filter.status === "string" &&
      record.status !== filter.status
    ) {
      return makeQuery(null);
    }
    Object.assign(record, update.$set);
    record.updatedAt = new Date();
    return makeQuery(record);
  };
  Match.countDocuments = async () => matches.size;
  User.findById = (id) => makeQuery(users.get(id.toString()) || null);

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
    Match.create = originalMatchMethods.create;
    Match.find = originalMatchMethods.find;
    Match.findOne = originalMatchMethods.findOne;
    Match.findOneAndUpdate = originalMatchMethods.findOneAndUpdate;
    Match.countDocuments = originalMatchMethods.countDocuments;
  }
  if (originalFindById) {
    User.findById = originalFindById;
  }
  matches.clear();
  for (const key of environmentKeys) {
    if (originalEnvironment[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = originalEnvironment[key];
    }
  }
});

test("admin can create and paginate match records", async () => {
  const token = tokenFor("admin-test-user");
  const first = await request("/api/admin/matches", {
    method: "POST",
    token,
    body: matchInput("harbor-final")
  });
  const second = await request("/api/admin/matches", {
    method: "POST",
    token,
    body: matchInput("valley-final", { format: "ODI" })
  });
  const page = await request("/api/admin/matches?page=1&limit=1", { token });

  assert.equal(first.response.status, 201);
  assert.equal(first.body.match.title, "Harbor Hawks vs Valley Strikers");
  assert.equal(first.body.match.venue, "Harbor Ground");
  assert.equal(first.body.match.format, "T20");
  assert.equal(second.response.status, 201);
  assert.equal(page.response.status, 200);
  assert.equal(page.body.matches.length, 1);
  assert.equal(page.body.pagination.total, 2);
  assert.equal("simulatorLease" in page.body.matches[0], false);
});

test("admin can update allowed metadata but not score or simulator fields", async () => {
  const token = tokenFor("admin-test-user");
  const created = await request("/api/admin/matches", {
    method: "POST",
    token,
    body: matchInput("metadata-match")
  });
  assert.equal(created.response.status, 201);

  const updated = await request("/api/admin/matches/metadata-match", {
    method: "PATCH",
    token,
    body: {
      venue: "New Harbor Ground",
      metadata: { competition: "Premier Cup" }
    }
  });
  const forbidden = await request("/api/admin/matches/metadata-match", {
    method: "PATCH",
    token,
    body: { runs: 999, simulatorLease: { ownerId: "client" } }
  });

  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.match.venue, "New Harbor Ground");
  assert.equal(updated.body.match.metadata.competition, "Premier Cup");
  assert.equal(forbidden.response.status, 400);
  assert.equal(matches.get("metadata-match").runs, 0);
});

test("rejects invalid match information and duplicate identifiers", async () => {
  const token = tokenFor("admin-test-user");
  const invalid = await request("/api/admin/matches", {
    method: "POST",
    token,
    body: matchInput("bad-format", { format: "T100" })
  });
  const valid = await request("/api/admin/matches", {
    method: "POST",
    token,
    body: matchInput("duplicate-match")
  });
  const duplicate = await request("/api/admin/matches", {
    method: "POST",
    token,
    body: matchInput("DUPLICATE-MATCH")
  });

  assert.equal(invalid.response.status, 400);
  assert.equal(valid.response.status, 201);
  assert.equal(duplicate.response.status, 409);
});

test("all admin APIs reject unauthenticated users and fans", async () => {
  const unauthenticated = await request("/api/admin/matches");
  const fan = await request("/api/admin/matches", {
    token: tokenFor("fan-test-user")
  });

  assert.equal(unauthenticated.response.status, 401);
  assert.equal(fan.response.status, 403);
});

test("simulation start is idempotent and stop persists a pause before local shutdown", async () => {
  const records = new Map([
    ["sim-match", { matchId: "sim-match", status: "scheduled", simulationPaused: false }]
  ]);
  let started = false;
  let startCalls = 0;
  let stopCalls = 0;
  const fakeMatchModel = {
    findOne: ({ matchId }) => makeQuery(records.get(matchId) || null),
    findOneAndUpdate: (filter, update) => {
      const record = records.get(filter.matchId);
      if (
        !record ||
        (typeof filter.status === "string" &&
          record.status !== filter.status) ||
        (filter.status?.$in && !filter.status.$in.includes(record.status))
      ) {
        return makeQuery(null);
      }
      Object.assign(record, update.$set);
      return makeQuery(record);
    }
  };
  const service = createAdminMatchService({
    MatchModel: fakeMatchModel,
    simulationManager: {
      async startSimulation() {
        startCalls += 1;
        if (started) {
          return false;
        }
        started = true;
        return true;
      },
      getSimulationStatus() {
        return started ? "running" : "stopped";
      },
      async stopSimulation() {
        stopCalls += 1;
        started = false;
      }
    }
  });

  assert.deepEqual(await service.startMatchSimulation("sim-match"), {
    matchId: "sim-match",
    simulationStatus: "running"
  });
  assert.deepEqual(await service.startMatchSimulation("sim-match"), {
    matchId: "sim-match",
    simulationStatus: "running"
  });
  assert.equal(startCalls, 2);

  assert.deepEqual(await service.stopMatchSimulation("sim-match"), {
    matchId: "sim-match",
    status: "paused"
  });
  assert.equal(records.get("sim-match").simulationPaused, true);
  assert.equal(stopCalls, 1);
});
