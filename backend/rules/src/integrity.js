// Checks that the numbers printed on the invoice are internally consistent, before
// anything is compared against a purchase order. Pure arithmetic: no AI, no I/O.
import { fail, pass, skipped, warn } from './check.js';
import { formatMinor } from './money.js';
import { POLICY } from './policy.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').Invoice} Invoice
 * @typedef {import('./types.js').LineItem} LineItem
 */

/**
 * Do the line-item amounts add up to the stated subtotal?
 *
 * Two conventions are both legitimate and must be told apart:
 *   - exclusive: lines sum to the subtotal, tax is added on top
 *   - inclusive: lines already contain tax, so they sum to the *total*
 * Naively adding tax to an inclusive subtotal over-counts, so this check
 * identifies which convention the invoice uses and says so.
 *
 * @param {Invoice} invoice
 * @returns {Check}
 */
export function checkLineItemsSum(invoice) {
  const id = 'integrity.line_sum';
  const label = 'Line items add up';
  const lines = invoice.lineItems;
  if (lines.length === 0) {
    return skipped(id, label, 'the invoice has no itemised lines (the charge is bundled).',
      'No action: bundled invoices are matched on the total alone.');
  }
  const amounts = lines.map((l) => l.amountMinor);
  if (amounts.some((a) => a === null)) {
    const unreadable = amounts.filter((a) => a === null).length;
    return skipped(id, label, `${unreadable} of ${lines.length} line amounts could not be read.`,
      'Check the line amounts against the PDF by hand.', { aiAssisted: true });
  }
  const sum = /** @type {number[]} */ (amounts).reduce((a, b) => a + b, 0);
  const slack = POLICY.arithmeticSlackMinor;
  const cur = invoice.currency;

  if (invoice.subtotalMinor !== null && Math.abs(sum - invoice.subtotalMinor) <= slack) {
    return pass(id, label, `The ${lines.length} line items sum to the stated subtotal of ${formatMinor(sum, cur)}.`,
      { evidence: { lineSumMinor: sum, subtotalMinor: invoice.subtotalMinor, convention: 'tax_exclusive' } });
  }

  // The inclusive case: the lines sum to the total instead, which means the stated
  // tax is already inside them and must not be added again.
  if (invoice.totalMinor !== null && Math.abs(sum - invoice.totalMinor) <= slack) {
    return warn(id, label,
      `The line items sum to the invoice total of ${formatMinor(sum, cur)}, not to the subtotal. The line amounts already include tax, so the stated tax must not be added again.`,
      'Confirm this invoice is tax-inclusive before posting it.',
      { evidence: { lineSumMinor: sum, subtotalMinor: invoice.subtotalMinor, totalMinor: invoice.totalMinor, convention: 'tax_inclusive' } });
  }

  const reference = invoice.subtotalMinor ?? invoice.totalMinor;
  if (reference === null) {
    return skipped(id, label, 'neither a subtotal nor a total was read, so there is nothing to compare the lines against.',
      'Read the invoice total from the PDF by hand.');
  }
  const delta = sum - reference;
  return fail(id, label, 'fixable',
    `The line items sum to ${formatMinor(sum, cur)}, but the invoice states ${formatMinor(reference, cur)} — a difference of ${formatMinor(Math.abs(delta), cur)}.`,
    'Please send a corrected invoice where the line items match the stated amount.',
    {
      evidence: { lineSumMinor: sum, referenceMinor: reference, deltaMinor: delta },
      counterfactual: {
        text: `would pass if the line items summed to ${formatMinor(reference, cur)}`,
        field: 'lineItems',
        deltaMinor: -delta,
      },
    });
}

/**
 * Does each line's amount equal quantity x unit price?
 * Reported as one check covering every line, so the timeline stays readable.
 * @param {Invoice} invoice
 * @returns {Check}
 */
export function checkLineArithmetic(invoice) {
  const id = 'integrity.line_math';
  const label = 'Quantity x unit price';
  const checkable = invoice.lineItems.filter(
    (l) => l.quantity !== null && l.unitPriceMinor !== null && l.amountMinor !== null,
  );
  if (checkable.length === 0) {
    return skipped(id, label, 'no line has a readable quantity, unit price and amount together.',
      'No action: the invoice is matched on its totals.');
  }
  /** @type {Array<{ description: string, expectedMinor: number, statedMinor: number }>} */
  const wrong = [];
  for (const l of checkable) {
    const expected = Math.round(/** @type {number} */ (l.quantity) * /** @type {number} */ (l.unitPriceMinor));
    if (Math.abs(expected - /** @type {number} */ (l.amountMinor)) > POLICY.lineSlackMinor) {
      wrong.push({ description: l.description, expectedMinor: expected, statedMinor: /** @type {number} */ (l.amountMinor) });
    }
  }
  if (wrong.length === 0) {
    return pass(id, label, `All ${checkable.length} priced lines equal quantity x unit price.`,
      { evidence: { linesChecked: checkable.length } });
  }
  const first = wrong[0];
  return fail(id, label, 'fixable',
    `${wrong.length} of ${checkable.length} lines do not equal quantity x unit price. For example "${first.description}" states ${formatMinor(first.statedMinor, invoice.currency)} but computes to ${formatMinor(first.expectedMinor, invoice.currency)}.`,
    'Please send a corrected invoice with the line maths fixed.',
    { evidence: { wrongLines: wrong, linesChecked: checkable.length } });
}

