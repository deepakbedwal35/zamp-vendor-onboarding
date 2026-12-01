import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { runPipeline } from './pipeline/pipeline.js';
import { claimJob, completeJob, failJob, requeueStale } from './queue.js';

/**
 * @typedef {import('./types.js').AppDeps} PipelineDeps
 * @typedef {import('./types.js').Job} Job
 * @typedef {import('./types.js').WorkerOptions} WorkerOptions
 */

/**
 * Takes pipeline jobs from the Postgres queue and runs them.
 * Start as many workers as you need (`npm run worker`, or RUN_WORKER=true inside the API process):
 * they share the queue with no coordination beyond SKIP LOCKED.
 */
export class Worker {
  id = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  /** @private */
  running = false;
  /** @private @type {Promise<void>[]} */
  loops = [];
  /** @private @type {NodeJS.Timeout | undefined} */
  janitor;
  /** @private @type {Set<() => void>} */
  waiters = new Set();

  /**
   * @param {Omit<PipelineDeps, 'onQueued'>} deps
   * @param {WorkerOptions} opts
   */
  constructor(deps, opts) {
    this.deps = deps;
    this.opts = opts;
  }

  /** @returns {void} */
  start() {
    if (this.running) return;
    this.running = true;
    this.loops = Array.from({ length: this.opts.concurrency }, () => this.loop());
    const sweep = () => requeueStale(this.deps.db, this.opts.staleAfterSeconds).catch((err) => console.error('[worker] stale-job sweep failed', err));
    void sweep();
    this.janitor = setInterval(sweep, 60_000);
  }

  /**
   * Stop taking new jobs and wait for the ones in progress (graceful shutdown).
   * @returns {Promise<void>}
   */
  async stop() {
    this.running = false;
    clearInterval(this.janitor);
    this.kick();
    await Promise.all(this.loops);
  }

  /**
   * Wake idle loops now. The API calls this after queueing a job, when the worker runs in the same process.
   * @returns {void}
   */
  kick() {
    for (const wake of [...this.waiters]) wake();
  }

  /**
   * Run every ready job, one at a time, and return how many ran. Used by tests.
   * @returns {Promise<number>}
   */
  async drain() {
    let n = 0;
    /** @type {Job | undefined} */
    let job;
    while ((job = await claimJob(this.deps.db, this.id))) {
      await this.process(job);
      n++;
    }
    return n;
  }

  /** @private @returns {Promise<void>} */
  async loop() {
    while (this.running) {
      /** @type {Job | undefined} */
      let job;
      try {
        job = await claimJob(this.deps.db, this.id);
      } catch (err) {
        console.error('[worker] could not read the queue', /** @type {Error} */ (err).message);
      }
      if (job) await this.process(job);
      else await this.sleep(this.opts.pollMs);
    }
  }

  /**
   * @private
   * @param {Job} job
   * @returns {Promise<void>}
   */
  async process(job) {
    try {
      await runPipeline(this.deps, job.run_id);
      await completeJob(this.deps.db, job.id);
    } catch (err) {
      const message = /** @type {Error} */ (err).message;
      const outcome = await failJob(this.deps.db, job, message).catch(() => 'unrecorded');
      console.error(`[worker] run ${job.run_id}, attempt ${job.attempts}/${job.max_attempts} failed (${outcome}): ${message}`);
    }
  }

  /**
   * @private
   * @param {number} ms
   * @returns {Promise<void>}
   */
  sleep(ms) {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.waiters.add(done);
    });
  }
}
