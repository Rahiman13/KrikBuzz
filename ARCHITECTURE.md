# KrikBuzz Live — System Architecture

This document describes the actual implemented architecture of **KrikBuzz Live** (`D:\KrikBuzz\backend` + `D:\KrikBuzz\frontend`).

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
  User["Browser (Fan / Admin)"]
  Vercel["Vercel Static SPA (frontend/dist)"]
  Render["Render Web Service (Express 5 + ws)"]
  Atlas["MongoDB Atlas (Replica Set)"]
  Valkey["Render Key Value / Valkey (Redis-compatible)"]
  AI["AI Provider (Gemini / OpenAI)"]

  User -->|HTTPS| Vercel
  User -->|"HTTPS REST /api/*"| Render
  User -->|"WSS /ws (Sec-WebSocket-Protocol)"| Render
  Render -->|"Mongoose + Transactions"| Atlas
  Render -->|"Pub/Sub + Rate Limits"| Valkey
  Render -->|"Moderation, Commentary, Ask AI"| AI
```

---

## 2. Frontend / Backend Communication

- **REST Client (`frontend/src/api/apiClient.js`):** Axios instance pointing to `VITE_API_BASE_URL` with a `15s` timeout, automatic `Authorization: Bearer <jwt>` injection, normalized error objects, and a `401` interceptor that clears expired/rejected sessions.
- **WebSocket Client (`frontend/src/services/websocketService.js`):** Native WebSocket connecting to `VITE_WS_URL?matchId=<id>&since=<lastSeq>`. Auth token is passed via `Sec-WebSocket-Protocol: ["krikbuzz.v1", "bearer.<jwt>"]` — never in query strings.
- **Live Sync:**
  - `MatchDetails.jsx` uses `useMatchSocket` for `ball`, `match_state`, `chat`, `leaderboard`, and `commentary` events.
  - `Home.jsx` uses `useHomeLiveSync` (up to 6 concurrent sockets for active matches + 5s background REST refresh fallback for guests).
- **Bundle Splitting:** `AppRoutes.jsx` uses `React.lazy` + `Suspense` for `MatchDetails`, `AdminDashboard`, `Profile`, `Login`, `Signup`, and `NotFound`.

---

## 3. Authentication & Authorization Flow

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Auth API
  participant M as authMiddleware / adminMiddleware
  participant DB as MongoDB User

  C->>A: POST /api/auth/signup or /login
  A->>DB: Hash (bcryptjs cost 12) or comparePassword
  A-->>C: 200/201 { token (HS256), safe user }
  C->>M: Request with Authorization: Bearer <token>
  M->>M: jwt.verify(..., { algorithms: ["HS256"] })
  M->>DB: User.findById(payload.sub) (CastError -> 401)
  M->>M: Attach req.user { id, name, email, role }
  M-->>C: Allow or 401 / 403
```

- Signup strictly rejects any client-supplied `role` field and always creates `fan`.
- Admin routes (`/api/admin/*`) require both `authMiddleware` and `adminMiddleware`.
- Fan-only mutations (predictions, chat messages) enforce `fanMiddleware` / `chatFanMiddleware`.
- `req.user.id` is always derived from MongoDB via the verified token, never from request bodies.

---

## 4. MongoDB Data Model & Key Indexes

```mermaid
erDiagram
  USER ||--o{ PREDICTION : places
  USER ||--o{ CHATMESSAGE : sends
  MATCH ||--o{ BALL : contains
  MATCH ||--o{ PREDICTION : scopes
  MATCH ||--o{ COMMENTARY : annotates
  MATCH ||--o{ CHATMESSAGE : hosts
```

- **`User`:** unique `email`, `password` (`select: false`, deleted in `toJSON`), `role` (`fan` | `admin`).
- **`Match`:** unique `matchId`, `format` (`T20` | `ODI` | `Test`), `status` (`scheduled` | `live` | `paused` | `completed` | `archived`), `toss`, `tossRequired`, `testState` (`declarations`, `followOn`, `maxDurationOvers`, `followOnThreshold`, `completionReason`), `result` (`win` | `tie` | `draw` | `no_result`), `simulationState`, `simulatorLease` (fencing token).
- **`Ball`:** unique `(matchId, seq)`, index `(matchId, innings, over)`. Separates batter `runs` from `extras` (`wide`, `no-ball`, `bye`, `leg-bye`), `totalRuns`, `isLegalDelivery`, `isWicket`, `wicketType`.
- **`Prediction`:** unique `(userId, matchId, innings, over)`, index `(matchId, status, userId)`.
- **`Commentary`:** unique `(matchId, ballSeq)`, indexes for completed history and job lease claims.
- **`ChatMessage`:** index `(matchId, moderationStatus, createdAt, _id)`.
- **`ChatRateLimit`:** atomic MongoDB sliding window per user (`5` messages / `10s`).

---

## 5. REST API Architecture

