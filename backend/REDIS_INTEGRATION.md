# Redis and multi-instance integration

For an executable real-infrastructure suite and manual local setup, see
[INTEGRATION_TESTING.md](./INTEGRATION_TESTING.md).

## Configuration

For multi-instance operation, every backend process must use the same:

- `REDIS_URL` — Redis URL used by the event publisher, subscriber, and
  distributed auth/Ask Match limit counters.
- `MONGODB_URI` — shared MongoDB database for matches, balls, commentary,
  chat limits, and simulator leadership.
- `JWT_SECRET` — shared signing secret so authentication is consistent.

`PORT` must be different per process. `NODE_ENV` should be set to the
deployment environment. `JWT_EXPIRES_IN` and `CLIENT_URL` retain their existing
configuration. Keep URLs, passwords, and JWT secrets in `.env` or the
deployment secret store; do not put real credentials in this document.

Use a MongoDB replica set (including Atlas) for simulator operation because
ball persistence and score updates use transactions. A standalone local
MongoDB instance can respond to basic operations but does not support those
transactions.

## Start two local backend processes

Populate the existing `.env` with a shared MongoDB replica-set URI, a shared
Redis URL, and a valid JWT secret. Then start each process in a separate
PowerShell terminal from the backend directory:

```powershell
$env:PORT = "5000"
npm start
```

```powershell
$env:PORT = "5001"
npm start
```

Both processes load the same `.env`; the process-level `PORT` overrides the
file value. Confirm both start successfully and that their Redis URLs point to
the same Redis deployment.

## Verify cross-instance WebSocket delivery

1. Obtain a valid JWT through the existing login endpoint.
2. Connect one authenticated WebSocket client to each backend:
   `ws://localhost:5000/ws?matchId=demo&since=0` and
   `ws://localhost:5001/ws?matchId=demo&since=0`.
   Supply the token as an `Authorization: Bearer <JWT>` header (or the
   supported `bearer.<JWT>` WebSocket subprotocol).
3. Generate a persisted ball using the existing simulator/admin API, or send an
   approved chat message through its HTTP endpoint.
4. Confirm both subscribed clients receive the event once, with the same match
   and ball sequence where applicable. Repeat with a match the clients are not
   subscribed to; they should not receive its events.

The backend subscribes each process to `krikbuzz:events:v1`. The event
broadcaster publishes to Redis instead of independently sending locally;
each process's subscriber delivers the event only to its local WebSocket
connections. Redis Pub/Sub also loops publications back to their publisher, so
the transport uses bounded recent-event IDs and event-specific keys to discard
duplicates. Incoming messages are delivered locally and are not republished.

## Redis failure behavior

- With `REDIS_URL` empty, WebSocket events use the existing local broadcaster.
  This is single-process mode, not multi-instance mode. In production,
  auth/Ask Match rate-limited endpoints return `503` without Redis; development
  and test retain the process-local fallback.
- If `REDIS_URL` is configured but Redis is unavailable during startup, startup
  fails clearly rather than claiming multi-instance operation.
- On a runtime disconnect, the transport reconnects, closes local WebSocket
  clients so they can reconnect/replay, and retains outbound events in a
  bounded in-memory queue. Queue overflow and unpublished shutdown events are
  logged. This queue is not durable.
- Auth and Ask Match limits fail closed with `503` when the shared Redis
  counter is unavailable. Chat remains distributed through its atomic shared
  MongoDB limiter.

Redis Pub/Sub is at-most-once, not a durable event log. Persisted ball replay
is the recovery path for missed ball events. Chat and commentary clients must
refetch their persisted APIs after reconnect; leaderboard clients should
refetch the derived leaderboard. See [REDIS_PUBSUB.md](./REDIS_PUBSUB.md) for
event-specific delivery semantics.

## Simulator safeguards

The simulator acquires a per-match MongoDB lease with an incremented fencing
token and renews it while running. Sequence allocation is an atomic
`lastBallSeq` increment guarded by that active lease and performed in the same
MongoDB transaction as ball and score persistence. The `Ball` model also has a
unique `{ matchId, seq }` index. Ball broadcast is enqueued only after the
transaction commits. These checks reduce duplicate workers and sequence
collisions; they depend on the shared MongoDB deployment honoring the required
atomic updates and transaction semantics.

## Verification status and limitations

The automated Redis transport, reconnect, event-routing, deduplication,
rate-limit, and simulator-lease tests use mocked Redis and MongoDB models. They
verify the local integration paths but are not proof of behavior across real
backend processes.

In the current development environment, Redis at `127.0.0.1:6379` was
unavailable. MongoDB at `127.0.0.1:27017` responded and reported no replica
set. Isolated tests against that MongoDB verified one winner for concurrent
simulator lease acquisition, unique atomic sequence allocation, duplicate ball
rejection, five allowed chat slots out of twelve concurrent requests, and one
commentary generation from two service workers sharing the database (with AI
mocked). These were not two backend processes. No real Redis Pub/Sub or
cross-process test was performed, and a real simulator transaction could not
be validated here. Redis Pub/Sub's non-durable delivery and the transport's
process-local bounded queue remain limitations even when the services are
available.
