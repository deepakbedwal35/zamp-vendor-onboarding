// Duplicate and near-duplicate detection against the invoices already processed.
//
// The three cases are deliberately graded differently. The same file twice, or the
// same invoice number twice, is a certainty and stops. A *near* duplicate — same
// vendor, same amount, days apart — is a common legitimate pattern (a monthly
// retainer) as well as a common double-billing, so it is never auto-rejected; it
// goes to a human with the earlier invoice shown alongside it.
import { fail, pass, warn } from './check.js';
import { formatMinor } from './money.js';
import { normaliseInvoiceNumber } from './normalize.js';
import { POLICY } from './policy.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').InvoiceHistoryEntry} InvoiceHistoryEntry
 * @typedef {import('./types.js').Invoice} Invoice
 */

/**
 * Whole days between two ISO dates. Null when either is missing.
 * @param {string | null} a
 * @param {string | null} b
 * @returns {number | null}
 */
export function daysBetween(a, b) {
  if (!a || !b) return null;
  const ms = Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(Math.abs(ms) / 86_400_000) : null;
}

/**
 * Only invoices that were actually accepted can be duplicated. A rejected invoice
 * being resent corrected is the process working, not a duplicate.
 * @param {InvoiceHistoryEntry} entry
 * @returns {boolean}
 */
const counts = (entry) => entry.status !== 'REJECTED';

/**
 * @param {Object} input
 * @param {Invoice} input.invoice
 * @param {string | null} input.fileSha256 - SHA-256 of the uploaded PDF bytes
 * @param {InvoiceHistoryEntry[]} input.history - earlier invoices from the same vendor
 * @returns {Check[]}
 */
export function runDuplicateChecks({ invoice, fileSha256, history }) {
  const prior = history.filter(counts);
  return [
    checkIdenticalFile(fileSha256, prior),
    checkInvoiceNumberReuse(invoice, prior),
    checkNearDuplicate(invoice, prior),
  ];
}

/**
 * The exact same PDF, byte for byte, has already been processed.
 * @param {string | null} fileSha256
 * @param {InvoiceHistoryEntry[]} prior
 * @returns {Check}
 */
export function checkIdenticalFile(fileSha256, prior) {
  const id = 'dup.file';
  const label = 'Identical file already processed';
  if (!fileSha256) {
    return pass(id, label, 'No file fingerprint was available to compare.');
  }
  const hit = prior.find((p) => p.fileSha256 === fileSha256);
  if (!hit) {
    return pass(id, label, 'This exact file has not been processed before.',
      { evidence: { sha256Prefix: fileSha256.slice(0, 12) } });
  }
  return fail(id, label, 'critical',
    `This is byte-for-byte the same PDF as invoice ${hit.invoiceNumber ?? hit.id}, already processed on ${hit.invoiceDate ?? 'an earlier date'} with status ${hit.status}.`,
    'This invoice has already been received. No action is needed.',
    { evidence: { duplicateOf: hit.id, priorInvoiceNumber: hit.invoiceNumber, priorStatus: hit.status } });
}

/**
 * The same invoice number from the same vendor. Split into two outcomes, because
 * the same number for the same amount is a resend, while the same number for a
 * different amount means the vendor's numbering cannot be trusted.
 * @param {Invoice} invoice
 * @param {InvoiceHistoryEntry[]} prior
 * @returns {Check}
 */
export function checkInvoiceNumberReuse(invoice, prior) {
  const id = 'dup.number';
  const label = 'Invoice number already used';
  const num = normaliseInvoiceNumber(invoice.invoiceNumber);
  if (!num) {
    return warn(id, label, 'No invoice number was read, so reuse could not be checked.',
      'Please resend the invoice with a clearly stated invoice number.', { aiAssisted: true });
  }
  const hit = prior.find((p) => normaliseInvoiceNumber(p.invoiceNumber) === num);
  if (!hit) {
    return pass(id, label, `Invoice number ${invoice.invoiceNumber} has not been used by this vendor before.`,
      { evidence: { invoiceNumber: invoice.invoiceNumber } });
  }
  const sameAmount = hit.totalMinor !== null && hit.totalMinor === invoice.totalMinor;
  const evidence = {
    duplicateOf: hit.id,
    invoiceNumber: invoice.invoiceNumber,
    priorTotalMinor: hit.totalMinor,
    thisTotalMinor: invoice.totalMinor,
    priorStatus: hit.status,
  };
  if (sameAmount) {
    return fail(id, label, 'critical',
      `Invoice ${invoice.invoiceNumber} for ${formatMinor(invoice.totalMinor, invoice.currency)} was already processed (status ${hit.status}). This is the same invoice sent again.`,
      'This invoice has already been received. No action is needed.',
      { evidence });
  }
  return fail(id, label, 'fixable',
    `Invoice number ${invoice.invoiceNumber} was already used for a different amount: ${formatMinor(hit.totalMinor, invoice.currency)} then, ${formatMinor(invoice.totalMinor, invoice.currency)} now.`,
    'Please reissue this invoice under a new, unused invoice number.',
    { fraudSignal: true, evidence });
}

/**
 * Same vendor, same amount, a few days apart, under a different number.
 *
 * Never a rejection on its own: a monthly retainer looks exactly like this. The
 * earlier invoice is attached as evidence so a human can tell the two apart in seconds.
 *
 * @param {Invoice} invoice
 * @param {InvoiceHistoryEntry[]} prior
 * @returns {Check}
 */
export function checkNearDuplicate(invoice, prior) {
  const id = 'dup.near';
  const label = 'Similar recent invoice';
  if (invoice.totalMinor === null || !invoice.invoiceDate) {
    return pass(id, label, 'Not enough was read from the invoice to look for a near duplicate.');
  }
  const thisNum = normaliseInvoiceNumber(invoice.invoiceNumber);
  const matches = prior
    .filter((p) => p.totalMinor === invoice.totalMinor && p.currency === invoice.currency)
    .filter((p) => normaliseInvoiceNumber(p.invoiceNumber) !== thisNum)
    .map((p) => ({ entry: p, days: daysBetween(invoice.invoiceDate, p.invoiceDate) }))
    .filter(({ days }) => days !== null && days <= POLICY.nearDuplicateDays)
    .sort((a, b) => /** @type {number} */ (a.days) - /** @type {number} */ (b.days));

  if (matches.length === 0) {
    return pass(id, label,
      `No other invoice from this vendor for ${formatMinor(invoice.totalMinor, invoice.currency)} in the last ${POLICY.nearDuplicateDays} days.`,
      { evidence: { windowDays: POLICY.nearDuplicateDays } });
  }
  const { entry, days } = matches[0];
  return warn(id, label,
    `Invoice ${entry.invoiceNumber ?? entry.id} from this vendor was for the same amount, ${formatMinor(invoice.totalMinor, invoice.currency)}, dated ${entry.invoiceDate} — ${days} day${days === 1 ? '' : 's'} apart. That is also what a recurring monthly charge looks like, so this is for a person to decide, not the system.`,
    'Check this against the earlier invoice before approving. If both are genuine, approve; if it is a resend, reject it as a duplicate.',
    {
      evidence: {
        similarTo: entry.id,
        priorInvoiceNumber: entry.invoiceNumber,
        priorInvoiceDate: entry.invoiceDate,
        daysApart: days,
        amountMinor: invoice.totalMinor,
        othersInWindow: matches.length,
      },
    });
}
