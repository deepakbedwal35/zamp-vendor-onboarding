// Jobs repository: Postgres FOR UPDATE SKIP LOCKED queue SQL (used by jobs/queue.js).
import { newId } from '../db/database.js';

/**
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').Job} Job
 */

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<void>}
 */
export async function insertPipelineJob(db, runId) {
  await db.query("INSERT INTO jobs (id, kind, run_id) VALUES ($1, 'pipeline', $2)", [newId(), runId]);
}

/**
 * @param {Db} db
 * @param {string} workerId
 * @returns {Promise<Job | undefined>}
 */
export function claimNextJob(db, workerId) {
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
 * @param {Db} db
 * @param {string} jobId
 * @returns {Promise<void>}
 */
export async function markJobDone(db, jobId) {
  await db.query("UPDATE jobs SET status = 'done', finished_at = now() WHERE id = $1", [jobId]);
}

/**
 * @param {Db} db
 * @param {string} jobId
 * @param {number} delaySeconds
 * @param {string} error
 * @returns {Promise<void>}
 */
export async function requeueJobWithDelay(db, jobId, delaySeconds, error) {
  await db.query(
    "UPDATE jobs SET status = 'queued', run_after = now() + make_interval(secs => $2), last_error = $3, locked_by = NULL WHERE id = $1",
    [jobId, delaySeconds, error],
  );
}

/**
 * @param {Db} db
 * @param {string} jobId
 * @param {string} runId
 * @param {string} error
 * @returns {Promise<void>}
 */
export async function markJobAndRunFailed(db, jobId, runId, error) {
  await db.tx(async (t) => {
    await t.query("UPDATE jobs SET status = 'failed', last_error = $2, finished_at = now(), locked_by = NULL WHERE id = $1", [jobId, error]);
    await t.query("UPDATE runs SET status = 'error', finished_at = now() WHERE id = $1", [runId]);
  });
}

/**
 * @param {Db} db
 * @param {number} staleAfterSeconds
 * @returns {Promise<Job[]>}
 */
export function requeueStaleRunningJobs(db, staleAfterSeconds) {
  return /** @type {Promise<Job[]>} */ (db.query(
    `UPDATE jobs SET status = 'queued', locked_by = NULL, last_error = 'worker stopped responding'
     WHERE status = 'running' AND locked_at < now() - make_interval(secs => $1)
     RETURNING id, run_id, attempts, max_attempts`,
    [staleAfterSeconds],
  ));
}

/**
 * @param {Db} db
 * @returns {Promise<{ queued: number, running: number, failed: number } | undefined>}
 */
export function getJobQueueStats(db) {
  return db.one(
    `SELECT COUNT(*) FILTER (WHERE status = 'queued')::int  AS queued,
            COUNT(*) FILTER (WHERE status = 'running')::int AS running,
            COUNT(*) FILTER (WHERE status = 'failed')::int  AS failed
     FROM jobs`,
  );
}
