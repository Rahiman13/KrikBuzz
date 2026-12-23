import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createClient } from "redis";
import WebSocket from "ws";

dotenv.config();

const backendDirectory = join(dirname(fileURLToPath(import.meta.url)), "..");
const integrationMongoUri = process.env.INTEGRATION_MONGODB_URI?.trim();
const integrationRedisUrl = process.env.INTEGRATION_REDIS_URL?.trim();

const assertLocalUrl = (value, label, allowedProtocols) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid local service URL`);
  }
  const localHosts = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
  if (!allowedProtocols.includes(url.protocol) || !localHosts.has(url.hostname)) {
    throw new Error(`${label} must point to a local service`);
  }
  return url;
};

const withDatabaseName = (uri, databaseName) => {
  const url = new URL(uri);
  url.pathname = `/${databaseName}`;
  return url.toString();
};

const reservePort = async () => {
  const server = createTcpServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
  return port;
};

const readRequestBody = (request) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.once("error", reject);
    request.once("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("AI integration stub received invalid JSON"));
      }
    });
  });

const deferred = () => {
  let resolve;
  const promise = new Promise((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
};

const createAiStub = () => {
  const state = {
    calls: [],
    staleJobs: new Map()
  };
  const server = createServer((request, response) => {
    void (async () => {
      const body = await readRequestBody(request);
      const systemPrompt =
        body.systemInstruction?.parts
          ?.map((part) => part.text || "")
          .join("\n") || "";
      const userContent =
        body.contents
          ?.filter((content) => content.role === "user")
          .flatMap((content) => content.parts || [])
          .map((part) => part.text || "")
          .join("\n") || "";
      const instance = request.headers["x-goog-api-key"] || "unknown";
      let content;

      if (systemPrompt.includes("Moderate the user's chat message.")) {
        state.calls.push({ type: "moderation", instance });
        content = '{"allowed":true,"reason":null}';
      } else if (systemPrompt.includes("Write one short, natural cricket commentary")) {
        let event;
        try {
          event = JSON.parse(userContent);
        } catch {
          throw new Error("Commentary prompt did not contain valid JSON");
        }
        state.calls.push({
          type: "commentary",
          matchId: event.matchId,
          ballSeq: event.ballSeq,
          instance
        });
        const staleJob = state.staleJobs.get(event.matchId);
        if (staleJob) {
          staleJob.calls += 1;
          if (staleJob.calls === 1) {
            staleJob.firstInstance = instance;
            staleJob.firstSeen.resolve(true);
            await staleJob.firstResponse.promise;
            content = "Stale worker response must not replace the completed job.";
          } else {
            staleJob.secondInstance = instance;
            staleJob.secondSeen.resolve(true);
            content = "Fresh worker response after the lease expired.";
          }
        } else {
          content = "Integration commentary for a persisted delivery.";
        }
      } else if (systemPrompt.includes("Classify the user's match question")) {
        state.calls.push({ type: "ask-match", instance });
        content = '{"intent":"current_score"}';
      } else {
        throw new Error("AI integration stub received an unknown prompt");
      }

      if (!response.destroyed && !response.writableEnded) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: content }] } }]
          })
        );
      }
    })().catch((error) => {
      if (!response.destroyed && !response.writableEnded) {
        response.writeHead(500, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: error.message }));
      }
    });
  });

  return {
    server,
    state,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
      return `http://127.0.0.1:${server.address().port}/v1beta`;
    }
  };
};

const listenForEvents = async (port, matchId, since, token) => {
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`,
    ["krikbuzz.v1"],
    { headers: { authorization: `Bearer ${token}` } }
  );
  const events = [];
  socket.on("message", (message) => {
    try {
      events.push(JSON.parse(message.toString()));
    } catch {
      events.push({ type: "invalid-event" });
    }
  });
  socket.on("error", () => {});
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`WebSocket on port ${port} did not open`)),
      10000
    );
    socket.once("open", () => {
      clearTimeout(timeout);
      resolve();
    });
    socket.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
  return { socket, events };
};

const closeSocket = async (client) => {
  if (!client || client.readyState === WebSocket.CLOSED) {
    return;
  }
  await Promise.race([
    new Promise((resolve) => {
      client.once("close", resolve);
      client.close();
    }),
    delay(1000).then(() => client.terminate())
  ]);
};

const waitFor = async (predicate, description, timeoutMs = 10000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await predicate();
    if (result) {
      return result;
    }
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${description}`);
};

