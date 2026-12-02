// Purchase orders repository: the procurement system's side of the match, and the
// record of what each approved invoice drew from a PO.
import { newId } from '../db/database.js';

/**
 * @typedef {import('@ap/rules').PurchaseOrder} PurchaseOrder
 * @typedef {import('../types.js').Db} Db
 */

/**
 * Shape a database row as the PurchaseOrder the rules expect.
 * BIGINT comes back from pg as a string, so amounts are converted explicitly
 * rather than relied on to be numbers.
 * @param {Record<string, any>} row
 * @returns {PurchaseOrder}
 */
export function toPurchaseOrder(row) {
  return {
    id: row.id,
    poNumber: row.po_number,
    vendorId: row.vendor_id,
    vendorName: row.vendor_name,
    currency: row.currency,
    amountMinor: Number(row.amount_minor),
    invoicedMinor: Number(row.invoiced_minor),
    status: row.status,
    issuedAt: typeof row.issued_at === 'string' ? row.issued_at : row.issued_at.toISOString().slice(0, 10),
    allowPartial: row.allow_partial,
  };
}

const SELECT_PO = `
  SELECT po.*, v.name AS vendor_name
  FROM purchase_orders po JOIN vendors v ON v.id = po.vendor_id`;

/**
 * @param {Db} db
 * @param {string} id
 * @returns {Promise<PurchaseOrder | undefined>}
 */
export async function findPoById(db, id) {
  const row = await db.one(`${SELECT_PO} WHERE po.id = $1`, [id]);
  return row ? toPurchaseOrder(row) : undefined;
}

/**
 * Candidate POs for one vendor.
 *
 * Closed and cancelled POs are included deliberately: an invoice against a closed
 * PO must be explained as "that PO is closed", not as "no PO found", and the rules
 * can only say that if the matcher was allowed to see it.
 *
 * @param {Db} db
 * @param {string} vendorId
 * @returns {Promise<PurchaseOrder[]>}
 */
export async function listPosForVendor(db, vendorId) {
  const rows = await db.query(`${SELECT_PO} WHERE po.vendor_id = $1 ORDER BY po.issued_at DESC`, [vendorId]);
  return rows.map(toPurchaseOrder);
}

/**
 * @param {Db} db
 * @returns {Promise<PurchaseOrder[]>}
 */
export async function listAllPos(db) {
  const rows = await db.query(`${SELECT_PO} ORDER BY po.issued_at DESC, po.po_number`);
  return rows.map(toPurchaseOrder);
}

/**
 * @param {Db} db
 * @param {{ id?: string, poNumber: string, vendorId: string, currency: string, amountMinor: number, invoicedMinor?: number, status?: string, issuedAt: string, allowPartial?: boolean, description?: string | null }} po
 * @returns {Promise<string>}
 */
export async function insertPo(db, po) {
  const id = po.id ?? newId();
  await db.query(
    `INSERT INTO purchase_orders (id, po_number, vendor_id, currency, amount_minor, invoiced_minor, status, issued_at, allow_partial, description)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (po_number) DO NOTHING`,
    [id, po.poNumber, po.vendorId, po.currency, po.amountMinor, po.invoicedMinor ?? 0, po.status ?? 'open', po.issuedAt, po.allowPartial ?? false, po.description ?? null],
  );
  return id;
}

/**
 * Record what an approved invoice drew from a PO, and move the PO's consumed total
 * by the same amount in the same transaction.
 *
 * The draw row is what makes the split-PO story auditable: the PO's balance is not
 * just a number that changed, it is the sum of named invoices. A second attempt for
 * the same invoice is a no-op, so confirming twice cannot double-consume a PO.
 *
 * @param {Db} db
 * @param {{ poId: string, invoiceId: string, runId: string, amountMinor: number }} draw
 * @returns {Promise<boolean>} true when this call created the draw
 */
export async function recordPoDraw(db, draw) {
  return db.tx(async (t) => {
    const created = await t.one(
      `INSERT INTO po_draws (id, po_id, invoice_id, run_id, amount_minor) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (po_id, invoice_id) DO NOTHING RETURNING id`,
      [newId(), draw.poId, draw.invoiceId, draw.runId, draw.amountMinor],
    );
    if (!created) return false;
    await t.query('UPDATE purchase_orders SET invoiced_minor = invoiced_minor + $1 WHERE id = $2', [draw.amountMinor, draw.poId]);
    // A PO that has been fully drawn should stop matching new invoices.
    await t.query(
      "UPDATE purchase_orders SET status = 'closed' WHERE id = $1 AND status = 'open' AND invoiced_minor >= amount_minor",
      [draw.poId],
    );
    return true;
  });
}

/**
 * @param {Db} db
 * @param {string} poId
 * @returns {Promise<Array<{ invoice_id: string, invoice_number: string | null, amount_minor: string, created_at: Date }>>}
 */
export function listPoDraws(db, poId) {
  return db.query(
    `SELECT d.invoice_id, i.invoice_number, d.amount_minor, d.created_at
     FROM po_draws d JOIN invoices i ON i.id = d.invoice_id
     WHERE d.po_id = $1 ORDER BY d.created_at`,
    [poId],
  );
}
