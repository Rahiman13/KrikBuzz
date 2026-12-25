# KrikBuzz Live

A real-time cricket score and match centre supporting **T20**, **ODI**, and **Test** formats, live ball-by-ball WebSocket broadcasting, next-over fan predictions and leaderboards, moderated matchroom chat, asynchronous AI commentary, fact-grounded Ask Match AI, and a role-protected Admin Broadcast Control Room.

---

## 1. Main Features

- **Live Match Centre (`/` and `/match/:id`):** Real-time updates on both the Home dashboard and Match Centre scoreboard, recent-ball strip, batting/bowling team roles (`BATTING NOW` / `BOWLING NOW`), toss summary, and official result banners.
- **Full Cricket Rules Engine:**
  - **T20 & ODI:** 20/50-over limits, automatic run-chase termination, win by runs/wickets, ties, no-ball boundaries, wide/no-ball extras reconciliation, byes/leg-byes, run-out wicket exclusions, ball-6 strike rotation, and multi-bowler rotation per innings.
  - **Test Matches:** 4-innings lifecycle, toss- and follow-on-aware batting order, innings declarations (`d` marker), follow-on eligibility/enforce/decline, innings victories (`innings_and_runs`), duration-expiry draw vs. 4th-innings all-out tie, and abandonment (`no_result`).
- **Next-Over Predictions & Leaderboard:** Server-authoritative bucket predictions (`0-5`, `6-10`, `11+`), atomic lock checks, idempotent settlement (`+10` exact / `+3` adjacent / `0` otherwise), and live leaderboard broadcasts.
- **Moderated Live Chat:** Authenticated fan messaging with fail-closed AI moderation, MongoDB-backed atomic rate limiting (`5` messages / `10s`), history pagination, and real-time delivery.
- **AI Commentary & Ask Match AI:** Asynchronous commentary job queue with lease recovery and deterministic fallback commentary; Ask Match combines intent classification, innings-specific statistics, over-by-over lookups, heuristic win estimates (separating win % from model reliability), and optional AI phrasing.
- **Admin Control Room (`/admin`):** Create/edit matches (with strict post-start lock on teams/format), record toss, start/stop simulation, soft-archive matches (retaining all history), and Test-only controls (**Declare Innings**, **Follow-On Decision**, **Complete Match**).

---

## 2. Technology Stack

| Layer | Stack |
| --- | --- |
| **Frontend** | React 19, Vite 8, Tailwind CSS v4, React Router DOM 7, Axios, Lucide React, native WebSocket API, Vitest + React Testing Library |
| **Backend** | Node.js (ESM), Express 5, Mongoose 9 (MongoDB transactions), `ws` WebSocket server, `redis` v6 (Pub/Sub + distributed rate limiting), Helmet, CORS, `bcryptjs`, `jsonwebtoken` (HS256) |
| **Hosting Targets** | Backend: **Render** (Web Service + Render Key Value / Valkey) · Frontend: **Vercel** · Database: **MongoDB Atlas** |

---

## 3. Architecture Overview

```text
Vercel Frontend (React SPA, dist/)
   │  HTTPS REST (/api/*) + WSS (/ws, Sec-WebSocket-Protocol bearer auth)
   ▼
Render Backend (Express 5 + ws + Simulator + Commentary Worker)
   ├── MongoDB Atlas (replica set — matches, balls, predictions, chat, commentary, users)
   └── Render Key Value / Valkey (Pub/Sub channel krikbuzz:events:v1 + distributed rate limits)
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for Mermaid diagrams and subsystem details.

---

## 4. Prerequisites

- **Node.js** v20 LTS or v22 LTS
- **MongoDB** v6+ **replica set** (required for transactions used in atomic ball creation and prediction settlement)
- **Redis** v7+ or Valkey (optional in local `development`/`test`; **mandatory** in `production` for fail-closed rate limiting and cross-instance WebSocket broadcasting)
- Optional: **Gemini** or **OpenAI** API key for live AI commentary, chat moderation, and AI-assisted phrasing

---

## 5. Local Setup Instructions

### 1. Backend
```bash
cd backend
npm install
cp .env.example .env
# Fill in MONGODB_URI and JWT_SECRET (min 32 bytes) in backend/.env
npm run dev
```
The backend binds to `0.0.0.0` on `PORT` (default `5000`).

### 2. Frontend
```bash
cd frontend
npm install
cp .env.example .env
# Default points to http://localhost:5000/api and ws://localhost:5000/ws
npm run dev
```
Open `http://localhost:5173`.

### 3. Optional Admin Bootstrap (local/initial setup only)
```bash
cd backend
npm run admin:create
```
Refuses creation if an admin account already exists.

---

## 6. Environment Variables (Names Only)

