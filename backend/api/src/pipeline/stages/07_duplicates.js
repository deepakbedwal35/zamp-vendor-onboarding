// Stage 7: has this invoice been seen before?
import { runDuplicateStage as runDuplicateRules } from '@ap/rules';
import { listInvoiceHistory } from '../../repositories/invoices.js';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').Invoice} Invoice
 * @typedef {import('@ap/rules').Vendor} Vendor
 * @typedef {import('../../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @param {{ invoiceId: string, sha256: string }} ctx
 * @param {Invoice | null} invoice
 * @param {Vendor | null} vendor
 * @returns {Promise<Check[]>}
 */
export async function runDuplicatesStage(db, ctx, invoice, vendor) {
  if (!invoice || !vendor) return [];
  const history = await listInvoiceHistory(db, vendor.id, ctx.invoiceId);
  return runDuplicateRules({ invoice, fileSha256: ctx.sha256, history });
}
