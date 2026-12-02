// Review service: inspecting a run, the AP work queue, confirmations, overrides,
// and the vendor message.
import { isValidStatus, verifyMessage } from '@ap/rules';
import { HttpError, notFound } from '../http/middleware/error.js';
import { queueStats } from '../jobs/queue.js';
import { insertAuditEvent } from '../repositories/audit.js';
import { findInvoiceById, findInvoiceFileWithOwner, listInvoiceQueue } from '../repositories/invoices.js';
import { findMessageById, sendMessageIfUnchanged, updateMessageDraft } from '../repositories/messages.js';
import { confirmRunIfPending, findRunForReview, getReviewCounts, setRunOverride } from '../repositories/runs.js';
import { findVendorByUserId } from '../repositories/vendors.js';
import { getFile } from '../storage/storage.js';
import { effectiveStatus, queueRowView, reviewerRunView, vendorRunView } from '../views/views.js';
import { applyFinalDecision } from './consumption.js';

/**
 * @typedef {import('@ap/rules').ActionItem} ActionItem
 * @typedef {import('@ap/rules').Status} Status
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').SessionUser} SessionUser
 */

/**
 * @param {Db} db
 * @param {string} runId
 */
async function loadRun(db, runId) {
  const run = await findRunForReview(db, runId);
  if (!run) throw notFound();
  return run;
}

/**
 * @param {Db} db
 * @param {string} runId
 */
const reviewerView = async (db, runId) => reviewerRunView(db, await loadRun(db, runId));

/**
 * One run, in whichever shape the caller is entitled to.
 * @param {Db} db
 * @param {string} runId
 * @param {SessionUser} user
 */
export async function getRunForUser(db, runId, user) {
  const run = await loadRun(db, runId);
  if (user.role === 'vendor') {
    const invoice = await findInvoiceById(db, run.invoice_id);
    const vendor = await findVendorByUserId(db, user.id);
    // Either they sent it, or it turned out to be theirs once it was read. The first
    // matters because an invoice has no vendor until the extraction stage runs.
    const theirs = invoice?.submitted_by === user.id || (vendor && invoice?.vendor_id === vendor.id);
    // 404, not 403: a vendor must not be able to confirm someone else's run exists.
    if (!theirs) throw notFound();
    return vendorRunView(db, run);
  }
  return reviewerRunView(db, run);
}

/**
 * @param {Db} db
 * @param {string} invoiceId
 * @param {SessionUser} user
 * @returns {Promise<{ filename: string, content: Buffer }>}
 */
export async function getInvoiceFileForUser(db, invoiceId, user) {
  const row = await findInvoiceFileWithOwner(db, invoiceId);
  if (!row) throw notFound();
  if (user.role === 'vendor' && row.vendor_user_id !== user.id && row.submitted_by !== user.id) throw notFound();
  const content = await getFile(db, row.sha256);
  if (!content) throw notFound();
  return { filename: row.filename, content };
}

/**
 * @param {Db} db
 * @param {{ status?: string, risk?: string, needs_confirmation?: string }} filters
 */
export async function getReviewQueue(db, filters) {
  const rows = await listInvoiceQueue(db, filters);
  return rows.map(queueRowView);
}

/**
 * @param {Db} db
 */
export async function getReviewStats(db) {
  const s = await getReviewCounts(db);
  const { runs, straightThrough, ...rest } = s;
  return {
    runs,
    straightThrough,
    // The only figure that represents work actually removed from a person's desk.
    straightThroughRate: runs ? straightThrough / runs : 0,
    ...rest,
    queue: await queueStats(db),
  };
}

/**
 * Confirm a decision that needed a person.
 *
 * The PO is drawn down here, not when the decision was computed, so budget is only
 * consumed once someone has stood behind the approval.
 *
 * @param {Db} db
 * @param {string} runId
 * @param {string} userId
 */