### Backend (`backend/.env.example`)
| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP/WS port (default `5000`; Render supplies port automatically) |
| `NODE_ENV` | `development`, `test`, `staging`, or `production` |
| `TRUST_PROXY` | `false`/`0` locally; exact hop count (`1`–`10`, e.g. `1` on Render) behind reverse proxy |
| `MONGODB_URI` | MongoDB Atlas replica-set connection string |
| `REDIS_URL` | Redis / Render Key Value connection URL (required in `production`) |
| `JWT_SECRET` | Random secret, ≥ 32 bytes (`HS256`) |
| `JWT_EXPIRES_IN` | Token duration (e.g. `7d`) |
| `CLIENT_URL` | Exact allowed CORS origin (no trailing slash, no `*`) |
| `AI_PROVIDER` | `gemini` or `openai` |
| `AI_API_KEY` | Server-side AI provider key (never expose to frontend) |
| `AI_BASE_URL` | Provider base URL |
| `AI_MODEL` | Model identifier (e.g. `gemini-2.5-flash` or `gpt-4o-mini`) |
| `AI_MODERATION_TIMEOUT_MS` | Chat moderation timeout (`5000`) |
| `AI_ASK_MATCH_TIMEOUT_MS` | Ask Match timeout (`10000`) |
| `AI_COMMENTARY_TIMEOUT_MS` | Commentary generation timeout (`10000`) |
| `COMMENTARY_MAX_ATTEMPTS` | Commentary retry attempts (`3`) |
| `COMMENTARY_RETRY_DELAY_MS` | Commentary retry base delay (`1000`) |
| `COMMENTARY_LEASE_MS` | Commentary job lease duration (`30000`, must exceed timeout) |
| `COMMENTARY_POLL_INTERVAL_MS` | Commentary worker poll interval (`1000`) |

### Frontend (`frontend/.env.example` — build-time, public!)
| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Deployed backend REST URL including `/api` |
| `VITE_WS_URL` | Deployed backend WebSocket URL including `/ws` (`wss://` in production) |

> Never put `MONGODB_URI`, `REDIS_URL`, `JWT_SECRET`, or `AI_API_KEY` in any `VITE_` variable.

---

## 7. Test, Lint & Build Commands

```bash
# Backend unit & integration suite (node --test)
cd backend && npm test

# Frontend lint, build, and tests
cd frontend && npm run lint
cd frontend && npm run build
cd frontend && npm test
```

---

## 8. Deployment Instructions (Render + Vercel)

### Backend on Render (`render.yaml` Blueprint)
- **Root Directory:** `backend`
- **Build Command:** `npm ci`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health/ready` (returns `200` when MongoDB and Redis are ready)
- **Redis-compatible Service:** Render Key Value / Valkey (`krikbuzz-valkey`), connected via internal `REDIS_URL`
- Set `NODE_ENV=production`, `TRUST_PROXY=1`, `MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL` (exact Vercel production URL), and `AI_API_KEY` in the Render dashboard.

### Frontend on Vercel (`frontend/vercel.json`)
- **Root Directory:** `frontend`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **SPA Routing:** Configured in `frontend/vercel.json` to rewrite all routes to `/index.html`.
- Set `VITE_API_BASE_URL` (`https://<render-service>.onrender.com/api`) and `VITE_WS_URL` (`wss://<render-service>.onrender.com/ws`) in Vercel environment settings.

See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) for monitoring, rollback, and staging checks, [ARCHITECTURE.md](ARCHITECTURE.md) for system diagrams, [TEST_LOG.md](TEST_LOG.md) for verification details, [AI_USAGE_LOG.md](AI_USAGE_LOG.md) for AI transparency, and [DEVELOPER_HANDOVER.md](DEVELOPER_HANDOVER.md) for the code ownership guide.

---

## 9. Deployment & Repository Links

- **GitHub Repository (existing backend remote):** `https://github.com/Rahiman13/KrikBuzz` *(currently tracks `backend/` only with 1 commit on `2026-12-23`; unified monorepo publication pending owner approval)*
- **Live Frontend URL (Vercel):** *Pending external deployment*
- **Live Backend URL (Render):** *Pending external deployment*

---

## 10. Known Limitations & Test Accounts

- **Hosting plan sleep/availability:** Render free web services sleep after inactivity (cold start latency), and Render free Key Value instances are ephemeral and not SLA-backed for uninterrupted availability through January 31. Upgrade plans if uninterrupted always-on availability is required.
- **Unimplemented cricket rules:** T20 Super Over, rain-shortened DLS targets, and real player roster entities (simulator uses demo player names).
- **Pagination caps:** `GET /api/matches` and `GET /api/matches/:id/balls` are currently unbounded (sufficient for modest archives; pagination recommended for large Test archives).
- **Test accounts:** No public production test credentials are embedded in this repository. Use `POST /api/auth/signup` to register a fan account after deployment, or run `npm run admin:create` against your own database.
