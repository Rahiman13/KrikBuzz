import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

const testJwtSecret = "isolated-auth-tests-jwt-secret-at-least-32-bytes";
const environmentKeys = [
  "JWT_SECRET",
  "JWT_EXPIRES_IN",
  "NODE_ENV",
  "REDIS_URL"
];
const originalEnvironment = Object.fromEntries(
  environmentKeys.map((key) => [key, process.env[key]])
);

process.env.JWT_SECRET = testJwtSecret;
process.env.JWT_EXPIRES_IN = "1h";
process.env.NODE_ENV = "test";
process.env.REDIS_URL = "";

const users = new Map();
const makeQuery = (result) => ({
  select() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(result).then(resolve, reject);
  }
});

const listen = async (app) => {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`
  };
};

const closeServer = (server) =>
  new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

let app;
let authRoutes;
let authMiddleware;
let adminMiddleware;
let errorMiddleware;
let User;
let env;
let validateJwtConfiguration;
let configureDistributedRateLimitStore;
let productionServer;
let authServer;
let protectedServer;
let productionBaseUrl;
let authBaseUrl;
let protectedBaseUrl;
let originalUserMethods;
let signupToken;
let signupUser;

const signupEmail = `signup-${randomUUID()}@example.test`;
const duplicateEmail = `duplicate-${randomUUID()}@example.test`;
const loginEmail = `login-${randomUUID()}@example.test`;
const password = "StrongPassword123";

const requestAuth = async (path, body, clientIp) => {
  const response = await fetch(`${authBaseUrl}/api/auth/${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": clientIp
    },
    body: JSON.stringify(body)
  });

  return { response, body: await response.json() };
};

const requestProtected = async (token) => {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  const response = await fetch(`${protectedBaseUrl}/admin`, { headers });
  return { response, body: await response.json() };
};

before(async () => {
  [
    { default: app },
    { default: authRoutes },
    { default: authMiddleware },
    { default: adminMiddleware },
    { default: errorMiddleware },
    { default: User },
    { env, validateJwtConfiguration },
    { configureDistributedRateLimitStore }
  ] = await Promise.all([
    import("../app.js"),
    import("../routes/authRoutes.js"),
    import("../middleware/authMiddleware.js"),
    import("../middleware/adminMiddleware.js"),
    import("../middleware/errorMiddleware.js"),
    import("../models/User.js"),
    import("../config/env.js"),
    import("../services/distributedRateLimitService.js")
  ]);

  originalUserMethods = {
    findOne: User.findOne,
    findById: User.findById,
    create: User.create
  };

  User.findOne = ({ email }) => makeQuery(users.get(email) || null);
  User.findById = (id) => {
    const user = [...users.values()].find(
      (storedUser) => storedUser.id === id.toString()
    );
    return makeQuery(user || null);
  };
  User.create = async (userData) => {
    const id = new mongoose.Types.ObjectId();
    const user = {
      _id: id,
      id: id.toString(),
      name: userData.name,
      email: userData.email,
      role: userData.role,
      password: await bcrypt.hash(userData.password, 4),
      comparePassword(candidatePassword) {
        return bcrypt.compare(candidatePassword, this.password);
      }
    };

    users.set(user.email, user);
    return user;
  };

  const authTestApp = express();
  authTestApp.set("trust proxy", "loopback");
  authTestApp.use(express.json());
  authTestApp.use("/api/auth", authRoutes);

  const protectedTestApp = express();
  protectedTestApp.get("/admin", authMiddleware, adminMiddleware, (req, res) => {
    res.status(200).json({ id: req.user.id, role: req.user.role });
  });
  authTestApp.use(errorMiddleware);
  protectedTestApp.use(errorMiddleware);

  const [production, auth, protectedRoute] = await Promise.all([
    listen(app),
    listen(authTestApp),
    listen(protectedTestApp)
  ]);

  productionServer = production.server;
  productionBaseUrl = production.baseUrl;
  authServer = auth.server;
  authBaseUrl = auth.baseUrl;
  protectedServer = protectedRoute.server;
  protectedBaseUrl = protectedRoute.baseUrl;
});

after(async () => {
  await Promise.all(
    [productionServer, authServer, protectedServer]
      .filter(Boolean)
      .map(closeServer)
  );

  if (originalUserMethods) {
    User.findOne = originalUserMethods.findOne;
    User.findById = originalUserMethods.findById;
    User.create = originalUserMethods.create;
  }

  users.clear();
  for (const key of environmentKeys) {
    if (originalEnvironment[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = originalEnvironment[key];
    }
  }
});

test("signup validation normalizes input and rejects client-assigned roles", async () => {
  const valid = {
    name: "  Rahiman ",
    email: " RAHIMAN@example.com ",
    password
  };
  const { validateSignupBody } = await import("../validators/authValidator.js");
  const result = validateSignupBody(valid);

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.value, {
    name: "Rahiman",
    email: "rahiman@example.com",
    password
  });

  const roleAttempt = validateSignupBody({ ...valid, role: "admin" });
  assert.ok(roleAttempt.errors.some((error) => error.field === "role"));
});

test("login validation requires a valid email and password", async () => {
  const { validateLoginBody } = await import("../validators/authValidator.js");
  const invalid = validateLoginBody({ email: "not-an-email", password: "" });

  assert.deepEqual(
    invalid.errors.map((error) => error.field),
    ["email", "password"]
  );
});

