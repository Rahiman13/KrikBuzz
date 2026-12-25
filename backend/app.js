import express from "express";
import cors from "cors";
import helmet from "helmet";
import mongoose from "mongoose";
import { env, parseTrustProxySetting } from "./config/env.js";
import authRoutes from "./routes/authRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import matchRoutes from "./routes/matchRoutes.js";
import errorMiddleware, { notFoundMiddleware } from "./middleware/errorMiddleware.js";
import { getDistributedRateLimitStatus } from "./services/distributedRateLimitService.js";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", parseTrustProxySetting(env.TRUST_PROXY));
app.use(
  helmet({
    contentSecurityPolicy: env.NODE_ENV === "production" ? undefined : false,
    hsts:
      env.NODE_ENV === "production"
        ? { maxAge: 15552000, includeSubDomains: true }
        : false
  })
);
app.use(cors({ origin: env.CLIENT_URL }));
app.use(express.json());

app.use("/api/matches", matchRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);

app.get("/api/health", (req, res) => {
  res.status(200).json({
    status: "ok"
  });
});

app.get("/api/health/ready", (req, res) => {
  const mongoReady = mongoose.connection.readyState === 1;
  const redisConfigured = Boolean(env.REDIS_URL);
  const redisReady = redisConfigured
    ? getDistributedRateLimitStatus().ready
    : true;
  const redisRequired = env.NODE_ENV === "production" && !redisConfigured;
  const ready = mongoReady && redisReady && !redisRequired;

  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "degraded",
    checks: {
      mongodb: mongoReady ? "up" : "down",
      redis: !redisConfigured
        ? env.NODE_ENV === "production"
          ? "missing"
          : "optional"
        : redisReady
        ? "up"
        : "down"
    }
  });
});

app.use(notFoundMiddleware);
app.use(errorMiddleware);

export default app;