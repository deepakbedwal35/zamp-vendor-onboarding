import { describe, expect, it } from 'vitest';
import { checkInvoiceDate, checkLineArithmetic, checkLineItemsSum, checkTotalArithmetic, isTaxInclusive } from './integrity.js';
import { invoice, line } from './fixtures.js';

const NOW = new Date('2026-04-20T00:00:00Z');

describe('checkLineItemsSum', () => {
  it('passes when the lines sum to the subtotal', () => {
    const c = checkLineItemsSum(invoice());
    expect(c.result).toBe('pass');
    expect(c.evidence?.convention).toBe('tax_exclusive');
  });

  it('detects a tax-inclusive invoice instead of calling it an error', () => {
    // The lines sum to the total, so the stated tax is already inside them.
    const inv = invoice({
      subtotalMinor: 20_000_000,
      taxMinor: 3_600_000,
      totalMinor: 23_600_000,
      lineItems: [line({ quantity: 1, unitPriceMinor: 23_600_000, amountMinor: 23_600_000 })],
    });
    const c = checkLineItemsSum(inv);
    expect(c.result).toBe('warn');
    expect(c.evidence?.convention).toBe('tax_inclusive');
    expect(isTaxInclusive([c])).toBe(true);
  });

  it('fails when the lines sum to neither, and says what would fix it', () => {
    const inv = invoice({ lineItems: [line({ amountMinor: 5_000_000 })] });
    const c = checkLineItemsSum(inv);
    expect(c.result).toBe('fail');
    expect(c.counterfactual?.text).toContain('200,000.00');
  });

  it('skips a bundled invoice with no lines rather than failing it', () => {
    const c = checkLineItemsSum(invoice({ lineItems: [] }));
    expect(c.result).toBe('warn');
    expect(c.reason).toContain('Not checked');
  });
});

describe('checkLineArithmetic', () => {
  it('passes when every line equals quantity x unit price', () => {
    expect(checkLineArithmetic(invoice()).result).toBe('pass');
  });

  it('fails a line whose amount does not match its own maths', () => {
    const inv = invoice({ lineItems: [line({ quantity: 10, unitPriceMinor: 1_000, amountMinor: 50_000 })] });
    const c = checkLineArithmetic(inv);
    expect(c.result).toBe('fail');
    expect(c.evidence?.wrongLines).toHaveLength(1);
  });
});

describe('checkTotalArithmetic', () => {
  it('passes when subtotal plus tax equals the total', () => {
    expect(checkTotalArithmetic(invoice()).result).toBe('pass');
  });

  it('fails with the exact correction needed', () => {
    const c = checkTotalArithmetic(invoice({ totalMinor: 24_000_000 }));
    expect(c.result).toBe('fail');
    expect(c.evidence?.deltaMinor).toBe(400_000);
    expect(c.counterfactual?.text).toContain('4,000.00 INR lower');
    expect(c.counterfactual?.deltaMinor).toBe(-400_000);
  });

  it('does not apply the identity to a tax-inclusive invoice', () => {
    const c = checkTotalArithmetic(invoice(), true);
    expect(c.reason).toContain('Not checked');
  });

  it('skips a bundled total with no breakdown', () => {
    const c = checkTotalArithmetic(invoice({ subtotalMinor: null, taxMinor: null }));
    expect(c.reason).toContain('Not checked');
  });
});

describe('checkInvoiceDate', () => {
  it('accepts a recent date', () => {
    expect(checkInvoiceDate(invoice(), NOW).result).toBe('pass');
  });

  it('rejects a future-dated invoice as critical and as a fraud signal', () => {
    const c = checkInvoiceDate(invoice({ invoiceDate: '2026-06-01' }), NOW);
    expect(c.result).toBe('fail');
    expect(c.severity).toBe('critical');
    expect(c.fraudSignal).toBe(true);
  });

  it('warns on a stale invoice without rejecting it', () => {
    const c = checkInvoiceDate(invoice({ invoiceDate: '2025-10-01' }), NOW);
    expect(c.result).toBe('warn');
  });

  it('fails when the date could not be read unambiguously', () => {
    const c = checkInvoiceDate(invoice({ invoiceDate: null }), NOW);
    expect(c.result).toBe('fail');
    expect(c.severity).toBe('fixable');
  });
});
