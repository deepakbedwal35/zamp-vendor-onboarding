import { describe, expect, it } from 'vitest';
import { checkAmountTolerance, checkCumulativeDraw, checkCurrency, checkPoMatch, checkPoOpen } from './tolerance.js';
import { matchPurchaseOrder } from './matching.js';
import { PO, invoice } from './fixtures.js';

/** @param {Partial<import('./types.js').PurchaseOrder>} o */
const po = (o = {}) => ({ ...PO, ...o });

describe('checkAmountTolerance', () => {
  it('passes inside the 2% auto-approve band', () => {
    // 236,000 against a 240,000 PO is 1.67% under.
    const c = checkAmountTolerance(invoice(), po());
    expect(c.result).toBe('pass');
  });

  it('warns in the 2-5% review band and says what would auto-approve it', () => {
    // 231,000 against 240,000 is 3.75% under.
    const c = checkAmountTolerance(invoice({ totalMinor: 23_100_000 }), po());
    expect(c.result).toBe('warn');
    expect(c.reason).toContain('review band');
    expect(c.counterfactual?.text).toContain('higher');
  });

  it('rejects an overspend outright, as critical, with the exact excess', () => {
    const c = checkAmountTolerance(invoice({ totalMinor: 30_000_000 }), po());
    expect(c.result).toBe('fail');
    expect(c.severity).toBe('critical');
    expect(c.fraudSignal).toBe(true);
    expect(c.counterfactual?.deltaMinor).toBe(-6_000_000);
  });

  it('treats an overspend on a part-invoiced PO as fixable, not fraud', () => {
    // A vendor over-drawing the third instalment is an error to query, not a forgery.
    const c = checkAmountTolerance(invoice({ totalMinor: 10_000_000 }), po({ invoicedMinor: 16_000_000 }));
    expect(c.result).toBe('fail');
    expect(c.severity).toBe('fixable');
    expect(c.fraudSignal).toBeUndefined();
  });

  it('measures a part invoice against the remaining balance', () => {
    const c = checkAmountTolerance(invoice({ totalMinor: 8_000_000 }), po({ invoicedMinor: 16_000_000 }));
    expect(c.result).toBe('pass');
    expect(c.evidence?.poBalanceMinor).toBe(8_000_000);
    expect(c.reason).toContain('already been invoiced');
  });

  it('uses the absolute floor so a tiny PO does not fail on rounding', () => {
    // 100.00 against a 1.00 PO would be a huge percentage, but 400.00 vs 500.00 is
    // inside the 500.00 INR floor.
    const c = checkAmountTolerance(invoice({ totalMinor: 40_000 }), po({ amountMinor: 50_000 }));
    expect(c.result).toBe('pass');
  });

  it('warns on a large shortfall when the PO was not meant to be invoiced in parts', () => {
    const c = checkAmountTolerance(invoice({ totalMinor: 12_000_000 }), po({ allowPartial: false }));
    expect(c.result).toBe('warn');
    expect(c.reason).toContain('not marked as allowing part invoicing');
  });

  it('passes the same shortfall when the PO does allow part invoicing', () => {
    // A recurring or staged PO is expected to be invoiced below its balance.
    // Warning every time would bury the instalment that is actually wrong.
    const c = checkAmountTolerance(invoice({ totalMinor: 12_000_000 }), po({ allowPartial: true }));
    expect(c.result).toBe('pass');
    expect(c.evidence?.shortfallMinor).toBe(12_000_000);
  });
});

describe('checkCumulativeDraw', () => {
  it('passes the first invoice against a PO', () => {
    expect(checkCumulativeDraw(invoice(), po()).result).toBe('pass');
  });

  it('passes a final instalment that stays inside the approved amount', () => {
    const c = checkCumulativeDraw(invoice({ totalMinor: 8_000_000 }), po({ invoicedMinor: 16_000_000 }));
    expect(c.result).toBe('pass');
    expect(c.evidence?.cumulativeMinor).toBe(24_000_000);
  });

  it('fails the instalment that would take the PO over its approved total', () => {
    const c = checkCumulativeDraw(invoice({ totalMinor: 12_000_000 }), po({ invoicedMinor: 16_000_000 }));
    expect(c.result).toBe('fail');
    expect(c.reason).toContain('too much');
    expect(c.counterfactual?.deltaMinor).toBeLessThan(0);
  });
});

describe('checkCurrency', () => {
  it('passes when both are the same currency', () => {
    expect(checkCurrency(invoice(), po()).result).toBe('pass');
  });

  it('never converts: a mismatch always goes to a human', () => {
    const c = checkCurrency(invoice({ currency: 'USD' }), po());
    expect(c.result).toBe('fail');
    expect(c.severity).toBe('fixable');
    expect(c.reason).toContain('No exchange rate is applied automatically');
  });

  it('fails when no currency could be read', () => {
    expect(checkCurrency(invoice({ currency: null }), po()).result).toBe('fail');
  });
});

describe('checkPoOpen', () => {
  it('passes an open PO', () => {
    expect(checkPoOpen(po()).result).toBe('pass');
  });

  it('rejects a cancelled PO as critical and as a fraud signal', () => {
    const c = checkPoOpen(po({ status: 'cancelled' }));
    expect(c.severity).toBe('critical');
    expect(c.fraudSignal).toBe(true);
  });

  it('fails a closed PO as fixable', () => {
    expect(checkPoOpen(po({ status: 'closed' })).severity).toBe('fixable');
  });
});

describe('checkPoMatch', () => {
  it('records every candidate and its score as evidence', () => {
    const match = matchPurchaseOrder(invoice({ poReference: null }), [po({ id: 'a', poNumber: 'PO-A' }), po({ id: 'b', poNumber: 'PO-B' })]);
    const c = checkPoMatch(match);
    expect(c.result).toBe('fail');
    expect(/** @type {unknown[]} */ (c.evidence?.candidates)).toHaveLength(2);
  });

  it('warns when the match rested on vendor and amount alone', () => {
    const match = matchPurchaseOrder(invoice({ poReference: null, totalMinor: 24_000_000 }), [po()]);
    expect(checkPoMatch(match).result).toBe('warn');
  });
});
