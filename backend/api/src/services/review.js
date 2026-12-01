// Review service: run inspection, document downloads, queue/stats, confirmation, overrides, and messaging (used by controllers/review.js).
import { verifyMessage } from '@onboard/rules';
import { HttpError, notFound } from '../http/middleware/error.js';
import { queueStats } from '../jobs/queue.js';
import { insertAuditEvent } from '../repositories/audit.js';
import { findDocumentWithOwner } from '../repositories/documents.js';
import { findMerchantById, findMerchantUserId, setMerchantActivated } from '../repositories/merchants.js';
import { findMessageById, sendMessageIfUnchanged, updateMessageDraft } from '../repositories/messages.js';
import {
  confirmRunIfPending,
  findRunById,
  getReviewCounts,
  listReviewRuns,
  listRunsByMerchantAsc,
  setRunOverride,
} from '../repositories/runs.js';
import { getFile } from '../storage/storage.js';
import { effectiveStatus, merchantRunView, reviewerRunView } from '../views/views.js';

/**
 * @typedef {import('@onboard/rules').ActionItem} ActionItem
 * @typedef {import('@onboard/rules').Status} Status
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').RunRow} RunRow
 * @typedef {import('../types.js').SessionUser} SessionUser
 */

/**
 * @param {Db} db
 * @param {string} runId
 */
const reviewerView = async (db, runId) => reviewerRunView(db, /** @type {RunRow} */ (await findRunById(db, runId)));

/**
 * @param {Db} db
 * @param {string} runId
 * @param {SessionUser} user
 */
export async function getRunForUser(db, runId, user) {
  const run = await findRunById(db, runId);
  if (!run) throw notFound();
  if (user.role === 'merchant') {
    const owner = await findMerchantUserId(db, run.merchant_id);
    if (owner?.user_id !== user.id) throw notFound(); // 404, not 403: don't reveal that the run exists
    return merchantRunView(db, run);
  }
  return reviewerRunView(db, run);
}

/**
 * @param {Db} db
 * @param {string} docId
 * @param {SessionUser} user
 * @returns {Promise<{ filename: string, content: Buffer }>}
 */
export async function getDocumentFileForUser(db, docId, user) {
  const doc = await findDocumentWithOwner(db, docId);
  if (!doc || (user.role === 'merchant' && doc.user_id !== user.id)) throw notFound();
  const content = await getFile(db, doc.sha256);
  if (!content) throw notFound();
  return { filename: doc.filename, content };
}

/**
 * @param {Db} db
 * @param {{ status?: string, risk?: string, needs_confirmation?: string }} filters
 */
export async function getReviewQueue(db, filters) {
  const rows = await listReviewRuns(db, filters);
  return rows.map((run) => ({
    id: run.id,
    merchantId: run.merchant_id,
    merchantName: run.trade_name ? `${run.legal_name} (${run.trade_name})` : run.legal_name,
    runNumber: run.run_number,
    status: effectiveStatus(run),
    risk: run.risk,
    aiAssisted: run.ai_assisted,
    awaitingConfirmation: run.needs_confirmation && !run.confirmed_at && !run.override_status,
    overridden: Boolean(run.override_status),
    startedAt: run.started_at,
  }));
}

/**
 * @param {Db} db
 */
export async function getReviewStats(db) {
  const s = await getReviewCounts(db);
  const { firstRunApproved, merchants, ...counts } = s;
  return { ...counts, firstTimeRight: merchants ? firstRunApproved / merchants : 0, queue: await queueStats(db) };
}

/**
 * @param {Db} db
 * @param {string} merchantId
 */
export async function getMerchantHistory(db, merchantId) {
  const m = await findMerchantById(db, merchantId);
  if (!m) throw notFound();
  const runs = await listRunsByMerchantAsc(db, m.id);
  return {
    merchant: { id: m.id, legalName: m.legal_name, tradeName: m.trade_name, entityType: m.entity_type, state: m.state, activatedAt: m.activated_at },
    runs: runs.map((run) => ({ id: run.id, runNumber: run.run_number, status: effectiveStatus(run), risk: run.risk, startedAt: run.started_at })),
  };
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {string} userId
 */
export async function confirmRun(db, runId, userId) {
  const confirmed = await db.tx(async (t) => {
    const run = await confirmRunIfPending(t, userId, runId);
    if (!run) return false;
    if (run.status === 'APPROVED') await setMerchantActivated(t, run.merchant_id, true);
    await insertAuditEvent(t, userId, 'confirm', 'run', runId, { status: run.status });
    return true;
  });
  if (!confirmed) {
    if (!(await findRunById(db, runId))) throw notFound();
    throw new HttpError(409, 'not_awaiting_confirmation', 'This run is not waiting for confirmation.');
  }
  return reviewerView(db, runId);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {string} userId
 * @param {'APPROVED' | 'PENDING' | 'REJECTED'} status
 * @param {string} reason
 */
export async function overrideRun(db, runId, userId, status, reason) {
  const run = await findRunById(db, runId);
  if (!run) throw notFound();
  if (run.status === 'running') throw new HttpError(409, 'still_running', 'Wait for the checks to finish.');
  await db.tx(async (t) => {
    await setRunOverride(t, run.id, status, reason, userId);
    await setMerchantActivated(t, run.merchant_id, status === 'APPROVED');
    await insertAuditEvent(t, userId, 'override', 'run', run.id, { from: run.status, to: status, reason });
  });
  return reviewerView(db, run.id);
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
 * @param {Db} db
 * @param {string} messageId
 * @param {string} userId
 */
export async function sendMessageDraft(db, messageId, userId) {
  const msg = await findMessageById(db, messageId);
  if (!msg) throw notFound();
  if (msg.status !== 'draft') throw new HttpError(409, 'already_sent', 'This message has already been sent.');
  const run = /** @type {RunRow} */ (await findRunById(db, msg.run_id));
  /** @type {ActionItem[]} */
  const items = run.action_items;
  // The verifier runs again on the (possibly edited) text. Coverage is the reviewer's call, so only safety rules apply.
  const v = verifyMessage({ subject: msg.subject_draft, body: msg.body_draft, coveredActionIds: items.map((i) => i.id) }, items, /** @type {Status} */ (effectiveStatus(run)));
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
