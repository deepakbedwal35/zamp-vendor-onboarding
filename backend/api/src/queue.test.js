// Integration tests for the Postgres SKIP LOCKED queue, retries, and stale-job
// recovery (run by Vitest).
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claimJob, requeueStale } from './jobs/queue.js';
import { closeTemplate, login, makeTestApp, REVIEWER, submit, VENDOR } from './test/harness.js';

/** @type {import('./test/harness.js').TestApp} */
let t;
beforeEach(async () => {
  t = await makeTestApp();
});
afterEach(() => t.close());
afterAll(closeTemplate);

/** @param {string} runId */
const jobFor = (runId) => t.db.one('SELECT status, attempts, last_error, locked_by FROM jobs WHERE run_id = $1', [runId]);
/** Skip the retry backoff, so a test does not have to wait for it. */
const makeDueNow = () => t.db.query("UPDATE jobs SET run_after = now() WHERE status = 'queued'");

describe('submitting puts a job on the queue', () => {
  it('returns at once, and the invoice reads as "checking" until a worker runs it', async () => {
    const vendor = await login(t, VENDOR);
    const { runId } = await submit(t, vendor, 'happy', { process: false });
    expect(await jobFor(runId)).toMatchObject({ status: 'queued', attempts: 0 });
    expect((await vendor.get(`/api/runs/${runId}`).expect(200)).body.state).toBe('checking');

    expect(await t.worker.drain()).toBe(1);
    expect(await jobFor(runId)).toMatchObject({ status: 'done', attempts: 1 });
    expect((await vendor.get(`/api/runs/${runId}`).expect(200)).body.state).toBe('accepted');
  });

  it('lets reviewers see the queue depth, so they know when to add workers', async () => {
    const reviewer = await login(t, REVIEWER);
    await submit(t, reviewer, 'happy', { process: false });
    await submit(t, reviewer, 'split-po', { process: false });
    expect((await reviewer.get('/api/review/stats').expect(200)).body.queue)
      .toEqual({ queued: 2, running: 0, failed: 0 });
  });
});

describe('several workers share one queue', () => {
  it('gives each job to exactly one worker (FOR UPDATE SKIP LOCKED)', async () => {
    const reviewer = await login(t, REVIEWER);
    await submit(t, reviewer, 'happy', { process: false });
    await submit(t, reviewer, 'split-po', { process: false });
    const [a, b, c] = await Promise.all([
      claimJob(t.db, 'worker-a'),
      claimJob(t.db, 'worker-b'),
      claimJob(t.db, 'worker-c'),
    ]);
    const claimed = [a, b, c].filter(Boolean);
    expect(claimed).toHaveLength(2);
    expect(new Set(claimed.map((j) => /** @type {any} */ (j).id)).size).toBe(2);
  });
});

describe('failures are retried, then handed to a person', () => {
  it('retries an unexpected error with backoff, and the retry leaves a clean timeline', async () => {
    const reviewer = await login(t, REVIEWER);
    t.ai.crash = true;
    const { runId } = await submit(t, reviewer, 'happy');
    expect(await jobFor(runId)).toMatchObject({
      status: 'queued', attempts: 1, last_error: expect.stringContaining('simulated bug'),
    });
    expect(await t.worker.drain()).toBe(0); // the backoff has not elapsed

    t.ai.crash = false;
    await makeDueNow();
    expect(await t.worker.drain()).toBe(1);
    expect(await jobFor(runId)).toMatchObject({ status: 'done', attempts: 2 });

    const view = (await reviewer.get(`/api/runs/${runId}`).expect(200)).body;
    expect(view).toMatchObject({ status: 'APPROVED', risk: 'LOW' });
    // Nothing left over from the failed attempt: the retry replaced its own stages.
    expect(view.steps).toHaveLength(9);
  });

  it('marks the run "error" after the last attempt and sends it to a person', async () => {
    const reviewer = await login(t, REVIEWER);
    t.ai.crash = true;
    const { runId } = await submit(t, reviewer, 'happy');
    for (let i = 0; i < 2; i += 1) {
      await makeDueNow();
      await t.worker.drain();
    }
    expect(await jobFor(runId)).toMatchObject({ status: 'failed', attempts: 3 });
    expect((await reviewer.get(`/api/runs/${runId}`).expect(200)).body.status).toBe('error');
  });

  it('does not retry an AI outage: it becomes a warning and a decision straight away', async () => {
    const reviewer = await login(t, REVIEWER);
    t.ai.down = true;
    const { runId } = await submit(t, reviewer, 'happy');
    // An outage is expected, not a bug, so the run completes on the deterministic
    // rules alone rather than occupying the queue with retries.
    expect(await jobFor(runId)).toMatchObject({ status: 'done', attempts: 1 });
    const view = (await reviewer.get(`/api/runs/${runId}`).expect(200)).body;
    expect(view.effectiveStatus).toBe('HOLD');
    expect(view.steps[1].checks[0].id).toBe('ai.unavailable.extraction');
    expect(view.message.source).toBe('template');
  });
});

describe('a worker that dies mid-job', () => {
  it('leaves the job running; the sweep requeues it and another worker finishes it', async () => {
    const vendor = await login(t, VENDOR);
    const { runId } = await submit(t, vendor, 'happy', { process: false });
    await claimJob(t.db, 'worker-that-crashed'); // claimed, then never finished
    expect(await requeueStale(t.db, 600)).toBe(0); // not stale yet

    await t.db.query("UPDATE jobs SET locked_at = now() - interval '11 minutes' WHERE run_id = $1", [runId]);
    expect(await requeueStale(t.db, 600)).toBe(1);
    expect(await jobFor(runId)).toMatchObject({ status: 'queued', locked_by: null });

    await t.worker.drain();
    expect((await vendor.get(`/api/runs/${runId}`).expect(200)).body.state).toBe('accepted');
  });
});