/**
 * Does subtotal + tax equal the total?
 * Skipped when the invoice is tax-inclusive, because then the identity does not hold.
 * @param {Invoice} invoice
 * @param {boolean} [taxInclusive]
 * @returns {Check}
 */
export function checkTotalArithmetic(invoice, taxInclusive = false) {
  const id = 'integrity.total_math';
  const label = 'Subtotal plus tax equals total';
  const { subtotalMinor: sub, taxMinor: tax, totalMinor: total, currency: cur } = invoice;

  if (total === null) {
    return fail(id, label, 'fixable', 'No invoice total could be read from the document.',
      'Please resend the invoice with a clearly stated total.',
      { aiAssisted: true, counterfactual: { text: 'would pass if a total were readable on the invoice', field: 'totalMinor' } });
  }
  if (taxInclusive) {
    return skipped(id, label, 'the invoice is tax-inclusive, so the subtotal and tax do not add to the total.',
      'No action: the total was verified against the line items instead.',
      { evidence: { convention: 'tax_inclusive' } });
  }
  if (sub === null && tax === null) {
    return skipped(id, label, 'the invoice states only a total, with no subtotal or tax breakdown.',
      'No action: a bundled total is matched directly against the PO.');
  }
  const expected = (sub ?? 0) + (tax ?? 0);
  const delta = total - expected;
  if (Math.abs(delta) <= POLICY.arithmeticSlackMinor) {
    return pass(id, label,
      `${formatMinor(sub, cur)} plus ${formatMinor(tax, cur)} tax equals the stated total of ${formatMinor(total, cur)}.`,
      { evidence: { subtotalMinor: sub, taxMinor: tax, totalMinor: total } });
  }
  return fail(id, label, 'fixable',
    `The stated total of ${formatMinor(total, cur)} does not equal the subtotal plus tax (${formatMinor(expected, cur)}) — a difference of ${formatMinor(Math.abs(delta), cur)}.`,
    'Please send a corrected invoice where the total equals the subtotal plus tax.',
    {
      evidence: { subtotalMinor: sub, taxMinor: tax, totalMinor: total, expectedMinor: expected, deltaMinor: delta },
      counterfactual: {
        text: `would pass if the total were ${formatMinor(Math.abs(delta), cur)} ${delta > 0 ? 'lower' : 'higher'}`,
        field: 'totalMinor',
        deltaMinor: -delta,
      },
    });
}

/**
 * Is the invoice date sane? A future date is a hard error; a very old one needs a look.
 * @param {Invoice} invoice
 * @param {Date} [now]
 * @returns {Check}
 */
export function checkInvoiceDate(invoice, now = new Date()) {
  const id = 'integrity.date';
  const label = 'Invoice date';
  if (!invoice.invoiceDate) {
    return fail(id, label, 'fixable',
      'No invoice date could be read, or the printed date was ambiguous between day-first and month-first.',
      'Please resend the invoice with the date written as a month name, for example 17 April 2026.',
      { aiAssisted: true, counterfactual: { text: 'would pass if the invoice date were unambiguous', field: 'invoiceDate' } });
  }
  const invoiceAt = Date.UTC(
    Number(invoice.invoiceDate.slice(0, 4)),
    Number(invoice.invoiceDate.slice(5, 7)) - 1,
    Number(invoice.invoiceDate.slice(8, 10)),
  );
  const days = Math.round((invoiceAt - now.getTime()) / 86_400_000);
  if (days > POLICY.maxFutureDays) {
    return fail(id, label, 'critical',
      `The invoice is dated ${invoice.invoiceDate}, ${days} days in the future. An invoice cannot be raised for work not yet done.`,
      'Please resend the invoice with the correct date.',
      { fraudSignal: true, evidence: { invoiceDate: invoice.invoiceDate, daysAhead: days } });
  }
  if (-days > POLICY.staleInvoiceDays) {
    return warn(id, label,
      `The invoice is dated ${invoice.invoiceDate}, ${-days} days ago, beyond the ${POLICY.staleInvoiceDays}-day window for routine processing.`,
      'Confirm with the vendor why this invoice is being submitted late.',
      { evidence: { invoiceDate: invoice.invoiceDate, daysOld: -days } });
  }
  return pass(id, label, `The invoice is dated ${invoice.invoiceDate}, ${-days} days ago.`,
    { evidence: { invoiceDate: invoice.invoiceDate, daysOld: -days } });
}

/**
 * True when checkLineItemsSum concluded the invoice is tax-inclusive.
 * @param {Check[]} checks
 * @returns {boolean}
 */
export function isTaxInclusive(checks) {
  return checks.some((c) => c.id === 'integrity.line_sum' && c.evidence?.convention === 'tax_inclusive');
}
