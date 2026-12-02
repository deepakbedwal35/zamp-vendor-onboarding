// Applying a final decision to the purchase order it drew on.
//
// Kept in one place because this is the only code that changes money state. An
// invoice consumes PO budget exactly once, and only when its decision is final:
// a straight-through approval at the end of the pipeline, or the moment a reviewer
// confirms or overrides to APPROVED.
import { insertAuditEvent } from '../repositories/audit.js';
import { recordPoDraw } from '../repositories/purchase_orders.js';

/**
 * @typedef {import('@ap/rules').Status} Status
 * @typedef {import('../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @param {{ runId: string, invoiceId: string, poId: string | null, totalMinor: number | null, status: Status, actorUserId?: string | null }} input
 * @returns {Promise<boolean>} true when a PO draw was recorded by this call
 */
export async function applyFinalDecision(db, input) {
  // Only an approval consumes budget. A held or rejected invoice leaves the PO
  // untouched, so budget is never tied up by something nobody has agreed to pay.
  if (input.status !== 'APPROVED') return false;
  if (!input.poId || input.totalMinor === null) return false;

  const drawn = await recordPoDraw(db, {
    poId: input.poId,
    invoiceId: input.invoiceId,
    runId: input.runId,
    amountMinor: input.totalMinor,
  });
  if (drawn) {
    await insertAuditEvent(db, input.actorUserId ?? null, 'po_draw', 'purchase_order', input.poId, {
      invoiceId: input.invoiceId,
      runId: input.runId,
      amountMinor: input.totalMinor,
    });
  }
  return drawn;
}
