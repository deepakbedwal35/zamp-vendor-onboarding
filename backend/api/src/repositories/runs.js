// Runs repository: processing attempts, their persisted stages, AI call logs, and
// the counts the dashboard shows (used by services, pipeline, views).
import { newId } from '../db/database.js';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').Decision} Decision
 * @typedef {import('@ap/rules').MatchResult} MatchResult
 * @typedef {import('../types.js').AiMeta} AiMeta
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').RunRow} RunRow
 * @typedef {import('../types.js').Stage} Stage
 */

/**
 * @param {Db} db
 * @param {string} id
 * @returns {Promise<RunRow | undefined>}
 */
export function findRunById(db, id) {
  return /** @type {Promise<RunRow | undefined>} */ (db.one('SELECT * FROM runs WHERE id = $1', [id]));
}

/**
 * @param {Db} db
 * @param {string} id
 * @returns {Promise<(RunRow & { invoice_number: string | null, vendor_name: string | null, po_number: string | null, filename: string, extracted: any, is_scanned: boolean | null }) | undefined>}
 */
export function findRunForReview(db, id) {
  return /** @type {any} */ (db.one(
    `SELECT r.*, i.invoice_number, i.filename, i.extracted, i.is_scanned, i.sha256,
            v.name AS vendor_name, v.bank_account_last4, po.po_number
     FROM runs r
     JOIN invoices i ON i.id = r.invoice_id
     LEFT JOIN vendors v ON v.id = i.vendor_id
     LEFT JOIN purchase_orders po ON po.id = r.matched_po_id
     WHERE r.id = $1`,
    [id],
  ));
}

/**
 * @param {Db} db
 * @param {string} invoiceId
 * @returns {Promise<number>}
 */
export async function nextRunNumber(db, invoiceId) {
  const row = /** @type {{ n: number }} */ (await db.one(
    'SELECT COALESCE(MAX(run_number), 0)::int + 1 AS n FROM runs WHERE invoice_id = $1', [invoiceId],
  ));
  return row.n;
}

/**
 * @param {Db} db
 * @param {string} invoiceId
 * @param {number} runNumber
 * @returns {Promise<string>}
 */
export async function insertRun(db, invoiceId, runNumber) {
  const id = newId();
  await db.query("INSERT INTO runs (id, invoice_id, run_number, status) VALUES ($1, $2, $3, 'running')", [id, invoiceId, runNumber]);
  return id;
}

/**
 * Every attempt at one invoice, oldest first. This is what the replay view diffs.
 * @param {Db} db
 * @param {string} invoiceId
 * @returns {Promise<Array<{ id: string, run_number: number, status: string, override_status: string | null, risk: string | null, rules_version: string | null, started_at: Date }>>}
 */
export function listRunsForInvoice(db, invoiceId) {
  return db.query(
    `SELECT id, run_number, status, override_status, risk, rules_version, started_at
     FROM runs WHERE invoice_id = $1 ORDER BY run_number`,
    [invoiceId],
  );
}

/**
 * The numbers behind the dashboard. Straight-through means approved with no human
 * needed at all, which is the only figure that represents work actually removed.
 * @param {Db} db
 * @returns {Promise<Record<string, number>>}
 */
export async function getReviewCounts(db) {
  return /** @type {Promise<Record<string, number>>} */ (db.one(
    `SELECT
       COUNT(*)::int AS runs,
       COUNT(*) FILTER (WHERE COALESCE(override_status, status) = 'APPROVED')::int AS approved,
       COUNT(*) FILTER (WHERE COALESCE(override_status, status) = 'HOLD')::int     AS held,
       COUNT(*) FILTER (WHERE COALESCE(override_status, status) = 'REJECTED')::int AS rejected,
       COUNT(*) FILTER (WHERE status = 'APPROVED' AND NOT needs_confirmation)::int AS "straightThrough",
       COUNT(*) FILTER (WHERE needs_confirmation AND confirmed_at IS NULL AND override_status IS NULL)::int AS "awaitingConfirmation",
       COUNT(*) FILTER (WHERE quarantined)::int         AS quarantined,
       COUNT(*) FILTER (WHERE has_fraud_signal)::int    AS "fraudSignals",
       COUNT(*) FILTER (WHERE override_status IS NOT NULL)::int AS overridden,
       (SELECT COUNT(*)::int FROM invoices)        AS invoices,
       (SELECT COUNT(*)::int FROM vendors)         AS vendors,
       (SELECT COUNT(*)::int FROM purchase_orders) AS "purchaseOrders"
     FROM runs WHERE status <> 'running'`,
  ));
}

/**
 * Confirm a decision that needed a person. Written as a conditional UPDATE so two
 * reviewers clicking at once cannot both confirm the same run.
 * @param {Db} db
 * @param {string} userId
 * @param {string} runId
 * @returns {Promise<{ status: string, invoice_id: string, matched_po_id: string | null } | undefined>}
 */