test("JWT configuration rejects weak secrets and invalid expiry values", () => {
  assert.doesNotThrow(() =>
    validateJwtConfiguration(testJwtSecret, "7d")
  );
  assert.throws(
    () => validateJwtConfiguration("too-short", "7d"),
    /JWT_SECRET/
  );
  assert.throws(
    () => validateJwtConfiguration(testJwtSecret, "sometime"),
    /JWT_EXPIRES_IN/
  );
});

test("health endpoint returns expected status and safe development headers", async () => {
  const response = await fetch(`${productionBaseUrl}/api/health`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
  assert.equal(response.headers.get("x-powered-by"), null);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("strict-transport-security"), null);
});

test("signup route returns validation errors without reaching the database", async () => {
  const { response, body } = await requestAuth(
    "signup",
    { name: "", email: "invalid", password: "short" },
    "198.51.100.1"
  );

  assert.equal(response.status, 400);
  assert.equal(body.success, false);
  assert.equal(body.message, "Request validation failed");
  assert.ok(body.errors.length >= 3);
});

test("successful signup returns a token and safe fan user", async () => {
  const { response, body } = await requestAuth(
    "signup",
    { name: "Signup Test", email: signupEmail, password },
    "198.51.100.2"
  );

  assert.equal(response.status, 201);
  assert.equal(typeof body.token, "string");
  assert.equal(body.user.email, signupEmail);
  assert.equal(body.user.role, "fan");
  assert.equal("password" in body.user, false);
  signupToken = body.token;
  signupUser = body.user;
});

test("duplicate email registration returns conflict", async () => {
  const input = { name: "Duplicate Test", email: duplicateEmail, password };
  const first = await requestAuth("signup", input, "198.51.100.3");
  const duplicate = await requestAuth("signup", input, "198.51.100.3");

  assert.equal(first.response.status, 201);
  assert.equal(duplicate.response.status, 409);
});

test("successful login returns the registered user and a JWT", async () => {
  const signup = await requestAuth(
    "signup",
    { name: "Login Test", email: loginEmail, password },
    "198.51.100.4"
  );
  assert.equal(signup.response.status, 201);

  const login = await requestAuth(
    "login",
    { email: loginEmail, password },
    "198.51.100.4"
  );

  assert.equal(login.response.status, 200);
  assert.equal(login.body.user.id, signup.body.user.id);
  assert.equal(typeof login.body.token, "string");
  assert.equal("password" in login.body.user, false);
});

test("invalid login credentials return unauthorized", async () => {
  const { response, body } = await requestAuth(
    "login",
    { email: signupEmail, password: "WrongPassword123" },
    "198.51.100.5"
  );

  assert.equal(response.status, 401);
  assert.equal(body.message, "Invalid email or password");
});

test("protected route rejects missing, invalid, and expired JWTs", async () => {
  const missing = await requestProtected();
  const invalid = await requestProtected("not.a.valid.jwt");
  const expiredToken = jwt.sign(
    { sub: signupUser.id },
    testJwtSecret,
    { expiresIn: -1 }
  );
  const expired = await requestProtected(expiredToken);

  assert.equal(missing.response.status, 401);
  assert.equal(invalid.response.status, 401);
  assert.equal(expired.response.status, 401);
});

test("fan cannot access admin route and an admin can", async () => {
  const fanResponse = await requestProtected(signupToken);
  const adminId = new mongoose.Types.ObjectId();
  const adminUser = {
    _id: adminId,
    id: adminId.toString(),
    name: "Test Admin",
    email: `admin-${randomUUID()}@example.test`,
    role: "admin"
  };
  users.set(adminUser.email, adminUser);
  const adminToken = jwt.sign(
    { sub: adminUser.id },
    testJwtSecret,
    { expiresIn: "1h" }
  );
  const adminResponse = await requestProtected(adminToken);

  assert.equal(fanResponse.response.status, 403);
  assert.equal(adminResponse.response.status, 200);
  assert.equal(adminResponse.body.role, "admin");
});

test("signup and login rate limits return clear 429 responses", async () => {
  for (const [path, clientIp, body] of [
    ["signup", "198.51.100.20", { name: "", email: "bad", password: "x" }],
    ["login", "198.51.100.21", { email: "bad", password: "" }]
  ]) {
    let lastResponse;

    for (let attempt = 0; attempt < 11; attempt += 1) {
      lastResponse = await requestAuth(path, body, clientIp);
      assert.equal(lastResponse.response.status, attempt < 10 ? 400 : 429);
    }

    assert.equal(lastResponse.body.success, false);
    assert.match(lastResponse.body.message, /Too many .* attempts/);
    assert.ok(lastResponse.response.headers.has("ratelimit-limit"));
    assert.ok(lastResponse.response.headers.has("retry-after"));
  }
});

test("auth routes use shared Redis counters when Redis is configured", async () => {
  const counters = new Map();
  env.REDIS_URL = "redis://mocked-redis";
  configureDistributedRateLimitStore({
    isReady: true,
    async consumeRateLimit({ key, windowMs }) {
      const count = (counters.get(key) || 0) + 1;
      counters.set(key, count);
      return { count, ttlMs: windowMs };
    }
  });

  try {
    let response;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      response = await requestAuth(
        "login",
        { email: "invalid", password: "" },
        "198.51.100.40"
      );
      assert.equal(response.response.status, attempt < 10 ? 400 : 429);
    }
    assert.equal(response.response.headers.get("retry-after"), "900");

    const separateSignupLimit = await requestAuth(
      "signup",
      { name: "", email: "invalid", password: "" },
      "198.51.100.40"
    );
    assert.equal(separateSignupLimit.response.status, 400);
  } finally {
    configureDistributedRateLimitStore(null);
    env.REDIS_URL = "";
  }
});
