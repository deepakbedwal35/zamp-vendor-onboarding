// Invoices repository: one row per invoice received, plus the duplicate-detection
// history the rules compare a new invoice against.
import { newId } from '../db/database.js';

/**
 * @typedef {import('@ap/rules').InvoiceHistoryEntry} InvoiceHistoryEntry
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').InvoiceRow} InvoiceRow
 */

/**
 * @param {Db} db
 * @param {{ submittedBy: string | null, filename: string, sha256: string, sizeBytes: number }} doc
 * @returns {Promise<string>}
 */
export async function insertInvoice(db, doc) {
  const id = newId();
  await db.query(
    'INSERT INTO invoices (id, submitted_by, filename, sha256, size_bytes) VALUES ($1, $2, $3, $4, $5)',
    [id, doc.submittedBy, doc.filename, doc.sha256, doc.sizeBytes],
  );
  return id;
}

/**
 * @param {Db} db
 * @param {string} id
 * @returns {Promise<InvoiceRow | undefined>}
 */
export function findInvoiceById(db, id) {
  return /** @type {Promise<InvoiceRow | undefined>} */ (db.one('SELECT * FROM invoices WHERE id = $1', [id]));
}

/**
 * @param {Db} db
 * @param {string} id
 * @returns {Promise<{ filename: string, sha256: string, submitted_by: string | null, vendor_user_id: string | null } | undefined>}
 */
export function findInvoiceFileWithOwner(db, id) {
  return db.one(
    `SELECT i.filename, i.sha256, i.submitted_by, v.user_id AS vendor_user_id
     FROM invoices i LEFT JOIN vendors v ON v.id = i.vendor_id WHERE i.id = $1`,
    [id],
  );
}

/**
 * Store what the extraction stage read, both as the full reading and as the few
 * denormalised columns that listing and duplicate lookups need.
 * @param {Db} db
 * @param {string} id
 * @param {{ isScanned: boolean, hiddenTextFound: boolean, extracted: unknown, invoice: import('@ap/rules').Invoice, vendorId: string | null }} r
 * @returns {Promise<void>}
 */
export async function saveInvoiceExtraction(db, id, r) {
  await db.query(
    `UPDATE invoices SET is_scanned = $1, hidden_text_found = $2, extracted = $3,
       invoice_number = $4, invoice_date = $5, total_minor = $6, currency = $7, vendor_id = $8
     WHERE id = $9`,
    [
      r.isScanned, r.hiddenTextFound, JSON.stringify(r.extracted),
      r.invoice.invoiceNumber, r.invoice.invoiceDate, r.invoice.totalMinor, r.invoice.currency,
      r.vendorId, id,
    ],
  );
}

/**
 * @param {Db} db
 * @param {string} invoiceId
 * @param {string} runId
 * @returns {Promise<void>}
 */
export async function setInvoiceLatestRun(db, invoiceId, runId) {
  await db.query('UPDATE invoices SET latest_run_id = $1 WHERE id = $2', [runId, invoiceId]);
}

/**
 * Earlier invoices from the same vendor, for duplicate detection.
 *
 * Excludes the invoice being checked, so an invoice is never a duplicate of itself,
 * and carries each one's latest decided status so a rejected invoice can be
 * legitimately resent as a correction.
 *
 * @param {Db} db
 * @param {string} vendorId
 * @param {string} excludeInvoiceId
 * @returns {Promise<InvoiceHistoryEntry[]>}
 */
export async function listInvoiceHistory(db, vendorId, excludeInvoiceId) {
  const rows = await db.query(
    `SELECT i.id, i.invoice_number, i.invoice_date, i.vendor_id, i.total_minor, i.currency, i.sha256,
            COALESCE(r.override_status, r.status) AS status
     FROM invoices i LEFT JOIN runs r ON r.id = i.latest_run_id
     WHERE i.vendor_id = $1 AND i.id <> $2 AND r.status IS NOT NULL AND r.status <> 'running'
     ORDER BY i.created_at DESC LIMIT 500`,
    [vendorId, excludeInvoiceId],
  );
  return rows.map((row) => ({
    id: /** @type {string} */ (row.id),
    invoiceNumber: /** @type {string | null} */ (row.invoice_number),
    invoiceDate: isoDate(row.invoice_date),
    vendorId: /** @type {string} */ (row.vendor_id),
    totalMinor: row.total_minor === null ? null : Number(row.total_minor),
    currency: /** @type {'INR' | 'USD' | null} */ (row.currency),
    fileSha256: /** @type {string | null} */ (row.sha256),
    status: /** @type {import('@ap/rules').Status} */ (row.status),
  }));
}

/** @param {unknown} v @returns {string | null} */
function isoDate(v) {
  if (!v) return null;
  return typeof v === 'string' ? v.slice(0, 10) : /** @type {Date} */ (v).toISOString().slice(0, 10);
}

/**
 * The AP work queue: every invoice with its latest decision.
 * @param {Db} db
 * @param {{ status?: string, risk?: string, needs_confirmation?: string, vendor_id?: string }} f
 * @returns {Promise<Array<Record<string, any>>>}
 */
export function listInvoiceQueue(db, f) {
  /** @type {string[]} */
  const where = [];
  /** @type {unknown[]} */
  const args = [];
  if (f.status) {
    args.push(f.status);
    where.push(`COALESCE(r.override_status, r.status) = $${args.length}`);
  }
  if (f.risk) {
    args.push(f.risk);
    where.push(`r.risk = $${args.length}`);
  }
  if (f.vendor_id) {
    args.push(f.vendor_id);
    where.push(`i.vendor_id = $${args.length}`);
  }
  if (f.needs_confirmation === 'true') {
    where.push('r.needs_confirmation AND r.confirmed_at IS NULL AND r.override_status IS NULL');
  }
  return db.query(
    `SELECT i.id AS invoice_id, i.invoice_number, i.invoice_date, i.total_minor, i.currency, i.filename,
            i.is_scanned, i.created_at,
            v.name AS vendor_name,
            r.id AS run_id, r.run_number, r.status, r.override_status, r.risk, r.summary,
            r.needs_confirmation, r.confirmed_at, r.has_fraud_signal, r.quarantined, r.match_basis,
            po.po_number
     FROM invoices i
     LEFT JOIN vendors v ON v.id = i.vendor_id
     LEFT JOIN runs r ON r.id = i.latest_run_id
     LEFT JOIN purchase_orders po ON po.id = r.matched_po_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY i.created_at DESC LIMIT 200`,
    args,
  );
}

/**
 * @param {Db} db
 * @param {string} vendorId
 * @returns {Promise<Array<Record<string, any>>>}
 */
export function listInvoicesForVendor(db, vendorId) {
  return listInvoiceQueue(db, { vendor_id: vendorId });
}