const eventCount = (collector, predicate) =>
  collector.events.filter(predicate).length;

const startBackend = (port, options) => {
  const childEnv = {
    PATH: process.env.PATH || "",
    SystemRoot: process.env.SystemRoot || "",
    TEMP: process.env.TEMP || "",
    TMP: process.env.TMP || "",
    NODE_ENV: "test",
    PORT: String(port),
    MONGODB_URI: options.mongoUri,
    REDIS_URL: options.redisUrl,
    JWT_SECRET: options.jwtSecret,
    JWT_EXPIRES_IN: "1h",
    CLIENT_URL: "http://127.0.0.1",
    AI_PROVIDER: "gemini",
    AI_API_KEY: options.aiApiKey,
    AI_BASE_URL: options.aiBaseUrl,
    AI_MODEL: "integration-test-model",
    AI_MODERATION_TIMEOUT_MS: "5000",
    AI_ASK_MATCH_TIMEOUT_MS: "5000",
    AI_COMMENTARY_TIMEOUT_MS: "5000",
    COMMENTARY_MAX_ATTEMPTS: "2",
    COMMENTARY_RETRY_DELAY_MS: "0",
    COMMENTARY_LEASE_MS: "6000",
    COMMENTARY_POLL_INTERVAL_MS: "250"
  };
  const child = spawn(process.execPath, ["server.js"], {
    cwd: backendDirectory,
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      output = `${output}${chunk}`.slice(-12000);
    });
  }
  return { child, port, output: () => output };
};

const stopBackend = async (instance, signal = "SIGTERM") => {
  if (!instance || instance.child.exitCode !== null) {
    return;
  }
  const exited = new Promise((resolve) => instance.child.once("exit", resolve));
  instance.child.kill(signal);
  await Promise.race([
    exited,
    delay(10000).then(() => {
      if (instance.child.exitCode === null) {
        instance.child.kill("SIGKILL");
      }
    })
  ]);
};

const waitForHealth = async (instance) => {
  try {
    await waitFor(async () => {
      if (instance.child.exitCode !== null) {
        throw new Error(
          `Backend on port ${instance.port} exited: ${instance.output()}`
        );
      }
      try {
        const response = await fetch(
          `http://127.0.0.1:${instance.port}/api/health`,
          { signal: AbortSignal.timeout(1000) }
        );
        return response.ok;
      } catch {
        return false;
      }
    }, `backend health on port ${instance.port}`, 30000);
  } catch (error) {
    throw new Error(`${error.message}\n${instance.output()}`);
  }
};

const api = async (
  port,
  path,
  { method = "GET", token, body } = {}
) => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  let data;
  try {
    data = await response.json();
  } catch {
    data = undefined;
  }
  return { response, data };
};

const check = async (label, action) => {
  await action();
  console.log(`PASS ${label}`);
};

