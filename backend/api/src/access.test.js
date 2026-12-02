// Integration tests for who can see what, and for upload validation (run by Vitest).
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTemplate, login, makeTestApp, newVendorUser, REVIEWER, submit, VENDOR } from './test/harness.js';
import { pdf } from './test/scenarios.js';

/** @type {import('./test/harness.js').TestApp} */
let t;
beforeEach(async () => {
  t = await makeTestApp();
});
afterEach(() => t.close());
afterAll(closeTemplate);

describe('a vendor can only see their own invoices', () => {
  it("someone else's run and PDF return 404, so their existence is not revealed", async () => {
    const reviewer = await login(t, REVIEWER);
    const { runId, invoiceId } = await submit(t, reviewer, 'happy');

    const stranger = await newVendorUser(t);
    await stranger.get(`/api/runs/${runId}`).expect(404);
    await stranger.get(`/api/invoices/${invoiceId}/file`).expect(404);

    // The vendor the invoice actually belongs to can read both.
    const owner = await login(t, VENDOR);
    await owner.get(`/api/runs/${runId}`).expect(200);
    await owner.get(`/api/invoices/${invoiceId}/file`).expect(200).expect('Content-Type', /pdf/);
  });

  it('a vendor cannot confirm, override or replay', async () => {
    const reviewer = await login(t, REVIEWER);
    const { runId, invoiceId } = await submit(t, reviewer, 'split-po');
    const vendor = await login(t, VENDOR);
    await vendor.post(`/api/runs/${runId}/confirm`).expect(403);
    await vendor.post(`/api/runs/${runId}/override`).send({ status: 'APPROVED', reason: 'please approve this now' }).expect(403);
    await vendor.post(`/api/invoices/${invoiceId}/replay`).expect(403);
  });
});

describe('a vendor is never shown what caught them', () => {
  it('fraud signals, risk, candidate PO scores and check ids stay out of the vendor view', async () => {
    const reviewer = await login(t, REVIEWER);
    const { runId } = await submit(t, reviewer, 'changed-bank');

    // The reviewer sees the whole thing, including the account comparison.
    const full = (await reviewer.get(`/api/runs/${runId}`).expect(200)).body;
    expect(JSON.stringify(full)).toContain('4444');
    expect(full.hasFraudSignal).toBe(true);

    const vendorView = (await (await login(t, VENDOR)).get(`/api/runs/${runId}`).expect(200)).body;
    const text = JSON.stringify(vendorView);
    expect(text).not.toContain('fraudSignal');
    expect(text).not.toContain('4444');
    expect(text).not.toContain('vendor.bank');
    expect(vendorView.risk).toBeUndefined();
    expect(vendorView.hasFraudSignal).toBeUndefined();
    // With a fraud signal present the vendor is told to wait, not given a checklist.
    expect(vendorView.state).toBe('under_review');
    expect(vendorView.actionItems).toEqual([]);
  });

  it('gives a plain checklist when nothing suspicious was found', async () => {
    const reviewer = await login(t, REVIEWER);
    const { runId } = await submit(t, reviewer, 'arithmetic-wrong');
    const vendorView = (await (await login(t, VENDOR)).get(`/api/runs/${runId}`).expect(200)).body;
    expect(vendorView.state).toBe('action_needed');
    expect(vendorView.actionItems.length).toBeGreaterThan(0);
    expect(vendorView.actionItems[0].text).toMatch(/corrected invoice/i);
  });
});

describe('upload validation', () => {
  it('needs at least one file', async () => {
    const reviewer = await login(t, REVIEWER);
    const res = await reviewer.post('/api/invoices');
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('no_file');
  });

  it('rejects a file that is not a PDF, whatever it is named', async () => {
    const reviewer = await login(t, REVIEWER);
    // The upload filter accepts it on the .pdf name, then stage 1 reads the bytes
    // and stops it, which is the check that actually matters.
    const res = await reviewer
      .post('/api/invoices')
      .attach('files', Buffer.from('<html>not a pdf</html>'), 'invoice.pdf')
      .expect(202);
    await t.worker.drain();
    const view = (await reviewer.get(`/api/runs/${res.body.invoices[0].runId}`).expect(200)).body;
    expect(view.effectiveStatus).toBe('REJECTED');
    const intake = view.steps[0].checks[0];
    expect(intake.id).toBe('intake.received');
    expect(intake.reason).toContain('not a PDF');
  });

  it('does not run the later stages on a file it cannot read', async () => {
    const reviewer = await login(t, REVIEWER);
    const res = await reviewer.post('/api/invoices').attach('files', Buffer.from('nope'), 'x.pdf').expect(202);
    await t.worker.drain();
    const view = (await reviewer.get(`/api/runs/${res.body.invoices[0].runId}`).expect(200)).body;
    // Every stage is still recorded, so the timeline has no gap, but the ones that
    // depend on a readable document have nothing to report.
    expect(view.steps).toHaveLength(9);
    expect(view.steps[1].checks[0].reason).toContain('not a readable PDF');
    // The document was never sent to the AI service: there was nothing to read.
    expect(t.ai.calls.filter((c) => c.startsWith('extract:'))).toEqual([]);
  });

  it('rejects a file over the size limit', async () => {
    const reviewer = await login(t, REVIEWER);
    const big = Buffer.concat([pdf('happy'), Buffer.alloc(t.config.maxUploadBytes + 1)]);
    const res = await reviewer.post('/api/invoices').attach('files', big, 'big.pdf');
    expect(res.status).toBe(413);
  });

  it('accepts a batch and gives each invoice its own run', async () => {
    const reviewer = await login(t, REVIEWER);
    const res = await reviewer
      .post('/api/invoices')
      .attach('files', pdf('happy'), 'a.pdf')
      .attach('files', pdf('split-po'), 'b.pdf')
      .attach('files', pdf('injection'), 'c.pdf')
      .expect(202);
    expect(res.body.invoices).toHaveLength(3);
    expect(new Set(res.body.invoices.map((/** @type {any} */ i) => i.runId)).size).toBe(3);
    await t.worker.drain();
    const { invoices } = (await reviewer.get('/api/review/queue').expect(200)).body;
    expect(invoices.map((/** @type {any} */ i) => i.status).sort()).toEqual(['APPROVED', 'HOLD', 'REJECTED']);
  });
});
