import { newId } from './db/database.js';

/**
 * The work queue lives in Postgres (decision D13): one less service to run than Redis, and a job is
 * added in the same transaction as its run, so a crash can never leave a run without a job.
 * @typedef {import('./types.js').Db} Db
 * @typedef {import('./types.js').Job} Job
 */

/**
 * Call inside the transaction that creates the run.
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<void>}
 */
export async function enqueuePipeline(db, runId) {
  await db.query("INSERT INTO jobs (id, kind, run_id) VALUES ($1, 'pipeline', $2)", [newId(), runId]);
}

/**
 * Claim the oldest ready job. FOR UPDATE SKIP LOCKED means workers never wait on each other
 * and never take the same job twice, however many are running.
 * @param {Db} db
 * @param {string} workerId
 * @returns {Promise<Job | undefined>}
 */
export function claimJob(db, workerId) {
  return db.one(
    `UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_by = $1, locked_at = now()
     WHERE id = (
       SELECT id FROM jobs WHERE status = 'queued' AND run_after <= now()
       ORDER BY run_after FOR UPDATE SKIP LOCKED LIMIT 1
     )
     RETURNING id, run_id, attempts, max_attempts`,
    [workerId],
  );
}

/**
 * locked_by is kept on finished jobs: it records which worker ran the job (audit, and the scaling demo).
 * @param {Db} db
 * @param {string} jobId
 * @returns {Promise<void>}
 */
export async function completeJob(db, jobId) {
  await db.query("UPDATE jobs SET status = 'done', finished_at = now() WHERE id = $1", [jobId]);
}

/**
 * Backoff before retry n: 10 s, 40 s, 90 s, …
 * @param {number} attempts
 * @returns {number}
 */
export const retryDelaySeconds = (attempts) => 10 * attempts ** 2;

/**
 * An unexpected error (a bug, or the database briefly unavailable). Retry with backoff; after the last
 * attempt, mark the run 'error' so it goes to a reviewer. AI outages never get here: the pipeline turns
 * them into warnings and manual review (scenario E5).
 * @param {Db} db
 * @param {Job} job
 * @param {string} error
 * @returns {Promise<'retry' | 'failed'>}
 */
export async function failJob(db, job, error) {
  if (job.attempts < job.max_attempts) {
    await db.query(
      "UPDATE jobs SET status = 'queued', run_after = now() + make_interval(secs => $2), last_error = $3, locked_by = NULL WHERE id = $1",
      [job.id, retryDelaySeconds(job.attempts), error.slice(0, 500)],
    );
    return 'retry';
  }
  await db.tx(async (t) => {
    await t.query("UPDATE jobs SET status = 'failed', last_error = $2, finished_at = now(), locked_by = NULL WHERE id = $1", [job.id, error.slice(0, 500)]);
    await t.query("UPDATE runs SET status = 'error', finished_at = now() WHERE id = $1", [job.run_id]);
  });
  return 'failed';
}

/**
 * A worker that died mid-job leaves it 'running' forever. Put such jobs back in the queue
 * (or fail them if they are out of attempts). Every worker runs this now and then.
 * @param {Db} db
 * @param {number} staleAfterSeconds
 * @returns {Promise<number>}
 */
export async function requeueStale(db, staleAfterSeconds) {
  const stale = /** @type {Job[]} */ (await db.query(
    `UPDATE jobs SET status = 'queued', locked_by = NULL, last_error = 'worker stopped responding'
     WHERE status = 'running' AND locked_at < now() - make_interval(secs => $1)
     RETURNING id, run_id, attempts, max_attempts`,
    [staleAfterSeconds],
  ));
  for (const job of stale.filter((j) => j.attempts >= j.max_attempts)) await failJob(db, job, 'worker stopped responding');
  return stale.length;
}

/**
 * Queue depth, for the health endpoint and for scaling decisions (add workers when it grows).
 * @param {Db} db
 * @returns {Promise<{ queued: number, running: number, failed: number }>}
 */
export async function queueStats(db) {
  const row = /** @type {{ queued: number, running: number, failed: number } | undefined} */ (await db.one(
    `SELECT COUNT(*) FILTER (WHERE status = 'queued')::int  AS queued,
            COUNT(*) FILTER (WHERE status = 'running')::int AS running,
            COUNT(*) FILTER (WHERE status = 'failed')::int  AS failed
     FROM jobs`,
  ));
  return row ?? { queued: 0, running: 0, failed: 0 };
}
