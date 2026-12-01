// Postgres-backed work queue operations: enqueue, claim, backoff retry, and stale-job recovery (used by services, worker, and tests).
import {
  claimNextJob,
  getJobQueueStats,
  insertPipelineJob,
  markJobAndRunFailed,
  markJobDone,
  requeueJobWithDelay,
  requeueStaleRunningJobs,
} from '../repositories/jobs.js';

/**
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').Job} Job
 */

/**
 * Call inside the transaction that creates the run.
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<void>}
 */
export function enqueuePipeline(db, runId) {
  return insertPipelineJob(db, runId);
}

/**
 * Claim the oldest ready job. FOR UPDATE SKIP LOCKED means workers never wait on each other
 * and never take the same job twice, however many are running.
 * @param {Db} db
 * @param {string} workerId
 * @returns {Promise<Job | undefined>}
 */
export function claimJob(db, workerId) {
  return claimNextJob(db, workerId);
}

/**
 * locked_by is kept on finished jobs: it records which worker ran the job (audit, and the scaling demo).
 * @param {Db} db
 * @param {string} jobId
 * @returns {Promise<void>}
 */
export function completeJob(db, jobId) {
  return markJobDone(db, jobId);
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
    await requeueJobWithDelay(db, job.id, retryDelaySeconds(job.attempts), error.slice(0, 500));
    return 'retry';
  }
  await markJobAndRunFailed(db, job.id, job.run_id, error.slice(0, 500));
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
  const stale = await requeueStaleRunningJobs(db, staleAfterSeconds);
  for (const job of stale.filter((j) => j.attempts >= j.max_attempts)) await failJob(db, job, 'worker stopped responding');
  return stale.length;
}

/**
 * Queue depth, for the health endpoint and for scaling decisions (add workers when it grows).
 * @param {Db} db
 * @returns {Promise<{ queued: number, running: number, failed: number }>}
 */
export async function queueStats(db) {
  return (await getJobQueueStats(db)) ?? { queued: 0, running: 0, failed: 0 };
}
