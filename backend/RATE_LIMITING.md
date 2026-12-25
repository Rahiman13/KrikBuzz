# Distributed rate limits

Set `REDIS_URL` on every backend instance to use Redis counters for unauthenticated auth endpoints and authenticated Ask Match requests. The rate-limit service uses the Redis publisher connection already created by the WebSocket event transport; it does not create another Redis client. Its Lua `INCR`/`PEXPIRE` operation is atomic and starts a fixed window on the first request. Scope and a SHA-256 digest of the server-derived identity form each counter key.

| Endpoint | Limit | Counter identity | Store |
|---|---:|---|---|
| `POST /api/auth/signup` | 10 per 15 minutes | `req.ip` | Redis when configured |
| `POST /api/auth/login` | 10 per 15 minutes | `req.ip` | Redis when configured |
| `POST /api/matches/:id/ask` | 10 per minute | Authenticated database user ID | Redis when configured |
| `POST /api/matches/:id/chat` | 5 per 10 seconds | Authenticated database user ID | Shared MongoDB, atomic per-user update |

Auth and Ask Match retain process-local memory limits only for non-production single-instance development/test when `REDIS_URL` is empty. In production, those routes fail closed with `503` if Redis is not configured or available; they do not silently fall back to per-process counters. With Redis configured, a runtime Redis failure also returns `503` until recovery. A `429` response includes `Retry-After`.

Chat already has a shared MongoDB rate-limit document per user, a conditional atomic update, and a sliding 10-second window, so it remains distributed across instances using the existing database rather than duplicating its counter in Redis. If that MongoDB operation fails, the chat request does not proceed.

IP identification uses Express's `req.ip` and IPv6 subnet normalization. The application does not trust `X-Forwarded-For` by default; only configure trusted proxy hops if the deployment requires them.
