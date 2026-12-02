// Stage 6: find the purchase order, then compare the invoice against it.
import { runMatchingChecks } from '@ap/rules';
import { listPosForVendor } from '../../repositories/purchase_orders.js';
import { saveRunMatch } from '../../repositories/runs.js';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').Invoice} Invoice
 * @typedef {import('@ap/rules').MatchResult} MatchResult
 * @typedef {import('@ap/rules').Vendor} Vendor
 * @typedef {import('../../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @param {string} runId
 * @param {Invoice | null} invoice
 * @param {Vendor | null} vendor
 * @returns {Promise<{ checks: Check[], match: MatchResult | null }>}
 */
export async function runMatchingStage(db, runId, invoice, vendor) {
  // Without a known vendor there is no PO register to search: stage 4 has already
  // recorded that as the finding, and guessing across every vendor's POs would be
  // exactly the kind of leap this process exists to avoid.
  if (!invoice || !vendor) return { checks: [], match: null };

  const pos = await listPosForVendor(db, vendor.id);
  const { checks, match } = runMatchingChecks(invoice, pos);
  await saveRunMatch(db, runId, { matchedPoId: match.matched?.id ?? null, basis: match.basis });
  return { checks, match };
}
