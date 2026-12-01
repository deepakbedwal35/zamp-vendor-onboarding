# backend/api/src/jobs

Postgres-backed job queue helpers and background worker loop.
Key files: `queue.js` (enqueue, claim, retry backoff, stale sweep) and `worker.js` (`Worker`).
Raw SQL belongs in `repositories/jobs.js`, and pipeline stage logic belongs in `pipeline/`.
Connects `services/applications.js` and `worker.js` to `pipeline/runPipeline.js`.
