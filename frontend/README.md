# KrikBuzz Live — Frontend

Modern real-time cricket score and match centre built with **React 19**, **Vite 8**, **Tailwind CSS v4**, **React Router 7**, **Axios**, and **Lucide React**.

## Features

- **Home Match Centre (`/`)** — Editorial hero with featured match scoreboard, format filtering (`T20`, `ODI`, `Test`), live/paused/upcoming/completed sections, manual Sync, and automatic 30-second background refresh (pauses when tab is hidden).
- **Match Details (`/match/:id`)** — Full live scoreboard header, recent-ball strip, WebSocket live updates (`Sec-WebSocket-Protocol` subprotocol auth, sequence gap replay, deduplication), and 7 tabs:
  - **Overview** — Match snapshot, AI callout, crease info, top batters/bowlers, dossier.
  - **Scorecard** — Derived batting and bowling ledgers per innings.
  - **Commentary** — Ball-by-ball timeline with event filters + paginated AI Wire.
  - **Predictions** — Next-over run buckets (`0-5`, `6-10`, `11+`), lock handling, auto-advancing open over (preserves manually picked future overs).
  - **Leaderboard** — Top 3 podium and ranked standings with live WS updates.
  - **Chat** — Moderated pavilion fan chat with cursor pagination and live updates.
  - **Ask AI** — Match-scoped Q&A console with conversation persistence across tab switches.
- **Auth & Profile (`/login`, `/signup`, `/profile`)** — JWT auth with persistent session, expiry check, `401` handling, and role-based route protection. Signup always assigns the `fan` role server-side.
- **Admin Dashboard (`/admin`)** — Admin-only fixture ledger with pagination, page-scoped Live/Paused counters, Create/Edit modals (with optional validated JSON `metadata`, Escape/backdrop close, focus trap), and Start/Stop simulation controls.

## Environment Setup

Copy `.env.example` to `.env` and adjust URLs if needed:

```bash
cp .env.example .env
```

```env
VITE_API_BASE_URL=http://localhost:5000/api
VITE_WS_URL=ws://localhost:5000/ws
```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite development server (`http://localhost:5173`) |
| `npm run build` | Build production bundle into `dist/` |
| `npm run preview` | Preview production build locally |
| `npm run lint` | Run ESLint across project files |
| `npm test` | Run Vitest + React Testing Library suite |

## Project Structure

```text
src/
├── api/          # Centralized Axios client & feature API modules
├── components/   # Layout, common, scoreboard, chat, and match tab UI
├── context/      # AuthContext (JWT persistence & expiry handling)
├── hooks/        # useMatchSocket WebSocket hook
├── layouts/      # MainLayout shell
├── pages/        # Route-level pages
├── routes/       # AppRoutes & ProtectedRoute
├── services/     # Match-scoped WebSocket client with replay & dedup
├── test/         # Vitest setup & automated test suite
└── utils/        # Formatters, scorecard derivation, storage helpers
```
