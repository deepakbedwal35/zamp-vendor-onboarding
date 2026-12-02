// Invoices service: receiving an invoice, queueing it for processing, and replaying
// a past invoice against the current rules.
import { HttpError, notFound } from '../http/middleware/error.js';
import { enqueuePipeline } from '../jobs/queue.js';
import { insertAuditEvent } from '../repositories/audit.js';
import { findInvoiceById, insertInvoice, listInvoicesForVendor, setInvoiceLatestRun } from '../repositories/invoices.js';
import { findRunById, insertRun, listRunsForInvoice, nextRunNumber } from '../repositories/runs.js';
import { findVendorByUserId } from '../repositories/vendors.js';
import { putFile } from '../storage/storage.js';
import { vendorInvoiceView } from '../views/views.js';

/**
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').SessionUser} SessionUser
 */

/**
 * Receive one invoice PDF and queue it.
 *
 * The file is stored content-addressed before anything is read from it, so a
 * byte-identical resend is detectable later even if the two uploads are weeks
 * apart and nothing on the second one parses.
 *
 * @param {Db} db
 * @param {() => void} onQueued
 * @param {string | null} userId
 * @param {{ filename: string, buffer: Buffer }} upload
 * @returns {Promise<{ invoiceId: string, runId: string }>}
 */
export async function submitInvoice(db, onQueued, userId, upload) {
  const result = await db.tx(async (t) => {
    const sha256 = await putFile(t, upload.buffer);
    const invoiceId = await insertInvoice(t, {
      submittedBy: userId,
      filename: upload.filename,
      sha256,
      sizeBytes: upload.buffer.length,
    });
    const runId = await insertRun(t, invoiceId, 1);
    await setInvoiceLatestRun(t, invoiceId, runId);
    await insertAuditEvent(t, userId, 'submit', 'invoice', invoiceId, { runId, filename: upload.filename, sha256 });
    await enqueuePipeline(t, runId);
    return { invoiceId, runId };
  });

  // A worker picks the job up; the browser polls GET /api/runs/:id.
  onQueued();
  return result;
}

/**
 * Receive several invoices at once, each as its own independent run.
 * @param {Db} db
 * @param {() => void} onQueued
 * @param {string | null} userId
 * @param {Array<{ filename: string, buffer: Buffer }>} uploads
 * @returns {Promise<Array<{ invoiceId: string, runId: string, filename: string }>>}
 */
export async function submitInvoiceBatch(db, onQueued, userId, uploads) {
  /** @type {Array<{ invoiceId: string, runId: string, filename: string }>} */
  const out = [];
  for (const u of uploads) {
    const r = await submitInvoice(db, () => {}, userId, u);
    out.push({ ...r, filename: u.filename });
  }
  onQueued();
  return out;
}

/**
 * Re-run an invoice that has already been processed, against whatever the rules say today.
 *
 * Adds a new run rather than replacing the old one, so the two decisions sit side
 * by side and the difference between them is a fact in the database, not a claim.
 * The stored PDF is read again from scratch, so a replay exercises the real pipeline.
 *
 * @param {Db} db
 * @param {() => void} onQueued
 * @param {string} invoiceId
 * @param {string} userId
 * @returns {Promise<{ runId: string, runNumber: number }>}
 */
export async function replayInvoice(db, onQueued, invoiceId, userId) {
  const invoice = await findInvoiceById(db, invoiceId);
  if (!invoice) throw notFound();
  const latest = invoice.latest_run_id ? await findRunById(db, invoice.latest_run_id) : undefined;
  if (latest?.status === 'running') {
    throw new HttpError(409, 'still_running', 'This invoice is still being processed. Wait for it to finish.');
  }

  const result = await db.tx(async (t) => {
    const runNumber = await nextRunNumber(t, invoiceId);
    const runId = await insertRun(t, invoiceId, runNumber);
    await insertAuditEvent(t, userId, 'replay', 'invoice', invoiceId, { runId, runNumber, previousRunId: latest?.id ?? null });
    await enqueuePipeline(t, runId);
    return { runId, runNumber };
  });
  onQueued();
  return result;
}

/**
 * Every attempt at one invoice, so the UI can show what changed between them.
 * @param {Db} db
 * @param {string} invoiceId
 */
export async function getInvoiceRunHistory(db, invoiceId) {
  const invoice = await findInvoiceById(db, invoiceId);
  if (!invoice) throw notFound();
  const runs = await listRunsForInvoice(db, invoiceId);
  return {
    invoiceId,
    invoiceNumber: invoice.invoice_number,
    runs: runs.map((r) => ({
      id: r.id,
      runNumber: r.run_number,
      status: r.override_status ?? r.status,
      risk: r.risk,
      rulesVersion: r.rules_version,
      startedAt: r.started_at,
    })),
  };
}

/**
 * A vendor's own invoices, in the vendor-safe shape.
 * @param {Db} db
 * @param {string} userId
 */
export async function listMyInvoices(db, userId) {
  const vendor = await findVendorByUserId(db, userId);
  if (!vendor) return [];
  const rows = await listInvoicesForVendor(db, vendor.id);
  return rows.map(vendorInvoiceView);
}
