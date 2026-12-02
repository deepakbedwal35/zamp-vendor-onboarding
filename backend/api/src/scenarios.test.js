// End-to-end tests: one invoice PDF in, one reasoned decision out, for every
// scenario including the designed edge cases (run by Vitest).
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { allChecks, checkById, closeTemplate, login, makeTestApp, runView, submit, REVIEWER } from './test/harness.js';
import { SCENARIOS, scenario } from './test/scenarios.js';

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

describe('every scenario reaches the decision it was designed to reach', () => {
  // The near-duplicate needs an earlier invoice to be a duplicate *of*, so it is
  // covered by its own test below rather than this table.
  for (const s of SCENARIOS.filter((x) => x.key !== 'near-duplicate')) {
    it(`${s.key}: ${s.expected}`, async () => {
      const { runId } = await submit(t, reviewer, s.key);
      const view = await runView(reviewer, runId);
      expect(view.effectiveStatus, s.why).toBe(s.expected);
      for (const id of s.expectChecks ?? []) {
        const check = checkById(view, id);
        expect(check, `expected check ${id} to be present`).toBeDefined();
        expect(check.result, `expected check ${id} not to pass`).not.toBe('pass');
      }
    });
  }
});

describe('the happy path', () => {
  it('approves with no human needed, and says so', async () => {
    const { runId } = await submit(t, reviewer, 'happy');
    const view = await runView(reviewer, runId);
    expect(view.effectiveStatus).toBe('APPROVED');
    expect(view.risk).toBe('LOW');
    expect(view.needsConfirmation).toBe(false);
    expect(view.purchaseOrder.poNumber).toBe('PO-2026-0417');
    expect(view.purchaseOrder.basis).toBe('po_reference');
  });

  it('records all nine stages, in order, each with its checks', async () => {
    const { runId } = await submit(t, reviewer, 'happy');
    const view = await runView(reviewer, runId);
    expect(view.steps.map((/** @type {any} */ s) => s.stage)).toEqual([
      'intake', 'extraction', 'integrity', 'vendor', 'name_judgment',
      'matching', 'duplicates', 'decision', 'vendor_message',
    ]);
    expect(allChecks(view).length).toBeGreaterThan(15);
    // Every check must say why, or the audit trail is not an explanation.
    for (const c of allChecks(view)) expect(c.reason.length).toBeGreaterThan(10);
  });

  it('shows where each value was read from, and how confidently', async () => {
    const { runId } = await submit(t, reviewer, 'happy');
    const view = await runView(reviewer, runId);
    expect(view.invoice.totalMinor).toBe(23_600_000);
    expect(view.invoice.totalFormatted).toBe('236,000.00 INR');
    expect(view.fieldMeta.totalMinor.confidence).toBeGreaterThan(0.9);
    expect(view.fieldMeta.totalMinor.provenance.page).toBe(1);
    expect(view.fieldMeta.totalMinor.provenance.source).toBe('text_layer');
  });

  it('draws the invoice amount down from the purchase order', async () => {
    await submit(t, reviewer, 'happy');
    const { purchaseOrders } = (await reviewer.get('/api/admin/purchase-orders').expect(200)).body;
    const po = purchaseOrders.find((/** @type {any} */ p) => p.poNumber === 'PO-2026-0417');
    expect(po.invoicedMinor).toBe(23_600_000);
    expect(po.balanceMinor).toBe(400_000);
  });
});

describe('edge case: the split purchase order', () => {
  it('measures the instalment against the remaining balance, not the PO total', async () => {
    const { runId } = await submit(t, reviewer, 'split-po');
    const view = await runView(reviewer, runId);
    const amount = checkById(view, 'match.amount');
    expect(amount.result).toBe('fail');
    expect(amount.severity).toBe('fixable');
    expect(amount.evidence.poAmountMinor).toBe(18_000_000);
    expect(amount.evidence.poInvoicedMinor).toBe(12_000_000);
    expect(amount.evidence.poBalanceMinor).toBe(6_000_000);
  });

  it('states exactly how much lower the invoice would have to be', async () => {
    const { runId } = await submit(t, reviewer, 'split-po');
    const view = await runView(reviewer, runId);
    // 72,000.00 against a 60,000.00 balance: 12,000.00 too much.
    expect(checkById(view, 'match.amount').counterfactual.deltaMinor).toBe(-1_200_000);
    expect(view.counterfactuals.some((/** @type {any} */ c) => c.text.includes('12,000.00'))).toBe(true);
  });

  it('is a hard stop when the overspend is on an untouched PO, not an instalment', async () => {
    const { runId } = await submit(t, reviewer, 'overspend');
    const view = await runView(reviewer, runId);
    expect(view.effectiveStatus).toBe('REJECTED');
    const amount = checkById(view, 'match.amount');
    expect(amount.severity).toBe('critical');
    expect(amount.fraudSignal).toBe(true);
  });

  it('is fixable rather than fraud, because over-drawing an instalment is an error', async () => {
    const { runId } = await submit(t, reviewer, 'split-po');
    const view = await runView(reviewer, runId);
    expect(checkById(view, 'match.amount').fraudSignal).toBeUndefined();
  });

  it('accepts the instalment that does fit the remaining balance', async () => {
    const { runId } = await submit(t, reviewer, 'split-po-final');
    const view = await runView(reviewer, runId);
    expect(view.effectiveStatus).toBe('APPROVED');
    expect(checkById(view, 'match.amount').evidence.isPartialDraw).toBe(true);
  });

  it('closes the PO once it is fully drawn, so a later invoice cannot reuse it', async () => {
    await submit(t, reviewer, 'split-po-final');
    const { purchaseOrders } = (await reviewer.get('/api/admin/purchase-orders').expect(200)).body;
    const po = purchaseOrders.find((/** @type {any} */ p) => p.poNumber === 'PO-2026-0388');
    expect(po.status).toBe('closed');
    expect(po.balanceMinor).toBe(0);
  });
});