const main = async () => {
  if (!integrationMongoUri || !integrationRedisUrl) {
    throw new Error(
      "Real integration tests require INTEGRATION_MONGODB_URI and INTEGRATION_REDIS_URL in the environment or .env. The command will not fall back to the application's database or Redis URL."
    );
  }
  assertLocalUrl(integrationMongoUri, "INTEGRATION_MONGODB_URI", [
    "mongodb:",
    "mongodb+srv:"
  ]);
  assertLocalUrl(integrationRedisUrl, "INTEGRATION_REDIS_URL", [
    "redis:",
    "rediss:"
  ]);

  const databaseName = `krikbuzz_it_${randomUUID().replace(/-/g, "")}`;
  const mongoUri = withDatabaseName(integrationMongoUri, databaseName);
  const jwtSecret = randomBytes(32).toString("hex");
  let redisProbe;
  let aiStub;
  let backendA;
  let backendB;
  const sockets = new Set();
  let connectedToMongo = false;
  let mongooseModels;

  try {
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 5000,
      maxPoolSize: 10
    });
    connectedToMongo = true;
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    assert.ok(
      hello.setName,
      "MongoDB must be configured as a replica set for simulator transactions"
    );
    assert.equal(hello.isWritablePrimary, true);
    console.log(`MongoDB replica set detected (${hello.setName}).`);

    redisProbe = createClient({ url: integrationRedisUrl });
    redisProbe.on("error", () => {});
    await redisProbe.connect();
    assert.equal(await redisProbe.ping(), "PONG");
    await redisProbe.quit();
    redisProbe = undefined;
    console.log("Redis PING succeeded.");

    process.env.MONGODB_URI = mongoUri;
    process.env.REDIS_URL = integrationRedisUrl;
    process.env.JWT_SECRET = jwtSecret;
    process.env.NODE_ENV = "test";
    mongooseModels = await Promise.all([
      import("../models/User.js"),
      import("../models/Match.js"),
      import("../models/Ball.js"),
      import("../models/Commentary.js"),
      import("../models/Prediction.js"),
      import("../models/ChatRateLimit.js"),
      import("../simulator/simulationManager.js")
    ]);
    const User = mongooseModels[0].default;
    const Match = mongooseModels[1].default;
    const Ball = mongooseModels[2].default;
    const Commentary = mongooseModels[3].default;
    const Prediction = mongooseModels[4].default;
    const {
      acquireSimulationLease,
      releaseSimulationLease
    } = mongooseModels[6];
    await Promise.all(
      [User, Match, Ball, Commentary, Prediction, mongooseModels[5].default]
        .map((model) => model.init())
    );

    aiStub = createAiStub();
    const aiBaseUrl = await aiStub.listen();
    const portA = await reservePort();
    const portB = await reservePort();
    assert.notEqual(portA, portB);

    backendA = startBackend(portA, {
      mongoUri,
      redisUrl: integrationRedisUrl,
      jwtSecret,
      aiBaseUrl,
      aiApiKey: "integration-instance-a"
    });
    await waitForHealth(backendA);
    backendB = startBackend(portB, {
      mongoUri,
      redisUrl: integrationRedisUrl,
      jwtSecret,
      aiBaseUrl,
      aiApiKey: "integration-instance-b"
    });
    await waitForHealth(backendB);
    console.log(`Two backend processes started on ${portA} and ${portB}.`);

    const email = `fan-${randomUUID()}@integration.invalid`;
    const password = "IntegrationPassword123";
    const signup = await api(portA, "/api/auth/signup", {
      method: "POST",
      body: { name: "Integration Fan", email, password }
    });
    assert.equal(signup.response.status, 201);
    const fanToken = signup.data?.token;
    const fanId = signup.data?.user?.id;
    assert.ok(fanToken && fanId, "Signup must return an authenticated fan");

    const admin = await User.create({
      name: "Integration Admin",
      email: `admin-${randomUUID()}@integration.invalid`,
      password: randomBytes(24).toString("hex"),
      role: "admin"
    });
    const adminToken = jwt.sign(
      { sub: admin.id },
      jwtSecret,
      { expiresIn: "1h" }
    );

    await check("signup rate limit is shared across both HTTP instances", async () => {
      for (let index = 0; index < 8; index += 1) {
        const duplicate = await api(
          index % 2 ? portA : portB,
          "/api/auth/signup",
          {
            method: "POST",
            body: { name: "Duplicate", email, password }
          }
        );
        assert.equal(duplicate.response.status, 409);
      }
      const concurrent = await Promise.all(
        [portA, portB].map((port) =>
          api(port, "/api/auth/signup", {
            method: "POST",
            body: { name: "Duplicate", email, password }
          })
        )
      );
      assert.deepEqual(
        concurrent.map(({ response }) => response.status).sort(),
        [409, 429]
      );
      const limited = concurrent.find(({ response }) => response.status === 429);
      assert.ok(Number(limited.response.headers.get("retry-after")) >= 1);
    });

    await check("login rate limit is shared across both HTTP instances", async () => {
      for (let index = 0; index < 9; index += 1) {
        const login = await api(index % 2 ? portA : portB, "/api/auth/login", {
          method: "POST",
          body: { email, password: "IncorrectPassword123" }
        });
        assert.equal(login.response.status, 401);
      }
      const concurrent = await Promise.all(
        [portA, portB].map((port) =>
          api(port, "/api/auth/login", {
            method: "POST",
            body: { email, password: "IncorrectPassword123" }
          })
        )
      );
      assert.deepEqual(
        concurrent.map(({ response }) => response.status).sort(),
        [401, 429]
      );
      const limited = concurrent.find(({ response }) => response.status === 429);
      assert.ok(Number(limited.response.headers.get("retry-after")) >= 1);
    });

    const matchId = `it-${randomUUID().replace(/-/g, "")}`;
    const createdMatch = await api(portA, "/api/admin/matches", {
      method: "POST",
      token: adminToken,
      body: {
        matchId,
        teamA: "Integration A",
        teamB: "Integration B",
        venue: "Local Integration Ground",
        format: "T20",
        status: "live"
      }
    });
    assert.equal(createdMatch.response.status, 201);

    const prediction = await api(
      portB,
      `/api/matches/${matchId}/predictions`,
      {
        method: "POST",
        token: fanToken,
        body: { innings: 1, over: 1, bucket: "6-10" }
      }
    );
    assert.equal(
      prediction.response.status,
      201,
      "Prediction creation must commit in a replica-set transaction"
    );

    await check("Ask Match rate limit is shared by authenticated user ID", async () => {
      for (let index = 0; index < 9; index += 1) {
        const answer = await api(
          index % 2 ? portA : portB,
          `/api/matches/${matchId}/ask`,
          {
            method: "POST",
            token: fanToken,
            body: { question: "What is the current score?" }
          }
        );
        assert.equal(answer.response.status, 200);
      }
      const concurrent = await Promise.all(
        [portA, portB].map((port) =>
          api(port, `/api/matches/${matchId}/ask`, {
            method: "POST",
            token: fanToken,
            body: { question: "What is the current score?" }
          })
        )
      );
      assert.deepEqual(
        concurrent.map(({ response }) => response.status).sort(),
        [200, 429]
      );
      const limited = concurrent.find(({ response }) => response.status === 429);
      assert.ok(Number(limited.response.headers.get("retry-after")) >= 1);
    });

    const clientA = await listenForEvents(portA, matchId, 0, fanToken);
    sockets.add(clientA.socket);
    const clientB = await listenForEvents(portB, matchId, 0, fanToken);
    sockets.add(clientB.socket);

    await check("chat limit is shared through MongoDB across both instances", async () => {
      const requests = Array.from({ length: 6 }, (_, index) =>
        api(index % 2 ? portA : portB, `/api/matches/${matchId}/chat`, {
          method: "POST",
          token: fanToken,
          body: { text: `Integration message ${index + 1}` }
        })
      );
      const results = await Promise.all(requests);
      assert.equal(
        results.filter(({ response }) => response.status === 201).length,
        5
      );
      const limited = results.find(({ response }) => response.status === 429);
      assert.ok(limited);
      assert.ok(Number(limited.response.headers.get("retry-after")) >= 1);

      const messageIds = results
        .filter(({ response }) => response.status === 201)
        .map(({ data }) => data?.chatMessage?.id);
      assert.equal(messageIds.filter(Boolean).length, 5);
      await waitFor(
        () =>
          [clientA, clientB].every(
            (client) =>
              eventCount(
                client,
                (event) =>
                  event.type === "chat" &&
                  messageIds.includes(event.data?.messageId)
              ) === 5
          ),
        "all five persisted chat events on both instances"
      );
      await delay(200);
      for (const client of [clientA, clientB]) {
        for (const messageId of messageIds) {
          assert.equal(
            eventCount(
              client,
              (event) =>
                event.type === "chat" && event.data?.messageId === messageId
            ),
            1
          );
        }
      }
    });

    const leaseMatchId = `lease-${randomUUID().replace(/-/g, "")}`;
    await Match.create({
      matchId: leaseMatchId,
      title: "Lease integration test",
      teamA: "Lease A",
      teamB: "Lease B",
      venue: "Local Integration Ground",
      format: "T20",
      status: "scheduled"
    });
    await check("MongoDB simulator lease is exclusive and expires with fencing", async () => {
      const firstLease = await acquireSimulationLease({
        ownerId: "integration-worker-a",
        matchId: leaseMatchId,
        leaseDurationMs: 200
      });
      assert.ok(firstLease);
      const competingLease = await acquireSimulationLease({
        ownerId: "integration-worker-b",
        matchId: leaseMatchId,
        leaseDurationMs: 200
      });
      assert.equal(competingLease, null);
      await delay(250);
      const takeover = await acquireSimulationLease({
        ownerId: "integration-worker-b",
        matchId: leaseMatchId,
        leaseDurationMs: 1000
      });
      assert.ok(takeover);
      assert.ok(takeover.fencingToken > firstLease.fencingToken);
      assert.equal(
        await releaseSimulationLease(firstLease, leaseMatchId),
        false,
        "A stale owner must not release the new owner's lease"
      );
      assert.equal(await releaseSimulationLease(takeover, leaseMatchId), true);
    });

    await api(portA, `/api/admin/matches/${matchId}/simulate/start`, {
      method: "POST",
      token: adminToken,
      body: {}
    }).then(({ response }) => {
      assert.ok([200, 202].includes(response.status));
    });
    const firstBall = await waitFor(
      async () => {
        const ball = await Ball.findOne({ matchId }).sort({ seq: 1 }).lean();
        return ball || false;
      },
      "the first simulator delivery",
      15000
    );
    assert.ok(firstBall.seq > 0);
    const originalLease = await Match.findOne({ matchId })
      .select("simulatorLease")
      .lean();
    const originalOwner = originalLease?.simulatorLease?.ownerId;
    assert.ok(originalOwner);

    await api(portB, `/api/admin/matches/${matchId}/simulate/start`, {
      method: "POST",
      token: adminToken,
      body: {}
    }).then(({ response }) => {
      assert.ok([200, 202].includes(response.status));
    });

    await check("both WebSocket instances receive one committed ball, commentary, and leaderboard event", async () => {
      const waitForBall = (client) =>
        waitFor(
          () =>
            eventCount(
              client,
              (event) => event.type === "ball" && event.matchId === matchId
            ) >= 6,
          "six ball events"
        );
      await Promise.all([
        waitForBall(clientA),
        waitForBall(clientB),
        waitFor(
          () =>
            [clientA, clientB].every((client) =>
              client.events.some(
                (event) => event.type === "leaderboard" && event.matchId === matchId
              )
            ),
          "the scored-over leaderboard event",
          90000
        ),
        waitFor(
          () =>
            [clientA, clientB].every((client) =>
              client.events.some(
                (event) =>
                  event.type === "commentary" && event.matchId === matchId
              )
            ),
          "completed commentary event"
        )
      ]);

      const receivedByClient = [clientA, clientB].map((client) =>
        client.events
          .filter((event) => event.type === "ball" && event.matchId === matchId)
          .map((event) => event.seq)
      );
      const verifiedThrough = Math.min(
        ...receivedByClient.map((sequences) => sequences.at(-1) || 0)
      );
      assert.ok(verifiedThrough >= 6);
      const balls = await Ball.find({
        matchId,
        seq: { $lte: verifiedThrough }
      })
        .sort({ seq: 1 })
        .lean();
      const match = await Match.findOne({ matchId }).lean();
      assert.ok(balls.length >= 6);
      assert.ok(match.lastBallSeq >= verifiedThrough);
      assert.deepEqual(
        balls.map((ball) => ball.seq),
        Array.from({ length: verifiedThrough }, (_, index) => index + 1)
      );
      for (const [index, client] of [clientA, clientB].entries()) {
        const received = receivedByClient[index];
        assert.deepEqual(
          received.filter((sequence) => sequence <= verifiedThrough),
          balls.map((ball) => ball.seq)
        );
        assert.equal(new Set(received).size, received.length);
        for (const ball of balls) {
          const persisted = await Ball.exists({ matchId, seq: ball.seq });
          const committedMatch = await Match.findOne({ matchId })
            .select("lastBallSeq")
            .lean();
          assert.ok(persisted);
          assert.ok(committedMatch.lastBallSeq >= ball.seq);
        }
      }

      const completedPrediction = await Prediction.findOne({
        matchId,
        innings: 1,
        over: 1
      }).lean();
      assert.equal(completedPrediction.status, "scored");
      for (const client of [clientA, clientB]) {
        const leaderboardEvents = client.events.filter(
          (event) => event.type === "leaderboard" && event.matchId === matchId
        );
        assert.equal(leaderboardEvents.length, 1);
        assert.equal(leaderboardEvents[0].data[0]?.user?.name, "Integration Fan");
      }

      const commentaryEvent = clientA.events.find(
        (event) => event.type === "commentary" && event.matchId === matchId
      );
      assert.ok(commentaryEvent);
      for (const client of [clientA, clientB]) {
        assert.equal(
          eventCount(
            client,
            (event) =>
              event.type === "commentary" &&
              event.matchId === matchId &&
              event.ballSeq === commentaryEvent.ballSeq
          ),
          1
        );
      }
      const commentaryRecord = await Commentary.findOne({
        matchId,
        ballSeq: commentaryEvent.ballSeq
      }).lean();
      assert.equal(commentaryRecord.generationStatus, "completed");
      assert.equal(
        aiStub.state.calls.filter(
          (call) =>
            call.type === "commentary" &&
            call.matchId === matchId &&
            call.ballSeq === commentaryEvent.ballSeq
        ).length,
        1
      );
    });

    const staleMatchId = `stale-${randomUUID().replace(/-/g, "")}`;
    const firstStaleSeen = deferred();
    const secondStaleSeen = deferred();
    const staleFirstResponse = deferred();
    const staleControl = {
      calls: 0,
      firstSeen: firstStaleSeen,
      secondSeen: secondStaleSeen,
      firstResponse: staleFirstResponse,
      firstInstance: undefined,
      secondInstance: undefined
    };
    aiStub.state.staleJobs.set(staleMatchId, staleControl);
    await Match.create({
      matchId: staleMatchId,
      title: "Commentary lease integration test",
      teamA: "Stale A",
      teamB: "Stale B",
      venue: "Local Integration Ground",
      format: "T20",
      status: "scheduled",
      lastBallSeq: 1
    });
    await Ball.create({
      matchId: staleMatchId,
      seq: 1,
      innings: 1,
      over: 0,
      ball: 1,
      batsman: "Persisted Batter",
      bowler: "Persisted Bowler",
      runs: 1,
      extras: 0,
      totalRuns: 1,
      isWicket: false,
      isLegalDelivery: true
    });
    const staleClientA = await listenForEvents(portA, staleMatchId, 0, fanToken);
    sockets.add(staleClientA.socket);
    const staleClientB = await listenForEvents(portB, staleMatchId, 0, fanToken);
    sockets.add(staleClientB.socket);
    await Commentary.create({
      matchId: staleMatchId,
      ballSeq: 1,
      innings: 1,
      over: 0,
      ball: 1,
      generationStatus: "pending",
      attemptCount: 0,
      nextAttemptAt: new Date()
    });

    await check("a stale commentary worker cannot overwrite or rebroadcast after lease takeover", async () => {
      await waitFor(() => firstStaleSeen.promise, "first commentary provider call", 15000);
      const initialJob = await Commentary.findOne({
        matchId: staleMatchId,
        ballSeq: 1
      }).lean();
      assert.equal(initialJob.generationStatus, "processing");
      await Commentary.updateOne(
        { _id: initialJob._id, leaseToken: initialJob.leaseToken },
        { $set: { leaseExpiresAt: new Date(Date.now() - 1000) } }
      );
      await waitFor(
        () => secondStaleSeen.promise,
        "a second worker claiming the expired commentary lease",
        15000
      );
      await waitFor(
        async () =>
          (await Commentary.findOne({ matchId: staleMatchId, ballSeq: 1 })
            .select("generationStatus")
            .lean())?.generationStatus === "completed",
        "commentary completion after lease takeover",
        15000
      );
      staleFirstResponse.resolve();
      await delay(400);

      const finalJob = await Commentary.findOne({
        matchId: staleMatchId,
        ballSeq: 1
      }).lean();
      assert.equal(finalJob.attemptCount, 2);
      assert.equal(finalJob.text, "Fresh worker response after the lease expired.");
      for (const client of [staleClientA, staleClientB]) {
        assert.equal(
          eventCount(
            client,
            (event) =>
              event.type === "commentary" &&
              event.matchId === staleMatchId &&
              event.ballSeq === 1
          ),
          1
        );
        const event = client.events.find(
          (item) =>
            item.type === "commentary" &&
            item.matchId === staleMatchId &&
            item.ballSeq === 1
        );
        assert.equal(event.data.text, finalJob.text);
      }
    });

    const sequenceAtDisconnect = Math.max(
      0,
      ...clientA.events
        .filter((event) => event.type === "ball" && event.matchId === matchId)
        .map((event) => event.seq)
    );
    const beforeLeaderCrash = await Match.findOne({ matchId })
      .select("lastBallSeq simulatorLease")
      .lean();

    await stopBackend(backendB);
    backendB = undefined;

    const crashedJobMatchId = `crash-${randomUUID().replace(/-/g, "")}`;
    const firstCrashCallSeen = deferred();
    const secondCrashCallSeen = deferred();
    const abandonedCrashResponse = deferred();
    const crashControl = {
      calls: 0,
      firstSeen: firstCrashCallSeen,
      secondSeen: secondCrashCallSeen,
      firstResponse: abandonedCrashResponse,
      firstInstance: undefined,
      secondInstance: undefined
    };
    aiStub.state.staleJobs.set(crashedJobMatchId, crashControl);
    await Match.create({
      matchId: crashedJobMatchId,
      title: "Commentary worker crash integration test",
      teamA: "Crash A",
      teamB: "Crash B",
      venue: "Local Integration Ground",
      format: "T20",
      status: "scheduled",
      lastBallSeq: 1
    });
    await Ball.create({
      matchId: crashedJobMatchId,
      seq: 1,
      innings: 1,
      over: 0,
      ball: 1,
      batsman: "Persisted Batter",
      bowler: "Persisted Bowler",
      runs: 2,
      extras: 0,
      totalRuns: 2,
      isWicket: false,
      isLegalDelivery: true
    });
    await Commentary.create({
      matchId: crashedJobMatchId,
      ballSeq: 1,
      innings: 1,
      over: 0,
      ball: 1,
      generationStatus: "pending",
      attemptCount: 0,
      nextAttemptAt: new Date()
    });
    await waitFor(
      () => firstCrashCallSeen.promise,
      "the first commentary worker provider call",
      15000
    );
    assert.equal(
      crashControl.firstInstance,
      "integration-instance-a",
      "Only backend A should be available to claim this initial worker attempt"
    );

    await stopBackend(backendA, "SIGKILL");
    backendA = undefined;
    backendB = startBackend(portB, {
      mongoUri,
      redisUrl: integrationRedisUrl,
      jwtSecret,
      aiBaseUrl,
      aiApiKey: "integration-instance-b"
    });
    await waitForHealth(backendB);
    const crashRecoveryClient = await listenForEvents(
      portB,
      crashedJobMatchId,
      0,
      fanToken
    );
    sockets.add(crashRecoveryClient.socket);

    await check("commentary job recovers after its backend process dies", async () => {
      await waitFor(
        () => secondCrashCallSeen.promise,
        "the second process reclaiming the expired commentary job",
        15000
      );
      await waitFor(
        async () =>
          (await Commentary.findOne({
            matchId: crashedJobMatchId,
            ballSeq: 1
          })
            .select("generationStatus")
            .lean())?.generationStatus === "completed",
        "recovered commentary job completion",
        15000
      );
      abandonedCrashResponse.resolve(true);
      await delay(300);
      const recoveredJob = await Commentary.findOne({
        matchId: crashedJobMatchId,
        ballSeq: 1
      }).lean();
      assert.equal(recoveredJob.generationStatus, "completed");
      assert.equal(recoveredJob.attemptCount, 2);
      assert.equal(
        recoveredJob.text,
        "Fresh worker response after the lease expired."
      );
      assert.equal(crashControl.secondInstance, "integration-instance-b");
      await waitFor(
        () =>
          eventCount(
            crashRecoveryClient,
            (event) =>
              event.type === "commentary" &&
              event.matchId === crashedJobMatchId &&
              event.ballSeq === 1
          ) === 1,
        "one broadcast of recovered commentary"
      );
    });

    await check("a second process takes over the simulator after its leader exits", async () => {
      await waitFor(
        async () => {
          const [current, newestBall] = await Promise.all([
            Match.findOne({ matchId })
              .select("lastBallSeq simulatorLease status")
              .lean(),
            Ball.findOne({ matchId }).sort({ seq: -1 }).select("seq").lean()
          ]);
          return (
            current?.status === "live" &&
            current.simulatorLease?.ownerId &&
            current.simulatorLease.ownerId !== originalOwner &&
            current.simulatorLease.fencingToken >
              beforeLeaderCrash.simulatorLease.fencingToken &&
            newestBall?.seq > beforeLeaderCrash.lastBallSeq
          );
        },
        "new simulator leader and persisted delivery after process death",
        60000
      );
    });

    const stopped = await api(
      portB,
      `/api/admin/matches/${matchId}/simulate/stop`,
      { method: "POST", token: adminToken, body: {} }
    );
    assert.equal(stopped.response.status, 200);
    await waitFor(
      async () =>
        (await Match.findOne({ matchId }).select("status").lean())?.status ===
        "paused",
      "simulation pause",
      5000
    );
    await delay(500);
    const replayThrough = await Match.findOne({ matchId })
      .select("lastBallSeq")
      .lean();
    const expectedReplay = await Ball.find({
      matchId,
      seq: { $gt: sequenceAtDisconnect, $lte: replayThrough.lastBallSeq }
    })
      .sort({ seq: 1 })
      .select("seq")
      .lean();

    backendA = startBackend(portA, {
      mongoUri,
      redisUrl: integrationRedisUrl,
      jwtSecret,
      aiBaseUrl,
      aiApiKey: "integration-instance-a"
    });
    await waitForHealth(backendA);
    const replayClient = await listenForEvents(
      portA,
      matchId,
      sequenceAtDisconnect,
      fanToken
    );
    sockets.add(replayClient.socket);

    await check("WebSocket reconnect replays missed balls in order before live delivery", async () => {
      const expectedSequences = expectedReplay.map((ball) => ball.seq);
      await waitFor(
        () =>
          replayClient.events.filter(
            (event) => event.type === "ball" && event.matchId === matchId
          ).length >= expectedSequences.length,
        "persisted ball replay",
        15000
      );
      const replayed = replayClient.events
        .filter((event) => event.type === "ball" && event.matchId === matchId)
        .map((event) => event.seq);
      assert.deepEqual(replayed, expectedSequences);

      const resumed = await api(
        portB,
        `/api/admin/matches/${matchId}/simulate/start`,
        { method: "POST", token: adminToken, body: {} }
      );
      assert.ok([200, 202].includes(resumed.response.status));
      const nextSequence = replayThrough.lastBallSeq + 1;
      await waitFor(
        () =>
          eventCount(
            replayClient,
            (event) =>
              event.type === "ball" &&
              event.matchId === matchId &&
              event.seq === nextSequence
          ) === 1,
        "new live ball after replay",
        15000
      );
    });

    const finalBalls = await Ball.find({ matchId }).sort({ seq: 1 }).lean();
    assert.equal(
      new Set(finalBalls.map((ball) => ball.seq)).size,
      finalBalls.length
    );
    assert.deepEqual(
      finalBalls.map((ball) => ball.seq),
      Array.from({ length: finalBalls.length }, (_, index) => index + 1)
    );
    console.log(
      `PASS persisted sequence integrity (${finalBalls.length} balls; no duplicate sequence numbers)`
    );
    console.log(
      `AI integration used a local deterministic provider stub (${aiStub.state.calls.length} calls); no external AI credentials were used.`
    );
    console.log("All configured real-infrastructure integration checks passed.");
  } finally {
    for (const socket of sockets) {
      await closeSocket(socket);
    }
    await Promise.all([
      stopBackend(backendA),
      stopBackend(backendB)
    ]);
    for (const staleJob of aiStub?.state.staleJobs.values() || []) {
      staleJob.firstResponse.resolve();
    }
    if (aiStub?.server.listening) {
      await new Promise((resolve) => aiStub.server.close(resolve));
    }
    if (redisProbe) {
      await redisProbe.quit().catch(() => {});
    }
    if (connectedToMongo) {
      await mongoose.connection.dropDatabase().catch(() => {});
      await mongoose.disconnect().catch(() => {});
    }
  }
};

main().catch((error) => {
  console.error(`REAL INTEGRATION TESTS NOT PASSED: ${error.message}`);
  process.exitCode = 1;
});
