import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { runPipeline, type PipelineDeps } from './pipeline/pipeline';
import { claimJob, completeJob, failJob, requeueStale, type Job } from './queue';

export interface WorkerOptions {
  /** How many runs this worker checks at once. Also caps its parallel AI calls (Groq rate limits). */
  concurrency: number;
  /** How long an idle worker waits before looking at the queue again. */
  pollMs: number;
  /** After this long, a job still marked 'running' is assumed abandoned and is queued again. */
  staleAfterSeconds: number;
}

/**
 * Takes pipeline jobs from the Postgres queue and runs them.
 * Start as many workers as you need (`npm run worker`, or RUN_WORKER=true inside the API process):
 * they share the queue with no coordination beyond SKIP LOCKED.
 */
export class Worker {
  readonly id = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  private running = false;
  private loops: Promise<void>[] = [];
  private janitor: NodeJS.Timeout | undefined;
  private readonly waiters = new Set<() => void>();

  constructor(
    private readonly deps: PipelineDeps,
    private readonly opts: WorkerOptions,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loops = Array.from({ length: this.opts.concurrency }, () => this.loop());
    const sweep = () => requeueStale(this.deps.db, this.opts.staleAfterSeconds).catch((err) => console.error('[worker] stale-job sweep failed', err));
    void sweep();
    this.janitor = setInterval(sweep, 60_000);
  }

  /** Stop taking new jobs and wait for the ones in progress (graceful shutdown). */
  async stop(): Promise<void> {
    this.running = false;
    clearInterval(this.janitor);
    this.kick();
    await Promise.all(this.loops);
  }

  /** Wake idle loops now. The API calls this after queueing a job, when the worker runs in the same process. */
  kick(): void {
    for (const wake of [...this.waiters]) wake();
  }

  /** Run every ready job, one at a time, and return how many ran. Used by tests. */
  async drain(): Promise<number> {
    let n = 0;
    let job: Job | undefined;
    while ((job = await claimJob(this.deps.db, this.id))) {
      await this.process(job);
      n++;
    }
    return n;
  }

  private async loop(): Promise<void> {
    while (this.running) {
      let job: Job | undefined;
      try {
        job = await claimJob(this.deps.db, this.id);
      } catch (err) {
        console.error('[worker] could not read the queue', (err as Error).message);
      }
      if (job) await this.process(job);
      else await this.sleep(this.opts.pollMs);
    }
  }

  private async process(job: Job): Promise<void> {
    try {
      await runPipeline(this.deps, job.run_id);
      await completeJob(this.deps.db, job.id);
    } catch (err) {
      const message = (err as Error).message;
      const outcome = await failJob(this.deps.db, job, message).catch(() => 'unrecorded');
      console.error(`[worker] run ${job.run_id}, attempt ${job.attempts}/${job.max_attempts} failed (${outcome}): ${message}`);
    }
  }

  private sleep(ms: number): Promise<void> {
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
