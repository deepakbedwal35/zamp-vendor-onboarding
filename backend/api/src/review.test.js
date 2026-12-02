// Integration tests for what a reviewer can do with a decision: confirm it, replace
// it, replay it, and send the vendor a message (run by Vitest).
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTemplate, login, makeTestApp, REVIEWER, runView, submit, VENDOR } from './test/harness.js';

/** @type {import('./test/harness.js').TestApp} */
let t;
/** @type {import('supertest').Agent} */
let reviewer;

beforeEach(async () => {
  t = await makeTestApp();
  reviewer = await login(t, REVIEWER);
});
afterEach(() => t.close());
afterAll(closeTemplate);

/** @param {string} poNumber */
async function po(poNumber) {
  const { purchaseOrders } = (await reviewer.get('/api/admin/purchase-orders').expect(200)).body;
  return purchaseOrders.find((/** @type {any} */ p) => p.poNumber === poNumber);
}

describe('confirming a decision', () => {
  it('draws the PO down only when a person confirms, not when the decision is computed', async () => {
    const { runId } = await submit(t, reviewer, 'name-variant');
    const before = await runView(reviewer, runId);
    expect(before.effectiveStatus).toBe('APPROVED');
    expect(before.needsConfirmation).toBe(true);
    // Budget is untouched until someone stands behind the approval.
    expect((await po('PO-2026-0417')).invoicedMinor).toBe(0);

    const after = (await reviewer.post(`/api/runs/${runId}/confirm`).expect(200)).body;
    expect(after.confirmedAt).not.toBeNull();
    expect((await po('PO-2026-0417')).invoicedMinor).toBe(23_600_000);
  });

  it('cannot be confirmed twice, so a PO cannot be drawn down twice', async () => {
    const { runId } = await submit(t, reviewer, 'name-variant');
    await reviewer.post(`/api/runs/${runId}/confirm`).expect(200);
    const second = await reviewer.post(`/api/runs/${runId}/confirm`);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('not_awaiting_confirmation');
    expect((await po('PO-2026-0417')).invoicedMinor).toBe(23_600_000);
  });

  it('refuses to confirm a decision that needed nobody', async () => {
    const { runId } = await submit(t, reviewer, 'happy');
    expect((await runView(reviewer, runId)).needsConfirmation).toBe(false);
    await reviewer.post(`/api/runs/${runId}/confirm`).expect(409);
  });
});

describe('overriding a decision', () => {
  it('keeps both the computed decision and the reviewer\'s, with the reason', async () => {
    const { runId } = await submit(t, reviewer, 'currency-mismatch');
    const res = await reviewer
      .post(`/api/runs/${runId}/override`)
      .send({ status: 'REJECTED', reason: 'Vendor confirmed the PO currency was wrong; asked for a reissue.' })
      .expect(200);
    expect(res.body.status).toBe('HOLD'); // what the rules decided
    expect(res.body.effectiveStatus).toBe('REJECTED'); // what the reviewer decided
    expect(res.body.override.reason).toContain('reissue');
  });

  it('insists on a reason', async () => {
    const { runId } = await submit(t, reviewer, 'currency-mismatch');
    const res = await reviewer.post(`/api/runs/${runId}/override`).send({ status: 'REJECTED', reason: 'no' });
    expect(res.status).toBe(400);
  });

  it('draws the PO down when a reviewer overrides a held invoice to approved', async () => {
    const { runId } = await submit(t, reviewer, 'split-po');
    expect((await po('PO-2026-0388')).invoicedMinor).toBe(12_000_000);
    await reviewer
      .post(`/api/runs/${runId}/override`)
      .send({ status: 'APPROVED', reason: 'Procurement raised the PO value to cover this instalment.' })
      .expect(200);
    expect((await po('PO-2026-0388')).invoicedMinor).toBe(19_200_000);
  });

  it('shows the override to the vendor as the outcome', async () => {
    const { runId } = await submit(t, reviewer, 'arithmetic-wrong');
    await reviewer
      .post(`/api/runs/${runId}/override`)
      .send({ status: 'REJECTED', reason: 'Asked the vendor to reissue with the total corrected.' })
      .expect(200);
    const vendorView = (await (await login(t, VENDOR)).get(`/api/runs/${runId}`).expect(200)).body;
    expect(vendorView.state).toBe('rejected');
  });
});

