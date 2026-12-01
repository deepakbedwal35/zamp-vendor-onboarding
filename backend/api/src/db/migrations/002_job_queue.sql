-- Work queue in Postgres (decision D13).
-- The API adds a job in the SAME transaction that creates the run, so a run can never exist without its job.
-- Workers claim jobs with FOR UPDATE SKIP LOCKED, so any number of workers share the queue without
-- ever taking the same job twice, and without a separate queue server.

CREATE TABLE jobs (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('pipeline')),
  run_id       TEXT NOT NULL REFERENCES runs (id) ON DELETE RESTRICT,
  status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts     INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_after    TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_by    TEXT,
  locked_at    TIMESTAMPTZ,
  last_error   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ
);

-- Workers only ever look for ready or stuck jobs; partial indexes keep both lookups fast as finished jobs pile up.
CREATE INDEX jobs_ready_idx ON jobs (run_after) WHERE status = 'queued';
CREATE INDEX jobs_running_idx ON jobs (locked_at) WHERE status = 'running';
CREATE INDEX jobs_run_idx ON jobs (run_id);
