import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import authRoutes from "./routes/authRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import matchRoutes from "./routes/matchRoutes.js";
import { notFoundMiddleware } from "./middleware/errorMiddleware.js";
import errorMiddleware from "./middleware/errorMiddleware.js";

const app = express();

app.disable("x-powered-by");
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

app.use(notFoundMiddleware);
app.use(errorMiddleware);

export default app;