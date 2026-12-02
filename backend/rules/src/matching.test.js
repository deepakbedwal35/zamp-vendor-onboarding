import { describe, expect, it } from 'vitest';
import { amountFit, matchPurchaseOrder, nameSimilarity, poBalanceMinor, scoreCandidate } from './matching.js';
import { PO, invoice } from './fixtures.js';

/** @param {Partial<import('./types.js').PurchaseOrder>} o */
const po = (o = {}) => ({ ...PO, ...o });

describe('nameSimilarity', () => {
  it('scores an exact match after normalisation', () => {
    expect(nameSimilarity('M/s Northwind Supplies Pvt Ltd', 'Northwind Supplies Private Limited')).toBe(1);
  });

  it('scores partial overlap between 0 and 1', () => {
    const s = nameSimilarity('Northwind Supplies', 'Northwind Supplies Private Limited');
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThan(1);
  });

  it('scores unrelated names at zero', () => {
    expect(nameSimilarity('Contoso Trading', 'Northwind Supplies')).toBe(0);
  });
});

describe('amountFit', () => {
  it('measures against the remaining balance, not the original amount', () => {
    // 80,000 against a 240,000 PO already invoiced 160,000: a perfect fit for the balance.
    const fit = amountFit(8_000_000, po({ invoicedMinor: 16_000_000 }));
    expect(fit.against).toBe('balance');
    expect(fit.variance).toBeCloseTo(0);
    expect(fit.score).toBe(1);
  });

  it('reports no fit when there is no total to compare', () => {
    expect(amountFit(null, po()).score).toBe(0);
  });
});

describe('scoreCandidate', () => {
  it('explains every signal in plain English', () => {
    const c = scoreCandidate(invoice(), po());
    expect(c.components.poReference).toBe(1);
    expect(c.components.vendorName).toBe(1);
    expect(c.reasons.join(' ')).toContain('exactly');
    expect(c.score).toBeGreaterThan(0.9);
  });

  it('notes a currency mismatch as a signal rather than ignoring it', () => {
    const c = scoreCandidate(invoice({ currency: 'USD' }), po());
    expect(c.components.currency).toBe(0);
    expect(c.reasons.join(' ')).toContain('USD');
  });
});

describe('matchPurchaseOrder', () => {
  it('matches on an exact PO reference', () => {
    const r = matchPurchaseOrder(invoice(), [po(), po({ id: 'po_2', poNumber: 'PO-2026-0999' })]);
    expect(r.basis).toBe('po_reference');
    expect(r.matched?.poNumber).toBe('PO-2026-0417');
  });

  it('honours the quoted reference even when another PO fits the amount better', () => {
    // The vendor told us which PO this is; second-guessing that on amount would be
    // worse than flagging the amount separately.
    const exactFit = po({ id: 'po_2', poNumber: 'PO-2026-0999', amountMinor: 23_600_000 });
    const r = matchPurchaseOrder(invoice(), [po(), exactFit]);
    expect(r.matched?.poNumber).toBe('PO-2026-0417');
  });

  it('matches on vendor and amount when no reference is quoted', () => {
    const r = matchPurchaseOrder(invoice({ poReference: null, totalMinor: 24_000_000 }), [po()]);
    expect(r.basis).toBe('vendor_and_amount');
    expect(r.matched?.poNumber).toBe('PO-2026-0417');
  });

  it('refuses to choose between two equally good candidates', () => {
    const a = po({ id: 'po_a', poNumber: 'PO-A' });
    const b = po({ id: 'po_b', poNumber: 'PO-B' });
    const r = matchPurchaseOrder(invoice({ poReference: null }), [a, b]);
    expect(r.basis).toBe('ambiguous');
    expect(r.matched).toBeNull();
    expect(r.candidates).toHaveLength(2);
  });

  it('returns no candidates when nothing clears the score floor', () => {
    const unrelated = po({ id: 'po_x', poNumber: 'PO-X', vendorName: 'Contoso Trading', amountMinor: 100, status: 'closed' });
    const r = matchPurchaseOrder(invoice({ poReference: null }), [unrelated]);
    expect(r.basis).toBe('none');
    expect(r.matched).toBeNull();
  });

  it('flags duplicate PO numbers as ambiguous rather than picking one', () => {
    const r = matchPurchaseOrder(invoice(), [po({ id: 'po_1' }), po({ id: 'po_dup' })]);
    expect(r.basis).toBe('ambiguous');
  });
});

describe('poBalanceMinor', () => {
  it('is the approved amount less what has already been invoiced', () => {
    expect(poBalanceMinor(po({ invoicedMinor: 16_000_000 }))).toBe(8_000_000);
  });
});