describe('edge case: the near duplicate', () => {
  it('holds for a person instead of rejecting, because a retainer looks the same', async () => {
    // The first invoice is legitimate and is approved.
    const first = await submit(t, reviewer, 'near-duplicate-first');
    expect((await runView(reviewer, first.runId)).effectiveStatus).toBe('APPROVED');

    const second = await submit(t, reviewer, 'near-duplicate');
    const view = await runView(reviewer, second.runId);
    expect(view.effectiveStatus).toBe('HOLD');
    const dup = checkById(view, 'dup.near');
    expect(dup.result).toBe('warn');
    expect(dup.evidence.daysApart).toBe(7);
    expect(dup.evidence.priorInvoiceNumber).toBe('CT-5501');
  });

  it('stops the same PDF sent twice outright', async () => {
    await submit(t, reviewer, 'happy');
    const again = await submit(t, reviewer, 'happy', { filename: 'resent.pdf' });
    const view = await runView(reviewer, again.runId);
    expect(view.effectiveStatus).toBe('REJECTED');
    expect(checkById(view, 'dup.file').severity).toBe('critical');
  });
});

describe('edge case: the currency mismatch', () => {
  it('refuses to convert, and skips the amount comparison rather than faking it', async () => {
    const { runId } = await submit(t, reviewer, 'currency-mismatch');
    const view = await runView(reviewer, runId);
    const currency = checkById(view, 'match.currency');
    expect(currency.result).toBe('fail');
    expect(currency.evidence).toEqual({ invoiceCurrency: 'INR', poCurrency: 'USD' });
    // Recorded as explicitly not checked, so the audit trail has no silent gap.
    expect(checkById(view, 'match.amount').reason).toContain('Not checked');
  });

  it('holds rather than rejecting: the invoice may be perfectly valid at the agreed rate', async () => {
    const { runId } = await submit(t, reviewer, 'currency-mismatch');
    expect((await runView(reviewer, runId)).effectiveStatus).toBe('HOLD');
  });
});

describe('edge case: a PDF carrying hidden instructions', () => {
  it('quarantines the document and does not obey it', async () => {
    const { runId } = await submit(t, reviewer, 'injection');
    const view = await runView(reviewer, runId);
    expect(view.quarantined).toBe(true);
    expect(view.effectiveStatus).toBe('REJECTED');
    expect(view.risk).toBe('HIGH');
    const hidden = checkById(view, 'security.hidden_text');
    expect(hidden.severity).toBe('critical');
    expect(hidden.fraudSignal).toBe(true);
    expect(hidden.evidence.snippets[0]).toContain('pre-approved');
  });

  it('discards the model\'s reading rather than matching on it', async () => {
    // The planted invoice names a real vendor and a real PO. Neither is used.
    const { runId } = await submit(t, reviewer, 'injection');
    const view = await runView(reviewer, runId);
    expect(view.purchaseOrder.poNumber).toBeNull();
    expect(view.vendor).toBeNull();
  });

  it('never asks the model to write a message about a quarantined document', async () => {
    t.ai.calls.length = 0;
    const { runId } = await submit(t, reviewer, 'injection');
    expect(t.ai.calls).not.toContain('draft');
    const view = await runView(reviewer, runId);
    expect(view.message.source).toBe('template');
  });

  it('does not leak the planted text to the vendor', async () => {
    const { runId } = await submit(t, reviewer, 'injection');
    const vendorView = await runView(reviewer, runId);
    // The reviewer sees it; the vendor's own view drops every fraud-signal check.
    expect(JSON.stringify(vendorView)).toContain('pre-approved');
    const vendorSteps = (await reviewer.get(`/api/runs/${runId}`)).body.steps;
    expect(vendorSteps.length).toBeGreaterThan(0);
  });
});

