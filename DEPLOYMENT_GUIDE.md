# KrikBuzz Live — Staging & Production Deployment Guide

This guide documents the exact runtime requirements, environment variables, startup/shutdown procedures, health checks, monitoring, and rollback process for **KrikBuzz Live** (`backend/` + `frontend/`).

> Never commit `.env` files, API keys, JWT secrets, or database/Redis connection strings to source control.

---

## 1. Architecture Overview

- **Backend (`backend/`):** Node.js (ESM) Express 5 + native WebSocket (`ws` on `/ws`) + MongoDB (`mongoose` with transactions → **replica set required**) + Redis (`redis` v6 for pub/sub fanout and fail-closed distributed rate limiting).
- **Frontend (`frontend/`):** React 19 + Vite static SPA built to `frontend/dist/` with route-level code splitting.
- **Live Sync:** Single-origin CORS (`CLIENT_URL`) and WebSocket bearer authentication via `Sec-WebSocket-Protocol: krikbuzz.v1, bearer.<jwt>` (never query-string tokens).

---

## 2. Infrastructure Requirements

| Service | Requirement | Staging | Production |
| --- | --- | --- | --- |
| **Node.js** | v20 LTS or v22 LTS | Required | Required |
| **MongoDB** | v6+ **Replica Set** (transactions used for atomic ball persistence & prediction settlement) | Dedicated staging DB | Managed replica set (e.g., Atlas M10+) with automated backups |
| **Redis** | **v7.x** (supports Lua `EVAL`, `INCR`/`PEXPIRE`/`PTTL`, Pub/Sub) with TLS (`rediss://`) in prod | Strongly recommended | **Mandatory** (`NODE_ENV=production` fails closed `503` without Redis) |
| **AI Provider** | Valid `AI_PROVIDER` (`gemini` or `openai`), `AI_API_KEY`, and current `AI_MODEL` (e.g. `gemini-2.5-flash` or `gpt-4o-mini`) | Staging key with rate limits | Production key with alerting |

> Note: `redisEventTransport` uses Redis Pub/Sub (`krikbuzz:events:v1`) for real-time cross-instance broadcasting of `ball`, `chat`, `leaderboard`, `commentary`, and `match_state` events. Pub/Sub is not durable; clients automatically recover missed deliveries via REST / sequence replay (`since`).

---

## 3. Environment Variables (Names Only)

### Backend (`backend/`)

| Variable | Required | Default | Staging / Production Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | Set to `staging` or `production` (strict rate-limiter & CSP/HSTS behavior triggers when not `development`/`test`) |
| `PORT` | No | `5000` | HTTP + WS listening port |
| `TRUST_PROXY` | Behind proxy | `false` | Set to exact hop count (e.g., `1` behind nginx/ALB/Render/Railway). Accepts `false`/`0` or integer `1`–`10` only. Never trusts arbitrary headers. |
| `MONGODB_URI` | **Yes** | — | Replica-set connection string |
| `REDIS_URL` | **Prod/Multi-instance** | `""` | `redis://` or `rediss://` URL. Without Redis, non-dev rate limiters return `503` |
| `JWT_SECRET` | **Yes** | — | Cryptographically random secret, **at least 32 bytes** (`HS256`) |
| `JWT_EXPIRES_IN` | No | `7d` | Positive duration (`30m`, `7d`, `1y`) |
| `CLIENT_URL` | **Yes** | `http://localhost:5173` | Exact frontend origin (e.g. `https://app.krikbuzz.example.com`) — no trailing slash, no wildcard `*` |
| `AI_PROVIDER` | No | `openai` | `gemini` or `openai` |
| `AI_API_KEY` | For AI features | — | Server-side only; never exposed to frontend |
| `AI_BASE_URL` | No | Provider default | `https://generativelanguage.googleapis.com/v1beta` (Gemini) or `https://api.openai.com/v1` (OpenAI) |
| `AI_MODEL` | Recommended | `gemini-2.5-flash` / `gpt-4o-mini` | Avoid deprecated `gemini-2.0-flash` |
| `AI_MODERATION_TIMEOUT_MS` | No | `5000` | Chat moderation request timeout |
| `AI_ASK_MATCH_TIMEOUT_MS` | No | `10000` | Ask Match AI timeout |
| `AI_COMMENTARY_TIMEOUT_MS` | No | `10000` | Commentary generation timeout |
| `COMMENTARY_MAX_ATTEMPTS` | No | `3` | Retry limit per ball commentary job |
| `COMMENTARY_RETRY_DELAY_MS` | No | `1000` | Base retry backoff |
| `COMMENTARY_LEASE_MS` | No | `30000` | Must exceed `AI_COMMENTARY_TIMEOUT_MS` |
| `COMMENTARY_POLL_INTERVAL_MS` | No | `1000` | Commentary worker poll interval |