- **Health:** `GET /api/health` (`{ status: "ok" }`), `GET /api/health/ready` (`mongodb` + `redis` readiness, `200`/`503`).
- **Auth:** `POST /api/auth/signup`, `POST /api/auth/login` (rate-limited).
- **Matches (public read):** `GET /api/matches`, `GET /api/matches/:id`, `GET /api/matches/:id/balls?since=N`, `/leaderboard`, `/chat`, `/commentary`.
- **Matches (authenticated):** `GET/POST /api/matches/:id/predictions`, `POST /api/matches/:id/chat`, `POST /api/matches/:id/ask`.
- **Admin (`/api/admin/*`, JWT + admin role):** `GET/POST /matches`, `PATCH /matches/:id`, `POST /matches/:id/toss`, `/simulate/start`, `/simulate/stop`, `/archive`, `/declare`, `/follow-on`, `/complete`.

---

## 6. WebSocket, Redis Pub/Sub & Distributed Rate Limiting

- **Upgrade validation (`websocketServer.js`):** strict query allowlist (`matchId`, `since`), `HS256` JWT verification, `isObjectIdOrHexString(sub)`, DB user lookup, role check, match existence, and `since <= lastBallSeq`.
- **Replay & deduplication (`replayService.js` + `websocketService.js`):** contiguous sequence tracking; gap triggers close/reconnect + REST/WS replay.
- **Redis Pub/Sub (`redisEventTransport.js`):** channel `krikbuzz:events:v1` carries validated `ball`, `chat`, `leaderboard`, `commentary`, and `match_state` events (including `innings_declared`, `follow_on_available`, `follow_on_decided`) with bounded queues and semantic-key deduplication.
- **Distributed Rate Limiting (`distributedRateLimitService.js` + `rateLimiter.js`):** Lua atomic `INCR`/`PEXPIRE`/`PTTL` in Redis. Outside `development`/`test`, missing or unavailable Redis fails closed (`503`) rather than falling back to process-local memory.

---

## 7. Match Simulation & Cricket Result Lifecycle

- **Lease Fencing (`simulationManager.js`):** MongoDB-backed lease with owner ID, expiry, and monotonically increasing `fencingToken` prevents split-brain simulators.
- **Atomic Delivery Transaction:** allocates `lastBallSeq + 1`, persists `Ball`, settles eligible completed-over predictions (`scoreCompletedOver`), checks Test follow-on/innings victory/duration-expiry draw, computes `result`, updates `Match`, and emits `ball` + `match_state` events only after commit.
- **Innings & Result Engine (`inningsManager.js` + `matchStats.js`):**
  - Respects `toss` and `testState.followOn.enforced` in `getTeamsForInnings`.
  - Stops immediately on successful chase (2nd innings limited-overs, 4th innings Test) or declaration.
  - Reconciles batter runs + extras and bowler legal balls/runs/extras (`computeScorecardReconciliation`).
  - Distinguishes Test **draw** (duration expired with incomplete innings or level scores with wickets in hand) from **tie** (level scores after completed 4th innings), **innings victory** (`innings_and_runs`), and **no result** (`abandoned`).

---

## 8. Predictions, Chat, Commentary & Ask Match AI

- **Predictions & Leaderboard:** locked atomically against `legalBalls <= (over - 1) * 6`; settled strictly on completed overs (or final partial over when innings ends); `+10` exact / `+3` adjacent / `0` non-adjacent; MongoDB is authoritative.
- **Chat Moderation:** fail-closed AI moderation check before saving `approved` messages; blocked messages return `422` and are never broadcast; moderation outages return `503`.
- **Commentary Jobs (`commentaryService.js`):** persisted deliveries enqueue unique `(matchId, ballSeq)` jobs claimed via lease tokens, retried up to `COMMENTARY_MAX_ATTEMPTS`, with deterministic fallback commentary so simulation is never blocked by AI outages.
- **Ask Match AI (`askMatchService.js` + `questionClassifier.js` + `cricketForecast.js`):** deterministic cricket stats, innings/over-specific handlers, and heuristic forecasts with separate win % and method reliability labels; AI phrasing is optional and secret-free.

---

## 9. Implemented vs. Planned Features

- **Implemented:** Full T20/ODI/Test scoring & result engine, declarations, follow-on, toss workflow, admin soft-archive, live WebSocket replay, Redis Pub/Sub `match_state` transport, distributed rate limiting, `TRUST_PROXY`, `/api/health/ready`, route-level code splitting.
- **Planned / Not Yet Implemented:** T20 Super Over, rain-shortened DLS target adjustments, real player roster entities, cursor pagination on `GET /api/matches` and `GET /api/matches/:id/balls`, per-user prediction rate limiter, and `HttpOnly` cookie session migration.

---

## 10. Key Technical Trade-offs

- **MongoDB transactions + Redis Pub/Sub:** Strong durability for scores and predictions while keeping Pub/Sub lightweight; missed Pub/Sub events are recovered via sequence replay.
- **Fail-closed production rate limiting & moderation:** Prioritizes abuse/safety guarantees over availability when Redis or AI moderation is down.
- **Deterministic Ask Match stats layer:** Prevents LLM hallucination on match scores, wickets, and innings-specific totals.
