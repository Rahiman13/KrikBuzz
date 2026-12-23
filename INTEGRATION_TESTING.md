# Local real-infrastructure integration tests

The integration command starts two independent `server.js` processes. It
requires a local Redis server and a local MongoDB replica set; it does not use
mocks for Redis or MongoDB. AI calls are directed to a temporary local
deterministic provider stub, so no external AI credentials or live provider
requests are needed.

## Infrastructure setup

Docker was unavailable in the environment where this guide was prepared, so
there is no Docker Compose file. Start dedicated local services manually. The
examples use ports `27018` and `6380` to avoid the MongoDB service already
using `27017`; choose other free ports if necessary.

### MongoDB single-node replica set

Create a development data directory and run MongoDB in a dedicated terminal:

```powershell
New-Item -ItemType Directory -Force C:\KrikBuzz\integration-data\mongo
mongod --dbpath C:\KrikBuzz\integration-data\mongo --port 27018 --replSet krikbuzz-it --bind_ip 127.0.0.1
```

In another terminal, initialize the replica set once:

```powershell
mongosh "mongodb://127.0.0.1:27018/admin" --eval "rs.initiate({_id:'krikbuzz-it',members:[{_id:0,host:'127.0.0.1:27018'}]})"
```

Wait for the member to become primary:

```powershell
mongosh "mongodb://127.0.0.1:27018/admin" --eval "rs.status().myState"
```

The expected primary state is `1`. Keep the data directory between runs to
retain this development replica-set configuration.

### Redis

Start a dedicated local Redis-compatible server on port `6380`. For example,
with Redis available in WSL:

```bash
redis-server --port 6380 --bind 127.0.0.1 --protected-mode yes
```

Confirm it responds with `PONG`:

```bash
redis-cli -p 6380 ping
```

Do not point the suite at a shared or production Redis instance. Pub/Sub uses a
fixed channel, and the test creates rate-limit keys that expire naturally.

## Configure and run

The suite reads `INTEGRATION_MONGODB_URI` and `INTEGRATION_REDIS_URL` only. It
does not fall back to `MONGODB_URI` or `REDIS_URL`, and it rejects non-local
hosts. Set them in the current PowerShell session; this does not modify or
replace `.env`:

```powershell
$env:INTEGRATION_MONGODB_URI = "mongodb://127.0.0.1:27018/?replicaSet=krikbuzz-it"
$env:INTEGRATION_REDIS_URL = "redis://127.0.0.1:6380"
npm run test:integration
```

The runner allocates available HTTP ports dynamically. It creates a database
with a random `krikbuzz_it_` name and drops only that database in cleanup. It
also starts and stops only the two backend child processes and local AI stub it
created. Do not interrupt the runner during cleanup if possible.

If either integration URL is missing, the command exits non-zero with an
explicit preflight error. Ordinary `npm test` remains independent of Redis,
MongoDB, and Docker.

## Scenarios covered by the real integration runner

When infrastructure preflight succeeds, the runner checks:

- A replica-set primary and Redis `PING`.
- Two separately spawned backend processes using the same test database and
  Redis instance.
- Atomic MongoDB transaction behavior through prediction creation and
  simulator ball persistence.
- Shared signup, login, and authenticated Ask Match counters across both HTTP
  ports, including simultaneous requests and `Retry-After`.
- MongoDB-backed chat limits with concurrent requests split across both ports.
- Cross-instance WebSocket delivery of persisted ball, chat, leaderboard, and
  generated commentary events, including duplicate checks.
- Single-winner simulator lease acquisition, lease expiry, fencing, and unique
  ball sequences.
- Ball persistence and match sequence state being visible when the WebSocket
  ball event is received.
- Commentary completion and one event broadcast after persistence.
- Commentary lease takeover while a prior worker is held on a delayed local AI
  response, and recovery after a backend process is killed while holding a
  commentary job.
- Simulator leader process termination, lease-expiry takeover by the other
  process, and WebSocket ball replay after reconnecting with the last observed
  sequence.

The test AI stub records which backend made each request. It returns fixed
responses only for the test prompts and is not evidence of live Gemini/OpenAI
behavior.

## Failure scenarios and limits

The runner kills backend child processes that it started, but does not stop or
restart Redis or MongoDB. Redis outage/reconnect and MongoDB server failure
must be tested manually against the dedicated services:

1. With both instances running, stop the dedicated Redis process. Confirm
   WebSocket clients are closed and reconnect after Redis returns. In
   production mode, Redis-backed auth and Ask Match requests should fail closed
   with `503`; no cross-instance Pub/Sub delivery is possible while Redis is
   down.
2. Restart Redis and verify the backend clients reconnect. Redis Pub/Sub is
   at-most-once: missed chat, commentary, and leaderboard events require an API
   refetch; persisted ball replay is the recovery path for ball events.
3. Do not simulate MongoDB failure by stopping a shared database. A transaction
   failure-injection test against the simulator is not currently automated.
   The integration runner verifies successful replica-set transactions, not
   rollback behavior after an induced MongoDB failure.

The manual outage procedures are not counted as passed tests unless performed
and recorded. A successful local integration run is evidence for that tested
configuration only; it is not a production-readiness claim.

## Results observed while preparing this task

- Docker CLI was unavailable, so local containers were not started.
- MongoDB at `127.0.0.1:27017` responded as a standalone server (`setName` was
  absent); it cannot validate simulator transactions.
- Redis at `127.0.0.1:6379` was unavailable.
- Port `5000` was already occupied. The integration runner therefore chooses
  free HTTP ports rather than assuming `5000` and `5001`.
- `npm test` passed all 140 tests.
- `npm run test:integration` exited before connecting to infrastructure because
  the dedicated `INTEGRATION_MONGODB_URI` and `INTEGRATION_REDIS_URL` were not
  configured. The command intentionally does not reuse the app's normal
  database or Redis variables.
- `npm ls` completed successfully.
- No two backend processes or real Redis/MongoDB replica-set integration tests
  were run in this environment. The integration scenarios above are prepared,
  not verified here.
