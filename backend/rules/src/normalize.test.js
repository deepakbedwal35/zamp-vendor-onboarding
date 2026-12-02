import { describe, expect, it } from 'vitest';
import { normaliseExtraction, normalisePoRef, parseDateIso } from './normalize.js';

describe('parseDateIso', () => {
  it('reads ISO and written-out dates', () => {
    expect(parseDateIso('2026-04-17')).toBe('2026-04-17');
    expect(parseDateIso('17 April 2026')).toBe('2026-04-17');
    expect(parseDateIso('Apr 17, 2026')).toBe('2026-04-17');
  });

  it('resolves numeric dates only when one reading is impossible', () => {
    expect(parseDateIso('17/04/2026')).toBe('2026-04-17'); // 17 cannot be a month
    expect(parseDateIso('04/17/2026')).toBe('2026-04-17');
  });

  it('refuses to guess a convention when both readings are plausible', () => {
    // 03/04/2026 is 3 April or 4 March depending on convention. Guessing would
    // silently change the invoice date, so it is reported as unread.
    expect(parseDateIso('03/04/2026')).toBeNull();
  });

  it('rejects impossible dates', () => {
    expect(parseDateIso('2026-02-30')).toBeNull();
    expect(parseDateIso('')).toBeNull();
  });
});

describe('normalisePoRef', () => {
  it('ignores separators and case', () => {
    expect(normalisePoRef('po-2026/0417')).toBe('PO20260417');
    expect(normalisePoRef('PO 2026 0417')).toBe('PO20260417');
  });
});

describe('normaliseExtraction', () => {
  const field = (value, confidence = 0.95) => ({ value, confidence, provenance: { page: 1, source: 'text_layer' } });

  it('builds a clean invoice and keeps per-field confidence', () => {
    const { invoice, fieldMeta } = normaliseExtraction({
      invoiceNumber: field('INV-2026-0042'),
      invoiceDate: field('17 April 2026'),
      vendorName: field('  Northwind   Supplies  '),
      currency: field('INR'),
      total: field('₹2,36,000.00'),
    });
    expect(invoice.invoiceNumber).toBe('INV-2026-0042');
    expect(invoice.invoiceDate).toBe('2026-04-17');
    expect(invoice.vendorName).toBe('Northwind Supplies');
    expect(invoice.totalMinor).toBe(23_600_000);
    expect(fieldMeta.totalMinor.confidence).toBe(0.95);
    expect(fieldMeta.totalMinor.provenance?.page).toBe(1);
  });

  it('drops a value the model was not confident about, but remembers it tried', () => {
    const { invoice, fieldMeta } = normaliseExtraction({ total: field('2,36,000.00', 0.31) });
    expect(invoice.totalMinor).toBeNull();
    expect(fieldMeta.totalMinor.confidence).toBe(0.31);
  });

  it('infers the currency from a symbol when no code was stated', () => {
    const { invoice } = normaliseExtraction({ total: field('$1,200.00') });
    expect(invoice.currency).toBe('USD');
  });

  it('normalises line items and carries their confidence', () => {
    const { invoice } = normaliseExtraction({}, [
      { description: field('Steel brackets'), quantity: field('400'), unitPrice: field('250.00'), amount: field('1,00,000.00') },
    ]);
    expect(invoice.lineItems).toHaveLength(1);
    expect(invoice.lineItems[0].amountMinor).toBe(10_000_000);
    expect(invoice.lineItems[0].quantity).toBe(400);
  });
});
