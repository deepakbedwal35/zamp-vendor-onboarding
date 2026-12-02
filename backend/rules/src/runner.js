// Stage-level rule runners. Each returns the Checks for one pipeline stage, so the
// pipeline orchestrates and persists while every rule stays pure and testable.
import {
  checkDocumentReadable,
  checkExtractionConfidence,
  checkHiddenText,
  checkPoReferencePresent,
  checkRequiredFields,
} from './reading.js';
import {
  checkInvoiceDate,
  checkLineArithmetic,
  checkLineItemsSum,
  checkTotalArithmetic,
  isTaxInclusive,
} from './integrity.js';
import { checkBankDetails, checkVendorApproved, checkVendorIdentified, checkVendorName } from './vendors.js';
import { checkHomoglyphs } from './names.js';
import { matchPurchaseOrder } from './matching.js';
import {
  checkAmountTolerance,
  checkCumulativeDraw,
  checkCurrency,
  checkPoMatch,
  checkPoOpen,
} from './tolerance.js';
import { runDuplicateChecks } from './duplicates.js';
import { skipped } from './check.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').Extraction} Extraction
 * @typedef {import('./types.js').Invoice} Invoice
 * @typedef {import('./types.js').InvoiceHistoryEntry} InvoiceHistoryEntry
 * @typedef {import('./types.js').MatchResult} MatchResult
 * @typedef {import('./types.js').NameQuestion} NameQuestion
 * @typedef {import('./types.js').PurchaseOrder} PurchaseOrder
 * @typedef {import('./types.js').Vendor} Vendor
 */

/**
 * Stage: how the document was read, and whether it is safe to trust.
 * Runs before anything else, because a quarantined document must not be acted on.
 * @param {Extraction} extraction
 * @returns {Check[]}
 */
export function runReadingChecks(extraction) {
  return [
    checkHiddenText(extraction),
    checkDocumentReadable(extraction),
    checkRequiredFields(extraction.invoice),
    checkPoReferencePresent(extraction.invoice),
    checkExtractionConfidence(extraction.fieldMeta),
  ];
}

/**
 * Stage: do the numbers on the invoice agree with each other?
 * @param {Invoice} invoice
 * @param {Date} [now]
 * @returns {Check[]}
 */
export function runIntegrityChecks(invoice, now = new Date()) {
  const lineSum = checkLineItemsSum(invoice);
  const inclusive = isTaxInclusive([lineSum]);
  return [
    lineSum,
    checkLineArithmetic(invoice),
    checkTotalArithmetic(invoice, inclusive),
    checkInvoiceDate(invoice, now),
  ];
}

/**
 * Stage: is this vendor one we pay, and is the name on the invoice theirs?
 *
 * Returns any unsettled name comparison as a question for the AI judge, which the
 * pipeline asks in the next stage. The homoglyph check runs first and in code,
 * because a name built from look-alike letters must never reach an AI comparison
 * that might charitably call it a match.
 *
 * @param {Invoice} invoice
 * @param {import('./vendors.js').VendorResolution} resolution
 * @returns {{ checks: Check[], questions: NameQuestion[] }}
 */
export function runVendorChecks(invoice, resolution) {
  /** @type {Check[]} */
  const checks = [];
  /** @type {NameQuestion[]} */
  const questions = [];
  const vendor = resolution.vendor;

  if (invoice.vendorName) checks.push(checkHomoglyphs('vendor name', invoice.vendorName));
  // How the vendor was identified is recorded before anything is asked of that
  // identification, so a match resting on a similar name is visible, not implied.
  checks.push(checkVendorIdentified(invoice, resolution));
  checks.push(checkVendorApproved(vendor, invoice));

  if (!vendor) return { checks, questions };

  const name = checkVendorName(invoice, vendor);
  if (name.check) checks.push(name.check);
  if (name.question) questions.push(name.question);
  checks.push(checkBankDetails(invoice, vendor));

  return { checks, questions };
}

/**
 * Stage: find the purchase order and compare the invoice against it.
 *
 * When no PO can be identified the PO-dependent checks are recorded as explicitly
 * not run, rather than omitted, so the audit trail shows the gap instead of hiding it.
 *
 * @param {Invoice} invoice
 * @param {PurchaseOrder[]} openPos
 * @returns {{ checks: Check[], match: MatchResult }}
 */
export function runMatchingChecks(invoice, openPos) {
  const match = matchPurchaseOrder(invoice, openPos);
  /** @type {Check[]} */
  const checks = [checkPoMatch(match)];

  if (!match.matched) {
    checks.push(
      skipped('match.currency', 'Currency', 'no purchase order was identified to compare the currency against.',
        'Identify the purchase order first.'),
      skipped('match.amount', 'Amount against PO', 'no purchase order was identified to compare the amount against.',
        'Identify the purchase order first.'),
    );
    return { checks, match };
  }

  const po = match.matched;
  checks.push(checkPoOpen(po), checkCurrency(invoice, po));
  // An amount comparison across two currencies would be meaningless, so it is only
  // run once the currencies agree.
  if (invoice.currency === po.currency) {
    checks.push(checkAmountTolerance(invoice, po), checkCumulativeDraw(invoice, po));
  } else {
    checks.push(
      skipped('match.amount', 'Amount against PO',
        `the invoice is in ${invoice.currency ?? 'an unknown currency'} and the PO is in ${po.currency}; comparing the two without an agreed rate would be meaningless.`,
        'Confirm the exchange rate, then the amount can be compared.'),
    );
  }
  return { checks, match };
}

/**
 * Stage: has this invoice been seen before?
 * @param {Object} input
 * @param {Invoice} input.invoice
 * @param {string | null} input.fileSha256
 * @param {InvoiceHistoryEntry[]} input.history
 * @returns {Check[]}
 */
export function runDuplicateStage(input) {
  return runDuplicateChecks(input);
}