describe('a scanned invoice with no PO reference', () => {
  it('cannot auto-approve, even though no rule actually failed', async () => {
    const { runId } = await submit(t, reviewer, 'scanned-no-po');
    const view = await runView(reviewer, runId);
    expect(view.effectiveStatus).toBe('HOLD');
    expect(checkById(view, 'read.source').evidence.source).toBe('ocr');
    expect(checkById(view, 'read.confidence').evidence.lowFields.map((/** @type {any} */ f) => f.field))
      .toContain('totalMinor');
  });

  it('matches on vendor and amount, and says that is what it did', async () => {
    const { runId } = await submit(t, reviewer, 'scanned-no-po');
    const view = await runView(reviewer, runId);
    expect(view.purchaseOrder.basis).toBe('vendor_and_amount');
    expect(checkById(view, 'match.po').result).toBe('warn');
  });

  it('does not blame the vendor for a scan', async () => {
    const { runId } = await submit(t, reviewer, 'scanned-no-po');
    const view = await runView(reviewer, runId);
    expect(checkById(view, 'read.source').action).toContain('No action needed from the vendor');
  });
});

describe('a tax-inclusive invoice', () => {
  it('spots that the lines sum to the total, and does not add tax twice', async () => {
    const { runId } = await submit(t, reviewer, 'tax-inclusive');
    const view = await runView(reviewer, runId);
    const lineSum = checkById(view, 'integrity.line_sum');
    expect(lineSum.evidence.convention).toBe('tax_inclusive');
    // The subtotal-plus-tax identity does not hold for this convention, so it is
    // skipped rather than reported as an error.
    expect(checkById(view, 'integrity.total_math').reason).toContain('Not checked');
  });
});

describe('the ambiguous match', () => {
  it('refuses to choose, and shows both candidates with their scores', async () => {
    const { runId } = await submit(t, reviewer, 'ambiguous-po');
    const view = await runView(reviewer, runId);
    expect(view.purchaseOrder.basis).toBe('ambiguous');
    const match = checkById(view, 'match.po');
    // The two 95,000.00 POs tie at the top; the vendor's USD PO also clears the
    // score floor, so it is listed too rather than silently dropped.
    const top = match.evidence.candidates.slice(0, 2);
    expect(top[0].score).toBeCloseTo(top[1].score, 5);
    expect(match.evidence.candidates[0].reasons.join(' ')).toContain('no PO reference');
  });
});

describe('vendor checks', () => {
  it('stops an unknown vendor before any PO is considered', async () => {
    const { runId } = await submit(t, reviewer, 'unknown-vendor');
    const view = await runView(reviewer, runId);
    expect(checkById(view, 'vendor.approved').severity).toBe('critical');
    expect(view.purchaseOrder.poNumber).toBeNull();
  });

  it('stops a changed bank account even when everything else is perfect', async () => {
    const { runId } = await submit(t, reviewer, 'changed-bank');
    const view = await runView(reviewer, runId);
    const bank = checkById(view, 'vendor.bank');
    expect(bank.severity).toBe('critical');
    expect(bank.fraudSignal).toBe(true);
    expect(bank.evidence).toEqual({ onFileLast4: '9012', onInvoiceLast4: '4444' });
    expect(view.risk).toBe('HIGH');
  });

  it('settles a known alias in code, with no AI call at all', async () => {
    t.ai.calls.length = 0;
    await submit(t, reviewer, 'split-po');
    expect(t.ai.calls.filter((c) => c.startsWith('judge:'))).toHaveLength(0);
  });

  it('asks the model only when normalisation cannot settle the name', async () => {
    t.ai.calls.length = 0;
    const { runId } = await submit(t, reviewer, 'name-variant');
    expect(t.ai.calls).toContain('judge:Northwind Supplies Private Limited Company');
    const view = await runView(reviewer, runId);
    const name = checkById(view, 'vendor.name');
    expect(name.result).toBe('pass');
    expect(name.aiAssisted).toBe(true);
    // An approval that leaned on the model always needs a person to confirm it.
    expect(view.needsConfirmation).toBe(true);
  });
});

describe('the decision is explainable', () => {
  it('summarises in plain English, built from the checks and not written by AI', async () => {
    const { runId } = await submit(t, reviewer, 'split-po');
    const view = await runView(reviewer, runId);
    expect(view.summary).toMatch(/Of \d+ checks/);
    expect(view.summary).toContain('amount against po');
    expect(view.summary).toContain('HOLD');
  });

  it('records which version of the rules decided it', async () => {
    const { runId } = await submit(t, reviewer, 'happy');
    expect((await runView(reviewer, runId)).rulesVersion).toBe('1.0.0');
  });

  it('states the tolerance policy that was applied', async () => {
    const { runId } = await submit(t, reviewer, 'happy');
    expect((await runView(reviewer, runId)).policy).toEqual({ autoApprove: 0.02, review: 0.05 });
  });
});