export async function confirmRun(db, runId, userId) {
  const run = await loadRun(db, runId);
  const confirmed = await db.tx(async (t) => {
    const updated = await confirmRunIfPending(t, userId, runId);
    if (!updated) return false;
    await insertAuditEvent(t, userId, 'confirm', 'run', runId, { status: updated.status });
    return true;
  });
  if (!confirmed) {
    throw new HttpError(409, 'not_awaiting_confirmation', 'This invoice is not waiting for confirmation.');
  }
  await applyFinalDecision(db, {
    runId,
    invoiceId: run.invoice_id,
    poId: run.matched_po_id,
    totalMinor: run.extracted?.invoice?.totalMinor ?? null,
    status: /** @type {Status} */ (run.status),
    actorUserId: userId,
  });
  return reviewerView(db, runId);
}

/**
 * A reviewer's decision replaces the computed one. Both are kept, with the reason.
 * @param {Db} db
 * @param {string} runId
 * @param {string} userId
 * @param {Status} status
 * @param {string} reason
 */
export async function overrideRun(db, runId, userId, status, reason) {
  if (!isValidStatus(status)) throw new HttpError(422, 'invalid_status', 'That is not a valid decision.');
  const run = await loadRun(db, runId);
  if (run.status === 'running') throw new HttpError(409, 'still_running', 'Wait for the checks to finish.');

  await db.tx(async (t) => {
    await setRunOverride(t, runId, status, reason, userId);
    await insertAuditEvent(t, userId, 'override', 'run', runId, { from: effectiveStatus(run), to: status, reason });
  });
  await applyFinalDecision(db, {
    runId,
    invoiceId: run.invoice_id,
    poId: run.matched_po_id,
    totalMinor: run.extracted?.invoice?.totalMinor ?? null,
    status,
    actorUserId: userId,
  });
  return reviewerView(db, runId);
}

/**
 * @param {Db} db
 * @param {string} messageId
 * @param {string} subject
 * @param {string} body
 */
export async function editMessageDraft(db, messageId, subject, body) {
  const msg = await findMessageById(db, messageId);
  if (!msg) throw notFound();
  const updated = await updateMessageDraft(db, msg.id, subject, body);
  if (!updated) throw new HttpError(409, 'already_sent', 'This message has already been sent.');
  return reviewerView(db, msg.run_id);
}

/**
 * Send the vendor message.
 *
 * The safety verifier runs again on the text as it stands, edits included: a
 * reviewer may reword anything, but may not send something that promises a payment
 * the decision does not support, or that restates a bank account.
 *
 * @param {Db} db
 * @param {string} messageId
 * @param {string} userId
 */
export async function sendMessageDraft(db, messageId, userId) {
  const msg = await findMessageById(db, messageId);
  if (!msg) throw notFound();
  if (msg.status !== 'draft') throw new HttpError(409, 'already_sent', 'This message has already been sent.');
  const run = await loadRun(db, msg.run_id);
  /** @type {ActionItem[]} */
  const items = run.action_items;

  const v = verifyMessage(
    { subject: msg.subject_draft, body: msg.body_draft, coveredActionIds: items.map((i) => i.id) },
    items,
    /** @type {Status} */ (effectiveStatus(run)),
  );
  // Length is the reviewer's call once they have edited it; the safety rules are not.
  const problems = v.problems.filter((p) => !p.startsWith('body is shorter'));
  if (problems.length) throw new HttpError(422, 'message_check_failed', 'The message failed the safety check.', problems);

  const sent = await db.tx(async (t) => {
    const ok = await sendMessageIfUnchanged(t, msg.id, userId, msg.subject_draft, msg.body_draft);
    if (ok) await insertAuditEvent(t, userId, 'send_message', 'message', msg.id, { runId: run.id });
    return ok;
  });
  if (!sent) throw new HttpError(409, 'message_changed', 'The message was changed or sent by someone else. Reload and try again.');
  return reviewerView(db, run.id);
}
