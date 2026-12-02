import { describe, expect, it } from 'vitest';
import { checkIdenticalFile, checkInvoiceNumberReuse, checkNearDuplicate, daysBetween, runDuplicateChecks } from './duplicates.js';
import { invoice } from './fixtures.js';

/** @param {Partial<import('./types.js').InvoiceHistoryEntry>} o */
const entry = (o = {}) => ({
  id: 'inv_prior',
  invoiceNumber: 'INV-2026-0041',
  invoiceDate: '2026-04-10',
  vendorId: 'ven_northwind',
  totalMinor: 23_600_000,
  currency: /** @type {'INR'} */ ('INR'),
  fileSha256: 'aaaa',
  status: /** @type {'APPROVED'} */ ('APPROVED'),
  ...o,
});

describe('checkIdenticalFile', () => {
  it('passes a file never seen before', () => {
    expect(checkIdenticalFile('bbbb', [entry()]).result).toBe('pass');
  });

  it('stops the same PDF sent twice', () => {
    const c = checkIdenticalFile('aaaa', [entry()]);
    expect(c.result).toBe('fail');
    expect(c.severity).toBe('critical');
  });
});

describe('checkInvoiceNumberReuse', () => {
  it('passes an unused number', () => {
    expect(checkInvoiceNumberReuse(invoice(), [entry()]).result).toBe('pass');
  });

  it('ignores punctuation when comparing numbers', () => {
    const c = checkInvoiceNumberReuse(invoice({ invoiceNumber: 'INV 2026 0041' }), [entry()]);
    expect(c.result).toBe('fail');
  });

  it('calls the same number for the same amount a resend', () => {
    const c = checkInvoiceNumberReuse(invoice({ invoiceNumber: 'INV-2026-0041' }), [entry()]);
    expect(c.severity).toBe('critical');
    expect(c.fraudSignal).toBeUndefined();
  });

  it('treats the same number for a different amount as a fraud signal', () => {
    const c = checkInvoiceNumberReuse(invoice({ invoiceNumber: 'INV-2026-0041', totalMinor: 99_000_000 }), [entry()]);
    expect(c.severity).toBe('fixable');
    expect(c.fraudSignal).toBe(true);
  });

  it('does not count a rejected invoice as a prior use, so a correction can be resent', () => {
    const c = checkInvoiceNumberReuse(invoice({ invoiceNumber: 'INV-2026-0041' }), []);
    expect(c.result).toBe('pass');
    expect(runDuplicateChecks({ invoice: invoice({ invoiceNumber: 'INV-2026-0041' }), fileSha256: 'bbbb', history: [entry({ status: 'REJECTED' })] })
      .find((x) => x.id === 'dup.number')?.result).toBe('pass');
  });
});

describe('checkNearDuplicate', () => {
  it('passes when nothing similar is in the window', () => {
    const c = checkNearDuplicate(invoice(), [entry({ totalMinor: 100 })]);
    expect(c.result).toBe('pass');
  });

  it('warns, never rejects, on same vendor and amount a few days apart', () => {
    // A monthly retainer looks identical to a double billing, so a person decides.
    const c = checkNearDuplicate(invoice(), [entry()]);
    expect(c.result).toBe('warn');
    expect(c.severity).toBe('fixable');
    expect(c.evidence?.daysApart).toBe(7);
    expect(c.reason).toContain('recurring monthly charge');
  });

  it('ignores a similar invoice outside the window', () => {
    const c = checkNearDuplicate(invoice(), [entry({ invoiceDate: '2026-01-01' })]);
    expect(c.result).toBe('pass');
  });

  it('does not flag an invoice against itself by number', () => {
    const c = checkNearDuplicate(invoice(), [entry({ invoiceNumber: 'INV-2026-0042' })]);
    expect(c.result).toBe('pass');
  });

  it('does not compare amounts across currencies', () => {
    const c = checkNearDuplicate(invoice(), [entry({ currency: 'USD' })]);
    expect(c.result).toBe('pass');
  });
});

describe('daysBetween', () => {
  it('counts whole days either way', () => {
    expect(daysBetween('2026-04-17', '2026-04-10')).toBe(7);
    expect(daysBetween('2026-04-10', '2026-04-17')).toBe(7);
    expect(daysBetween(null, '2026-04-10')).toBeNull();
  });
});
