import { describe, expect, it } from 'vitest';
import { decisionLine, templateMessage, verifyMessage } from './messages.js';

const items = [{ id: 'match.amount', text: 'Please send a corrected invoice.' }];

describe('verifyMessage', () => {
  const good = {
    subject: 'A question about invoice INV-2026-0042',
    body: `Dear Northwind Supplies,\n\nThank you for sending invoice INV-2026-0042. Before we can process it for payment we need to clear up the amount against the purchase order. Please send a corrected invoice. Once we have it the invoice will continue through our normal process.\n\nAccounts Payable`,
    coveredActionIds: ['match.amount'],
  };

  it('accepts a draft that covers exactly the real action items', () => {
    expect(verifyMessage(good, items, 'HOLD').ok).toBe(true);
  });

  it('rejects a draft that leaves an action item out', () => {
    const v = verifyMessage({ ...good, coveredActionIds: [] }, items, 'HOLD');
    expect(v.ok).toBe(false);
    expect(v.problems[0]).toContain('does not cover');
  });

  it('rejects a draft claiming to cover something that was never a problem', () => {
    const v = verifyMessage({ ...good, coveredActionIds: ['match.amount', 'dup.near'] }, items, 'HOLD');
    expect(v.problems.join(' ')).toContain('unknown items');
  });

  it('rejects a draft that promises payment the decision does not support', () => {
    const v = verifyMessage({ ...good, body: `${good.body}\n\nPayment has been released.` }, items, 'HOLD');
    expect(v.problems.join(' ')).toContain('promises payment');
  });

  it('rejects a draft that restates a long number', () => {
    const v = verifyMessage({ ...good, body: `${good.body}\n\nAccount 123456789012.` }, items, 'HOLD');
    expect(v.problems.join(' ')).toContain('long number');
  });

  it('rejects a draft that is too short to be a real message', () => {
    const v = verifyMessage({ ...good, body: 'Fix it.' }, items, 'HOLD');
    expect(v.problems.join(' ')).toContain('shorter than');
  });
});

describe('templateMessage', () => {
  it('lists the action items for a held invoice', () => {
    const m = templateMessage({ vendorName: 'Northwind Supplies', invoiceNumber: 'INV-0042', status: 'HOLD', actionItems: items });
    expect(m.body).toContain('1. Please send a corrected invoice.');
    expect(m.subject).toContain('INV-0042');
  });

  it('never promises payment on a rejection', () => {
    const m = templateMessage({ vendorName: 'Northwind', invoiceNumber: null, status: 'REJECTED', actionItems: items });
    expect(m.body).not.toMatch(/approved|will be paid/i);
  });

  it('always passes its own verifier', () => {
    for (const status of /** @type {const} */ (['APPROVED', 'HOLD', 'REJECTED'])) {
      const m = templateMessage({ vendorName: 'Northwind', invoiceNumber: 'INV-0042', status, actionItems: status === 'APPROVED' ? [] : items });
      const v = verifyMessage({ ...m, coveredActionIds: status === 'APPROVED' ? [] : ['match.amount'] }, status === 'APPROVED' ? [] : items, status);
      expect(v.problems).toEqual([]);
    }
  });
});

describe('decisionLine', () => {
  it('states what was decided in one line', () => {
    expect(decisionLine({
      invoiceNumber: 'INV-0042', vendorName: 'Northwind', totalMinor: 23_600_000,
      currency: 'INR', poNumber: 'PO-2026-0417', status: 'APPROVED',
    })).toBe('Invoice INV-0042 from Northwind for 236,000.00 INR against PO PO-2026-0417 -> APPROVED');
  });

  it('says so when no PO was matched', () => {
    expect(decisionLine({ invoiceNumber: null, vendorName: 'Northwind', totalMinor: null, currency: null, poNumber: null, status: 'HOLD' }))
      .toContain('with no matched PO');
  });
});
