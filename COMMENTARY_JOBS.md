# Commentary jobs

Commentary jobs are stored in the `Commentary` collection and keyed uniquely by
`matchId` and `ballSeq`. The simulator enqueues a job only after its ball
transaction commits; commentary generation then reads the saved ball and
scoreboard context.

Workers claim pending jobs and expired processing jobs with one atomic
`findOneAndUpdate`. Each claim increments `attemptCount` and sets a unique lease
token and expiry. A heartbeat renews active leases. If a worker stops renewing,
another backend can claim the job after expiry. Completion or failure updates
must still match the active lease token, so a stale worker cannot overwrite or
broadcast a job reclaimed by another worker.

The service starts during backend startup and polls MongoDB for pending or
expired jobs. AI generation runs outside the simulator path. Successful
commentary is persisted before it is sent through the existing event
broadcaster. Transient errors are retried with exponential delays; after the
last attempt, deterministic fallback commentary is stored with `failed` status
and broadcast. Missing persisted match or ball context is terminal.

Configure these values in `.env`:

| Variable | Default | Purpose |
|---|---:|---|
| `AI_COMMENTARY_TIMEOUT_MS` | `10000` | Maximum provider request duration |
| `COMMENTARY_MAX_ATTEMPTS` | `3` | Maximum claims per job |
| `COMMENTARY_RETRY_DELAY_MS` | `1000` | Base delay; retries double it up to one hour |
| `COMMENTARY_LEASE_MS` | `30000` | Lease duration; must exceed the AI timeout |
| `COMMENTARY_POLL_INTERVAL_MS` | `1000` | How often idle workers look for jobs |

If MongoDB cannot persist a newly enqueued job, the simulator continues and the
error is logged; that job cannot be recovered until its record exists. Existing
pending jobs and expired processing jobs are recoverable after a restart.
