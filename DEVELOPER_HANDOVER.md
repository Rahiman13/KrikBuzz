# KrikBuzz Live — Developer Handover & Ownership Guide

A practical map of **KrikBuzz Live** (`D:\KrikBuzz\backend` + `D:\KrikBuzz\frontend`) so a developer can navigate, explain, debug, and maintain every subsystem confidently.

---

## 1. Module Ownership & Status Matrix

| # | Area | Key Files | Status |
| --- | --- | --- | --- |
| 1 | Authentication & Authorization | `backend/middleware/authMiddleware.js`, `adminMiddleware.js`, `fanMiddleware.js`, `chatFanMiddleware.js`, `routes/authRoutes.js`, `services/authService.js`, `validators/authValidator.js` | **Understood & verified** |
| 2 | JWT Generation & Validation | `backend/utils/generateToken.js`, `config/env.js`, `middleware/authMiddleware.js`, `websocket/websocketServer.js` | **Understood & verified** (HS256 pinned, `CastError -> 401`) |
| 3 | MongoDB Models & Relationships | `backend/models/{User,Match,Ball,Prediction,Commentary,ChatMessage,ChatRateLimit}.js` | **Understood & verified** |
| 4 | REST API Architecture | `backend/app.js`, `routes/*.js`, `controllers/*.js`, `middleware/errorMiddleware.js` | **Understood & verified** |
| 5 | WebSocket Auth & Lifecycle | `backend/websocket/{websocketServer,connectionManager,replayService,eventBroadcaster}.js`, `frontend/src/services/websocketService.js`, `hooks/useMatchSocket.js`, `hooks/useHomeLiveSync.js` | **Understood & verified** (local/automated; multi-instance live test pending Redis) |
| 6 | Redis Pub/Sub | `backend/websocket/redisEventTransport.js` | **Implemented, not live-verified** (mock-tested; supports `match_state`) |
| 7 | Distributed Rate Limiting | `backend/middleware/rateLimiter.js`, `services/distributedRateLimitService.js`, `middleware/chatRateLimiter.js`, `services/chatRateLimitService.js` | **Implemented, not live-verified** (Mongo chat limiter verified; Redis limiter fails closed in prod) |
| 8 | Match Simulation Engine | `backend/simulator/{simulationManager,ballSimulator,inningsManager,scoreCalculator}.js` | **Understood & verified** |
| 9 | Cricket Scoring & Scorecard | `backend/utils/matchStats.js`, `frontend/src/utils/formatters.js`, `components/match/ScorecardTab.jsx` | **Understood & verified** |
| 10 | Toss & Innings Management | `backend/services/adminMatchService.js`, `utils/matchStats.js` (`resolveBattingFirstFromToss`, `getTeamsForInnings`) | **Understood & verified** |
| 11 | T20 & ODI Match Completion | `backend/simulator/inningsManager.js`, `utils/matchStats.js` (`computeMatchResult`) | **Understood & verified** (Super Over & DLS not implemented) |
| 12 | Test Match Declarations & Follow-On | `backend/models/Match.js`, `utils/matchStats.js`, `simulator/simulationManager.js`, `services/adminMatchService.js`, `frontend/src/pages/AdminDashboard.jsx` | **Understood & verified** (live browser E2E pending) |
| 13 | Predictions & Leaderboard | `backend/services/{predictionService,leaderboardService}.js`, `frontend/src/components/match/{PredictionsTab,LeaderboardTab}.jsx` | **Understood & verified** |
| 14 | Chat Moderation & Persistence | `backend/services/{chatService,ai/moderationService}.js`, `frontend/src/components/chat/ChatTab.jsx` | **Understood & verified** (AI stubbed in tests; live key check pending) |
| 15 | Commentary Jobs & Retries | `backend/services/ai/commentaryService.js`, `models/Commentary.js`, `frontend/src/components/match/CommentaryTab.jsx` | **Understood & verified** (deterministic fallback verified) |
| 16 | Ask Match AI | `backend/services/{askMatchContextService,ai/askMatchService,ai/questionClassifier,ai/aiProvider}.js`, `utils/cricketForecast.js`, `frontend/src/components/match/AskMatchTab.jsx` | **Implemented — requires staging AI model verification** |
| 17 | Admin Match Management | `backend/controllers/adminMatchController.js`, `services/adminMatchService.js`, `validators/adminMatchValidator.js`, `frontend/src/pages/AdminDashboard.jsx` | **Understood & verified** (live browser E2E pending) |
| 18 | Frontend State & Live Updates | `frontend/src/context/AuthContext.jsx`, `routes/{AppRoutes,ProtectedRoute}.jsx`, `pages/{Home,MatchDetails}.jsx` | **Understood & verified** |

---

## 2. Application Execution Flow

1. **Backend startup (`backend/server.js`):**
   - Calls `validateEnv()` (`MONGODB_URI`, `JWT_SECRET` ≥ 32 bytes, `TRUST_PROXY` hop count, `REDIS_URL` format, AI timeouts).
   - Connects MongoDB via Mongoose (`config/db.js`).
   - Seeds the `demo` match if missing (`demoMatchInitializer.js`).
   - Connects Redis publisher + subscriber (`redisEventTransport.js`) when `REDIS_URL` is configured and registers distributed rate limiting.
   - Starts background commentary workers (`commentaryService.js`) and simulator lease manager (`simulationManager.js`).
   - Mounts WebSocket upgrade handler on `/ws` (`websocketServer.js`) and binds HTTP listener on `0.0.0.0:PORT`.
