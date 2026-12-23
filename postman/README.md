# KrikBuzz Live API Postman tests

Import `KrikBuzz_Live_API.postman_collection.json` and
`KrikBuzz_Local.postman_environment.json` into Postman. The default API URL is
`http://localhost:5000/api`.

## Run with Newman

Start the backend and its local dependencies first. The backend requires
MongoDB; predictions and simulation use MongoDB transactions, so use a
transaction-capable replica set. Redis is optional in development/test mode.
Chat moderation and Ask Match depend on the configured AI provider and API
credentials. Commentary retrieval works without an AI response, but generated
commentary depends on the provider. Provider-dependent requests accept the
backend's documented `503` unavailable response.

Use an existing admin account. Never create an admin through public signup.
The Newman runner reads credentials from process variables and does not print
them:

```powershell
$env:ADMIN_EMAIL = "existing-admin@example.test"
$env:ADMIN_PASSWORD = "your-existing-admin-password"
npm run test:postman
```

In Postman, set `adminEmail` and `adminPassword` in the imported local
environment instead. The fan signup request generates a fresh
`@example.test` address and a throwaway password in the environment when run;
it stores the resulting fan token after signup or login. The login request
stores the admin token. Collection pre-request logic selects the admin or fan
token for protected requests. Credentials and tokens are not included in the
exported files or test assertion messages.

The collection inserts a clearly named match for simulation tests. There is no
match-delete API, so this test record remains in the database. Signup also
creates a persistent, clearly named test fan; there is no user-delete API.
Use a dedicated local/test database. The explicitly initialized `demo` match
is used as the initial public match fallback. The collection does not alter
admin accounts or delete data.

The valid prediction request uses the created match's current innings and
calculates an open over. Predictions are accepted only while a match is live
and before the targeted over starts; a `409` can therefore indicate an expected
state/timing conflict. Scoring and leaderboard points are not expected until an
over has completed. In an automated run, the prediction timing is best-effort
because the simulator advances asynchronously.

## Request coverage and optional rate-limit checks

Requests are grouped in execution order by API area. The simulation cleanup
folder runs after the prediction tests so the generated match remains live
while a prediction is attempted. Negative validation, authentication, and
authorization checks are separate requests. Provider and match-state-dependent
statuses are explicitly noted by their assertions.

Rate-limit exhaustion is opt-in and should be checked in Postman after the
main run, using the same saved fan token and test match. With a dedicated local
test database, send 10 Ask Match requests within 60 seconds, then set
`runRateLimitProbes` to `true` and send the Ask Match probe once; it asserts
`429`. Similarly, send 5 approved safe chat messages within 10 seconds and
then send the chat probe once; chat writes persist. The environment flag is
false by default, so standard Newman runs skip these probes. Newman does not
persist its generated fan token back to the environment file, so these manual
probes are not included in the normal Newman run. Do not run probes against
production or a shared environment. Auth endpoints also have per-IP limits;
the collection tests validation/auth failures but does not intentionally
exhaust those limits.

## WebSocket testing (separate from Newman)

Newman does not execute the WebSocket protocol. Connect a WebSocket client to:

```text
ws://localhost:5000/ws?matchId={{matchId}}&since={{lastBallSeq}}
```

The server requires a JWT for a registered `fan` or `admin`, and negotiates
the `krikbuzz.v1` WebSocket subprotocol. Authenticate with either an
`Authorization: Bearer <JWT>` header or the `bearer.<JWT>` WebSocket
subprotocol; if both are supplied they must match. Subscribe by providing one
`matchId` and an optional non-negative `since` sequence in the URL. The
server first replays persisted balls with a greater sequence, then sends live
events. A ball event has this form:

```json
{
  "type": "ball",
  "seq": 12,
  "matchId": "demo",
  "data": {
    "innings": 1,
    "over": 1,
    "ball": 1,
    "batsman": "Batter",
    "bowler": "Bowler",
    "runs": 4,
    "extras": 0,
    "extrasType": null,
    "totalRuns": 4,
    "isWicket": false,
    "wicketType": null,
    "isLegalDelivery": true,
    "createdAt": "2026-12-23T00:00:00.000Z"
  }
}
```

`createdAt` is included when available.

To check reconnect/replay, note the last received `seq`, disconnect, then
reconnect with the same match ID and that `since` value; confirm only higher
sequence numbers replay, in ascending order, before new live events. Client
messages are not accepted over this socket; use the authenticated HTTP API to
send data. Connections require MongoDB and an available Redis event transport
when Redis is configured.
