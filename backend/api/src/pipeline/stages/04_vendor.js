// Stage 4: is this a vendor we pay, is the name on the invoice theirs, and are the
// bank details the ones we hold?
import { runVendorChecks } from '@ap/rules';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').Invoice} Invoice
 * @typedef {import('@ap/rules').NameQuestion} NameQuestion
 * @typedef {import('@ap/rules').Vendor} Vendor
 */

/**
 * @param {Invoice | null} invoice
 * @param {import('@ap/rules').VendorResolution} resolution
 * @returns {{ checks: Check[], questions: NameQuestion[] }}
 */
export function runVendorStage(invoice, resolution) {
  if (!invoice) return { checks: [], questions: [] };
  return runVendorChecks(invoice, resolution);
}