2. **Graceful shutdown (`SIGINT`/`SIGTERM`):**
   - Closes WebSockets → stops simulators & releases leases → closes HTTP server → stops commentary workers → flushes broadcaster & Redis → disconnects MongoDB.

---

## 3. Core Flows at a Glance

- **Authentication & RBAC:** `POST /api/auth/signup` forces `role: "fan"`; `POST /api/auth/login` verifies `bcryptjs` hash and signs an `HS256` JWT (`sub: userId`). `authMiddleware` verifies `HS256`, loads user from MongoDB (catching `CastError` → `401`), and attaches `req.user`. Admin endpoints add `adminMiddleware` (`403` for non-admin).
- **WebSocket Lifecycle:** Clients pass `Sec-WebSocket-Protocol: ["krikbuzz.v1", "bearer.<jwt>"]` to `/ws?matchId=<id>&since=<seq>`. Server verifies token, user role, match existence, and `since <= lastBallSeq`, replays missed balls, then streams `ball`, `match_state`, `chat`, `leaderboard`, and `commentary` events.
- **Ball Delivery Transaction (`simulationManager.js`):** Acquires fencing-token lease → allocates `lastBallSeq + 1` → persists `Ball` → settles eligible completed-over predictions (`scoreCompletedOver`) → evaluates Test follow-on / innings victory / draw cap → updates `Match` → emits `ball` + `match_state` events post-commit → enqueues async commentary job.
- **Frontend Live Sync:** `Home.jsx` maintains up to 6 concurrent WS subscriptions via `useHomeLiveSync` + 5s REST fallback; `MatchDetails.jsx` keeps 1 WS subscription via `useMatchSocket` and derives scoreboard/scorecard stats from sorted `balls` plus authoritative `match` state.

---

## 4. Key Environment Variables (Names Only)

- **Backend:** `PORT`, `NODE_ENV`, `TRUST_PROXY`, `MONGODB_URI`, `REDIS_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `CLIENT_URL`, `AI_PROVIDER`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `AI_MODERATION_TIMEOUT_MS`, `AI_ASK_MATCH_TIMEOUT_MS`, `AI_COMMENTARY_TIMEOUT_MS`, `COMMENTARY_MAX_ATTEMPTS`, `COMMENTARY_RETRY_DELAY_MS`, `COMMENTARY_LEASE_MS`, `COMMENTARY_POLL_INTERVAL_MS`.
- **Frontend (public build-time):** `VITE_API_BASE_URL`, `VITE_WS_URL`.

---

## 5. Common Debugging Procedures

- **Server fails to start with env error:** Check `validateEnv()` rules in `backend/config/env.js` (common causes: `JWT_SECRET` < 32 bytes, invalid `TRUST_PROXY` like `"true"`, malformed `REDIS_URL`, or `COMMENTARY_LEASE_MS <= AI_COMMENTARY_TIMEOUT_MS`).
- **`503` on auth / Ask Match in production:** `REDIS_URL` is unset or Redis is unreachable (`rateLimiter.js` fails closed outside `development`/`test`). Probe `GET /api/health/ready`.
- **`503` on chat messages:** AI chat moderation failed closed — check server logs for `provider=... model=... code=... status=...` (`invalid-api-key`, `model-not-found`, `rate-limited`).
- **CORS or WS upgrade blocked:** Confirm `CLIENT_URL` matches the exact deployed frontend origin (no trailing slash) and `VITE_WS_URL` uses `wss://` on HTTPS sites.
- **Stale score or duplicate balls:** Check `lastBallSeq` on `Match` vs. latest `Ball.seq`; verify only one simulator lease is active per match.
- **Simulator won't start on a new match:** Verify the toss has been recorded first (`POST /api/admin/matches/:id/toss` or Admin Dashboard **Toss** button).

---

## 6. Key Technical Decisions

1. **MongoDB replica-set transactions** guarantee atomic ball creation, sequence increment, and prediction settlement.
2. **Fencing-token simulator leases** prevent duplicate ball generation across overlapping or multi-instance workers.
3. **Deterministic cricket stats & Ask Match layer** prevents hallucinated scores, wickets, and innings-specific totals.
4. **Fail-closed production rate limiting & chat moderation** prioritizes safety/abuse resistance over degraded bypass.
5. **Route-level lazy loading** (`React.lazy` in `AppRoutes.jsx`) keeps the initial JS bundle under `400 kB`.
6. **Backward-compatible schema extensions** (`toss`, `testState`, `archivedAt`, extended `result.outcome`) allow safe rollback without destructive migrations.

---

## 7. Areas Requiring Further Developer Review Before Full Scale

- **Redis live testing:** Verify two backend instances sharing Pub/Sub (`ball` + `match_state`) and distributed rate limits against a real Redis/Valkey instance.
- **AI provider probe:** Confirm `AI_MODEL` works with your production `AI_API_KEY`.
- **Pagination:** Add pagination to `GET /api/matches` and a `limit` cap on `GET /api/matches/:id/balls` before large Test-match archives accumulate.
- **Unimplemented rules:** Decide whether T20 Super Over, DLS targets, or real player roster models are needed in a future release.
- **Cookie-based auth (optional hardening):** Consider migrating JWT storage from `localStorage` to `HttpOnly; Secure; SameSite` cookies if XSS threat surface increases.