export function confirmRunIfPending(db, userId, runId) {
  return db.one(
    `UPDATE runs SET confirmed_by = $1, confirmed_at = now()
     WHERE id = $2 AND needs_confirmation AND confirmed_at IS NULL AND override_status IS NULL
       AND status IN ('APPROVED', 'HOLD', 'REJECTED')
     RETURNING status, invoice_id, matched_po_id`,
    [userId, runId],
  );
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {import('@ap/rules').Status} status
 * @param {string} reason
 * @param {string} userId
 * @returns {Promise<{ invoice_id: string, matched_po_id: string | null } | undefined>}
 */
export function setRunOverride(db, runId, status, reason, userId) {
  return db.one(
    `UPDATE runs SET override_status = $1, override_reason = $2, overridden_by = $3
     WHERE id = $4 RETURNING invoice_id, matched_po_id`,
    [status, reason, userId, runId],
  );
}

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<void>}
 */
export async function resetRunForPipeline(db, runId) {
  await db.query('DELETE FROM run_steps WHERE run_id = $1', [runId]);
  await db.query("UPDATE runs SET status = 'running', finished_at = NULL WHERE id = $1", [runId]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {Stage} stage
 * @param {number} seq
 * @returns {Promise<string>}
 */
export async function insertRunStep(db, runId, stage, seq) {
  const stepId = newId();
  await db.query("INSERT INTO run_steps (id, run_id, stage, seq, status) VALUES ($1, $2, $3, $4, 'running')", [stepId, runId, stage, seq]);
  return stepId;
}

/**
 * @param {Db} db
 * @param {string} stepId
 * @param {'pass' | 'warn' | 'fail'} status
 * @param {Check[]} checks
 * @returns {Promise<void>}
 */
export async function finishRunStep(db, stepId, status, checks) {
  await db.query('UPDATE run_steps SET status = $1, checks = $2, finished_at = now() WHERE id = $3', [status, JSON.stringify(checks), stepId]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<Array<{ stage: string, seq: number, status: string, checks: Check[], started_at: Date, finished_at: Date | null }>>}
 */
export function listRunSteps(db, runId) {
  return db.query(
    'SELECT stage, seq, status, checks, started_at, finished_at FROM run_steps WHERE run_id = $1 ORDER BY seq',
    [runId],
  );
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {{ matchedPoId: string | null, basis: MatchResult['basis'] }} match
 * @returns {Promise<void>}
 */
export async function saveRunMatch(db, runId, match) {
  await db.query('UPDATE runs SET matched_po_id = $1, match_basis = $2 WHERE id = $3', [match.matchedPoId, match.basis, runId]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {Decision} decision
 * @param {string} rulesVersion
 * @returns {Promise<void>}
 */
export async function saveRunDecision(db, runId, decision, rulesVersion) {
  await db.query(
    `UPDATE runs SET status = $1, risk = $2, summary = $3, ai_assisted = $4, needs_confirmation = $5,
       has_fraud_signal = $6, quarantined = $7, action_items = $8, counterfactuals = $9, rules_version = $10
     WHERE id = $11`,
    [
      decision.status, decision.risk, decision.summary, decision.aiAssisted, decision.needsConfirmation,
      decision.hasFraudSignal, decision.quarantined,
      JSON.stringify(decision.actionItems), JSON.stringify(decision.counterfactuals), rulesVersion, runId,
    ],
  );
}

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<void>}
 */
export async function markRunFinished(db, runId) {
  await db.query('UPDATE runs SET finished_at = now() WHERE id = $1', [runId]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {string} message
 * @returns {Promise<void>}
 */
export async function markRunErrored(db, runId, message) {
  await db.query("UPDATE runs SET status = 'error', summary = $1, finished_at = now() WHERE id = $2", [message, runId]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {'extract' | 'judge' | 'draft'} task
 * @param {AiMeta | null} meta
 * @param {string} [error]
 * @returns {Promise<void>}
 */
export async function insertAiCall(db, runId, task, meta, error) {
  await db.query(
    `INSERT INTO ai_calls (id, run_id, task, model, prompt_version, latency_ms, input_tokens, output_tokens, ok, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      newId(), runId, task, meta?.model ?? null, meta?.promptVersion ?? null, meta?.latencyMs ?? null,
      meta?.inputTokens ?? null, meta?.outputTokens ?? null, meta !== null, error ?? null,
    ],
  );
}

/**
 * @param {Db} db
 * @param {string} runId
 */
export function listAiCalls(db, runId) {
  return db.query(
    'SELECT task, model, prompt_version, latency_ms, input_tokens, output_tokens, ok, error FROM ai_calls WHERE run_id = $1 ORDER BY created_at',
    [runId],
  );
}
