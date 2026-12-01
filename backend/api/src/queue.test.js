// Integration tests for Postgres SKIP LOCKED queue, retries, and stale-job recovery (run by Vitest).
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claimJob, requeueStale } from './jobs/queue.js';
import { closeTemplate, login, makeTestApp, newMerchant, REVIEWER, submit } from './test/harness.js';
import { FORMS } from './test/scenarios.js';

/** @type {import('./test/harness.js').TestApp} */
let t;
beforeEach(async () => {
  t = await makeTestApp();
});
afterEach(() => t.close());
afterAll(closeTemplate);

const both = (key) => ({ tax_certificate: key, bank_proof: key });
const jobFor = (runId) =>
  t.db.one('SELECT status, attempts, last_error, locked_by FROM jobs WHERE run_id = $1', [runId]);
/** Skip the retry backoff, so a test doesn't have to wait 10 seconds. */
const makeDueNow = () => t.db.query("UPDATE jobs SET run_after = now() WHERE status = 'queued'");

describe('submitting puts a job on the queue', () => {
  it('returns at once; the merchant sees "checking" until a worker runs the job', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.H, both('H'), { process: false });
    expect(await jobFor(runId)).toMatchObject({ status: 'queued', attempts: 0 });
    expect((await merchant.get(`/api/runs/${runId}`)).body.state).toBe('checking');

    expect(await t.worker.drain()).toBe(1);
    expect(await jobFor(runId)).toMatchObject({ status: 'done', attempts: 1 });
    expect((await merchant.get(`/api/runs/${runId}`)).body.state).toBe('approved');
  });

  it('a merchant cannot resubmit while the previous application is still being checked', async () => {
    const merchant = await newMerchant(t);
    await submit(t, merchant, FORMS.H, both('H'), { process: false });
    const res = await merchant.post('/api/applications').field('form', JSON.stringify(FORMS.H));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('still_checking');
  });

  it('reviewers can see the queue depth (when to add workers)', async () => {
    await submit(t, await newMerchant(t), FORMS.H, both('H'), { process: false });
    await submit(t, await newMerchant(t), FORMS.E1, both('E1'), { process: false });
    const reviewer = await login(t, REVIEWER);
    expect((await reviewer.get('/api/review/stats')).body.queue).toEqual({ queued: 2, running: 0, failed: 0 });
  });
});

describe('several workers share one queue', () => {
  it('each job is claimed by exactly one worker (FOR UPDATE SKIP LOCKED)', async () => {
    await submit(t, await newMerchant(t), FORMS.H, both('H'), { process: false });
    await submit(t, await newMerchant(t), FORMS.E1, both('E1'), { process: false });
    const [a, b, c] = await Promise.all([claimJob(t.db, 'worker-a'), claimJob(t.db, 'worker-b'), claimJob(t.db, 'worker-c')]);
    const claimed = [a, b, c].filter(Boolean);
    expect(claimed).toHaveLength(2);
    expect(new Set(claimed.map((j) => j.id)).size).toBe(2);
  });
});

describe('failures are retried, then handed to a person', () => {
  it('an unexpected error is retried with backoff, and the retry leaves a clean timeline', async () => {
    const merchant = await newMerchant(t);
    t.ai.crash = true;
    const runId = await submit(t, merchant, FORMS.H, both('H'));
    expect(await jobFor(runId)).toMatchObject({ status: 'queued', attempts: 1, last_error: expect.stringContaining('simulated bug') });
    expect(await t.worker.drain()).toBe(0); // backoff: not due yet

    t.ai.crash = false;
    await makeDueNow();
    expect(await t.worker.drain()).toBe(1);
    expect(await jobFor(runId)).toMatchObject({ status: 'done', attempts: 2 });
    const reviewer = await login(t, REVIEWER);
    const r = (await reviewer.get(`/api/runs/${runId}`)).body;
    expect(r).toMatchObject({ status: 'APPROVED', risk: 'LOW' });
    expect(r.steps).toHaveLength(8); // nothing left over from the failed attempt
  });

  it('after the last attempt the run is marked "error" and goes to manual review', async () => {
    const merchant = await newMerchant(t);
    t.ai.crash = true;
    const runId = await submit(t, merchant, FORMS.H, both('H'));
    await makeDueNow();
    await t.worker.drain();
    await makeDueNow();
    await t.worker.drain();
    expect(await jobFor(runId)).toMatchObject({ status: 'failed', attempts: 3 });
    const reviewer = await login(t, REVIEWER);
    expect((await reviewer.get(`/api/runs/${runId}`)).body.status).toBe('error');
    expect((await reviewer.get('/api/review/runs?status=error')).body.runs).toHaveLength(1);
    expect((await merchant.get(`/api/runs/${runId}`)).body.state).toBe('under_review');
  });

  it('AI outages are NOT retried: they become warnings and manual review straight away (scenario E5)', async () => {
    t.ai.down = true;
    const runId = await submit(t, await newMerchant(t), FORMS.H, both('H'));
    expect(await jobFor(runId)).toMatchObject({ status: 'done', attempts: 1 });
  });
});

describe('a worker that dies mid-job', () => {
  it('leaves the job "running"; the stale-job sweep puts it back and another worker finishes it', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.H, both('H'), { process: false });
    await claimJob(t.db, 'worker-that-crashed'); // claimed, then never finished
    expect(await requeueStale(t.db, 600)).toBe(0); // not stale yet

    await t.db.query("UPDATE jobs SET locked_at = now() - interval '11 minutes' WHERE run_id = $1", [runId]);
    expect(await requeueStale(t.db, 600)).toBe(1);
    expect(await jobFor(runId)).toMatchObject({ status: 'queued', locked_by: null });

    await t.worker.drain();
    expect((await merchant.get(`/api/runs/${runId}`)).body.state).toBe('approved');
  });
});
