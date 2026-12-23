# Redis Pub/Sub event transport

Set `REDIS_URL` to the same Redis connection URL on every backend instance to enable cross-instance WebSocket broadcasts. The server opens separate publisher and subscriber connections and subscribes to the versioned `krikbuzz:events:v1` channel. Leave `REDIS_URL` empty for the existing single-process broadcaster. When a URL is configured, startup fails if both connections cannot be established.

Redis Pub/Sub is at-most-once and is not a durable event log. The backend retries a bounded in-memory publish queue after connection recovery, but that queue is lost if the process exits, and subscribers can miss events while disconnected. A full queue is reported rather than silently treated as delivered. WebSocket connections on an instance are closed when its Redis transport loses readiness; clients should reconnect and reload state.

| Event | Is Pub/Sub sufficient? | Recovery source |
|---|---|---|
| Ball | Sufficient for live notification, not durable delivery. Ball sequence numbers are preserved, and reconnect replay remains authoritative. | Persisted ball history via WebSocket `since` replay |
| Chat | Sufficient only as a notification; a missed message is not replayed through Redis. | Persisted approved chat history API |
| Commentary | Sufficient only as a notification; a missed item is not replayed through Redis. | Persisted commentary API |
| Leaderboard | Sufficient only as an update signal; clients can miss intermediate snapshots. | Re-fetch the derived leaderboard |

If every chat or commentary notification must be durably delivered without client refetching, use a durable stream/outbox design instead of Pub/Sub alone.
