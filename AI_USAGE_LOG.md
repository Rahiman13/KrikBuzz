# KrikBuzz Live — AI Usage Log

This log documents both **runtime AI features** inside KrikBuzz Live and **AI-assisted software development** used while building and auditing the project.

---

## 1. Runtime AI Integrations (Inside the Application)

- **Configured provider (`backend/config/env.js` + `backend/services/ai/aiProvider.js`):** Supports `gemini` (Google Generative Language API) and `openai` (Chat Completions API) via server-side `AI_API_KEY` only. Default fallback model updated from deprecated `gemini-2.0-flash` to `gemini-2.5-flash`.
- **Chat Moderation (`moderationService.js`):** Fail-closed safety gate evaluated before persisting any fan chat message. If the AI provider fails or times out, chat returns `503` instead of bypassing moderation.
- **Asynchronous Ball Commentary (`commentaryService.js`):** Background worker generates concise commentary per persisted delivery with retries and lease recovery. Falls back to deterministic template commentary when AI is unavailable so live match simulation is never blocked.
- **Ask Match AI (`askMatchService.js`, `questionClassifier.js`, `cricketForecast.js`):** Deterministic cricket statistics, innings/over lookups, and heuristic win estimates come strictly from stored MongoDB match/ball records. AI phrasing is optional and secret-free.

---

## 2. AI-Assisted Development

- **Tool used:** Antigravity (Google DeepMind coding assistant) across iterative engineering, audit, refactoring, testing, and documentation tasks (Tasks 13–42).
- **What AI assisted with:**
  - Auditing existing backend APIs, models, simulation engine, security middleware, and Redis transport.
  - Implementing targeted fixes (e.g., no-ball boundaries, toss-aware result calculation, Test match rules/declarations/follow-on/draw detection, Admin Dashboard Test controls, HS256 JWT pinning, post-start edit lock, Redis `match_state` support, `TRUST_PROXY`, `/api/health/ready`, Vite route-level code splitting).
  - Writing automated Node test-runner and Vitest + React Testing Library regression tests.
  - Drafting `DEPLOYMENT_GUIDE.md`, `README.md`, `ARCHITECTURE.md`, `TEST_LOG.md`, and `AI_USAGE_LOG.md`.
- **Manual / automated verification performed:**
  - Every backend change was verified with `npm test` (`204 / 204` passing).
  - Every frontend change was verified with `npm run lint` (`0` errors), `npm run build` (`0` warnings), and `npm test` (`40 / 40` passing).
  - Security audit scanned working tree files and backend Git history for hardcoded secrets.

---

## 3. Known AI Limitations & Open Items

- **Live provider model check pending:** Local `backend/.env` sets `AI_PROVIDER=gemini` and `AI_MODEL=gemini-3.5-flash-lite`; confirm that your active API key supports the chosen model in Render staging/production (otherwise switch `AI_MODEL` to `gemini-2.5-flash` or another supported model).
- **Heuristic forecasts:** Match-winner estimates in Ask Match are explicitly labeled as heuristic estimates, not statistically calibrated ML probabilities.
- **No fabricated data:** When match or player data is unavailable in MongoDB, Ask Match reports it honestly instead of inventing statistics.