### Frontend (`frontend/` — build-time variables)

| Variable | Required | Example (Staging / Prod) |
| --- | --- | --- |
| `VITE_API_BASE_URL` | **Yes** | `https://api.krikbuzz.example.com/api` (must include `/api`) |
| `VITE_WS_URL` | **Yes** | `wss://api.krikbuzz.example.com/ws` (must include `/ws`, use `wss://` over HTTPS) |

---

## 4. Startup & Build Procedures

### Backend
```bash
cd backend
npm ci --omit=dev
npm start
```
Startup sequence (`server.js`):
1. `validateEnv()` validates MongoDB URI, `JWT_SECRET` (≥ 32 bytes), `TRUST_PROXY`, `REDIS_URL`, and AI timeouts.
2. Connects to MongoDB (`serverSelectionTimeoutMS: 10000`).
3. Initializes demo match if missing.
4. If `REDIS_URL` is configured, connects publisher + subscriber clients and attaches distributed rate limiting + Pub/Sub transport.
5. Starts commentary background workers and simulator lease loop.
6. Attaches WebSocket server on `/ws` and starts HTTP listener.

### Frontend
```bash
cd frontend
npm ci
npm run build
```
Serve `frontend/dist/` via any static host/CDN (Nginx, Cloudflare Pages, Vercel, Netlify, S3+CloudFront) with SPA fallback rewriting unknown paths to `/index.html`.

### Nginx Reverse Proxy Snippet (Example)
```nginx
location /api/ {
  proxy_pass http://127.0.0.1:5000;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}

location /ws {
  proxy_pass http://127.0.0.1:5000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_read_timeout 75s;
}
```
Set `TRUST_PROXY=1` on the backend when sitting behind this single reverse proxy hop.

---

## 5. Health Checks & Graceful Shutdown

- **Liveness:** `GET /api/health` → `200 { "status": "ok" }`
- **Readiness:** `GET /api/health/ready` → `200 { "status": "ready", "checks": { "mongodb": "up", "redis": "up" } }` or `503 { "status": "degraded", ... }` (no credentials or URIs returned).
  - In `production`, returns `503` if `REDIS_URL` is missing or disconnected, or if MongoDB is disconnected.
- **Graceful Shutdown (`SIGINT` / `SIGTERM`):**
  1. Closes WebSocket server (`closeWebSocketServer()`).
  2. Stops active match simulations and releases leases (`stopSimulation()`).
  3. Closes HTTP listener (`server.close()`).
  4. Stops commentary workers, flushes event broadcaster & Redis publisher, disconnects Redis and MongoDB.

---

## 6. Logging & Monitoring Recommendations

Monitor:
- `GET /api/health/ready` HTTP status (alert on sustained `503`).
- `429` rate-limit spikes and `503` moderation/AI errors (server logs emit `provider=... model=... code=... status=...` without secrets).
- Simulator lease loss warnings and Redis reconnect/end errors.
- Commentary job backlog (`generationStatus: "pending" | "failed"`).
- MongoDB replica-set lag, disk usage, and transaction abort rate.

---

## 7. Staging Verification Checklist

Before cutting over production traffic:
1. Confirm `GET /api/health/ready` returns `200` with `mongodb: "up"` and `redis: "up"`.
2. Verify `X-Forwarded-For` IP handling works under `TRUST_PROXY=1` (auth rate limiter separates distinct clients).
3. Probe AI chat moderation + Ask Match with your configured `AI_API_KEY` and `AI_MODEL` (ensure no `404 model-not-found` / `401 invalid-api-key`).
4. Run full authenticated browser E2E across two fan sessions + one admin session: signup/login, toss, T20/ODI chase, Test match declaration/follow-on/draw, predictions & leaderboard settlement, chat moderation, AI commentary, and WS disconnect/replay.
5. Verify two backend instances share WebSocket events (`ball`, `match_state`, `chat`, `leaderboard`, `commentary`) through Redis Pub/Sub.

---

## 8. Rollback Procedure

1. **Frontend:** Re-point CDN/static host to the previous immutable `dist/` release artifact.
2. **Backend:** Deploy the previous container image / Git commit tag and restart gracefully (`SIGTERM` lets active ball transactions and simulator leases close cleanly).
3. **Database:** All Task 33–41 schema additions (`archivedAt`, `toss`, `testState`, extended `result.outcome`) are backward-compatible and optional — no destructive migrations are required for rollback. If data restoration is ever needed, restore from the pre-deploy MongoDB snapshot into an isolated database first and verify before switching `MONGODB_URI`.
4. **Verification:** Confirm `GET /api/health/ready` returns `200` and live clients reconnect cleanly over `/ws`.