describe('replaying an invoice against the current rules', () => {
  it('adds a run rather than replacing one, and reaches the same answer', async () => {
    // A held invoice draws nothing from a PO, so nothing about the world has
    // changed between the two runs: the same PDF must decide the same way.
    const { invoiceId, runId } = await submit(t, reviewer, 'currency-mismatch');
    const res = await reviewer.post(`/api/invoices/${invoiceId}/replay`).expect(202);
    expect(res.body.runNumber).toBe(2);
    await t.worker.drain();

    const history = (await reviewer.get(`/api/invoices/${invoiceId}/runs`).expect(200)).body;
    expect(history.runs.map((/** @type {any} */ r) => r.runNumber)).toEqual([1, 2]);
    expect(history.runs[0].status).toBe('HOLD');
    expect(history.runs[1].status).toBe('HOLD');
    expect(runId).not.toBe(res.body.runId);
  });

  it('reaches a different decision when the reference data has moved under it', async () => {
    // The first run approves and consumes the PO. Replaying the same PDF now finds
    // the PO closed, so the honest answer has changed. This is what makes replay
    // worth having: it shows the decision following the evidence, not a cached verdict.
    const { invoiceId, runId } = await submit(t, reviewer, 'split-po-final');
    expect((await runView(reviewer, runId)).effectiveStatus).toBe('APPROVED');

    await reviewer.post(`/api/invoices/${invoiceId}/replay`).expect(202);
    await t.worker.drain();
    const history = (await reviewer.get(`/api/invoices/${invoiceId}/runs`).expect(200)).body;
    expect(history.runs[0].status).toBe('APPROVED');
    expect(history.runs[1].status).not.toBe('APPROVED');
  });

  it('will not replay an invoice that is still being processed', async () => {
    const { invoiceId } = await submit(t, reviewer, 'happy', { process: false });
    const res = await reviewer.post(`/api/invoices/${invoiceId}/replay`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('still_running');
  });
});

describe('the message to the vendor', () => {
  it('is drafted by AI, checked in code, and only sent by a person', async () => {
    const { runId } = await submit(t, reviewer, 'arithmetic-wrong');
    const view = await runView(reviewer, runId);
    expect(view.message.source).toBe('ai');
    expect(view.message.status).toBe('draft');

    const sent = (await reviewer.post(`/api/messages/${view.message.id}/send`).expect(200)).body;
    expect(sent.message.status).toBe('sent');
    // Only now does the vendor see it.
    const vendorView = (await (await login(t, VENDOR)).get(`/api/runs/${runId}`).expect(200)).body;
    expect(vendorView.message.body).toContain('corrected invoice');
  });

  it('falls back to the template when the AI draft breaks a safety rule', async () => {
    t.ai.unsafeDrafts = true;
    const { runId } = await submit(t, reviewer, 'arithmetic-wrong');
    const view = await runView(reviewer, runId);
    expect(view.message.source).toBe('template');
    expect(view.message.notes.join(' ')).toContain('promises payment');
    expect(view.message.body).not.toMatch(/payment has been released/i);
  });

  it('re-checks an edited message, so a reviewer cannot send an unsafe one', async () => {
    const { runId } = await submit(t, reviewer, 'arithmetic-wrong');
    const { message } = await runView(reviewer, runId);
    await reviewer
      .put(`/api/messages/${message.id}`)
      .send({ subject: 'Your invoice', body: 'Payment has been released, please disregard the rest.' })
      .expect(200);
    const res = await reviewer.post(`/api/messages/${message.id}/send`);
    expect(res.status).toBe(422);
    expect(res.body.error.details.join(' ')).toContain('promises payment');
  });

  it('cannot be sent twice', async () => {
    const { runId } = await submit(t, reviewer, 'arithmetic-wrong');
    const { message } = await runView(reviewer, runId);
    await reviewer.post(`/api/messages/${message.id}/send`).expect(200);
    await reviewer.post(`/api/messages/${message.id}/send`).expect(409);
  });
});

describe('the dashboard numbers', () => {
  it('counts straight-through approvals separately from ones needing a person', async () => {
    // Three invoices against three different purchase orders, so one approval
    // consuming budget cannot change the next invoice's outcome.
    await submit(t, reviewer, 'split-po-final');  // approved, nobody needed
    await submit(t, reviewer, 'name-variant');    // approved, but an AI verdict decided a check
    await submit(t, reviewer, 'currency-mismatch'); // held
    const stats = (await reviewer.get('/api/review/stats').expect(200)).body;
    expect(stats.runs).toBe(3);
    expect(stats.approved).toBe(2);
    expect(stats.held).toBe(1);
    expect(stats.straightThrough).toBe(1);
    expect(stats.awaitingConfirmation).toBe(1);
    expect(stats.straightThroughRate).toBeCloseTo(1 / 3, 5);
  });
});
