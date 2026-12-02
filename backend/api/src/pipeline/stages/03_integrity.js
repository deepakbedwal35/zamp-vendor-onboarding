// Stage 3: do the numbers printed on the invoice agree with each other?
import { runIntegrityChecks } from '@ap/rules';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').Invoice} Invoice
 */

/**
 * @param {Invoice | null} invoice
 * @param {Date} now
 * @returns {Check[]}
 */
export function runIntegrityStage(invoice, now) {
  // Nothing was read, so stage 2 has already said so; adding arithmetic failures
  // on top would just repeat the same finding in different words.
  if (!invoice) return [];
  return runIntegrityChecks(invoice, now);
}
