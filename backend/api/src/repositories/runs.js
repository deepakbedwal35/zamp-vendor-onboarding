// Runs repository: SQL queries for runs, run steps, AI call logs, and review stats (used by services, pipeline, views).
import { newId } from '../db/database.js';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').Decision} Decision
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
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
  return db.one('SELECT * FROM runs WHERE id = $1', [id]);
}

/**
 * @param {Db} db
 * @param {string} id
 * @returns {Promise<{ status: string } | undefined>}
 */
export function findRunStatus(db, id) {
  return db.one('SELECT status FROM runs WHERE id = $1', [id]);
}

/**
 * @param {Db} db
 * @param {string} merchantId
 * @returns {Promise<number>}
 */
export async function nextRunNumber(db, merchantId) {
  const row = /** @type {{ n: number }} */ (await db.one('SELECT COALESCE(MAX(run_number), 0)::int + 1 AS n FROM runs WHERE merchant_id = $1', [merchantId]));
  return row.n;
}

/**
 * @param {Db} db
 * @param {string} merchantId
 * @param {number} runNumber
 * @param {MerchantForm} form
 * @returns {Promise<string>}
 */
export async function insertRun(db, merchantId, runNumber, form) {
  const id = newId();
  await db.query("INSERT INTO runs (id, merchant_id, run_number, status, submission_snapshot) VALUES ($1, $2, $3, 'running', $4)", [
    id, merchantId, runNumber, JSON.stringify(form),
  ]);
  return id;
}

/**
 * @param {Db} db
 * @param {string} merchantId
 * @returns {Promise<RunRow[]>}
 */
export function listRunsByMerchantDesc(db, merchantId) {
  return /** @type {Promise<RunRow[]>} */ (db.query('SELECT * FROM runs WHERE merchant_id = $1 ORDER BY run_number DESC', [merchantId]));
}

/**
 * @param {Db} db
 * @param {string} merchantId
 * @returns {Promise<RunRow[]>}
 */
export function listRunsByMerchantAsc(db, merchantId) {
  return /** @type {Promise<RunRow[]>} */ (db.query('SELECT * FROM runs WHERE merchant_id = $1 ORDER BY run_number', [merchantId]));
}

/**
 * @param {Db} db
 * @param {string} merchantId
 * @returns {Promise<Array<{ id: string, run_number: number, status: string, override_status: string | null, started_at: Date }>>}
 */
export function listRunHistory(db, merchantId) {
  return db.query('SELECT id, run_number, status, override_status, started_at FROM runs WHERE merchant_id = $1 ORDER BY run_number', [merchantId]);
}

/**
 * @param {Db} db
 * @param {{ status?: string, risk?: string, needs_confirmation?: string }} f
 * @returns {Promise<Array<RunRow & { legal_name: string, trade_name: string | null }>>}
 */
export function listReviewRuns(db, f) {
  /** @type {string[]} */
  const where = [];
  /** @type {string[]} */
  const args = [];
  if (f.status) {
    args.push(f.status);
    where.push(`COALESCE(r.override_status, r.status) = $${args.length}`);
  }
  if (f.risk) {
    args.push(f.risk);
    where.push(`r.risk = $${args.length}`);
  }
  if (f.needs_confirmation === 'true') where.push('r.needs_confirmation AND r.confirmed_at IS NULL AND r.override_status IS NULL');
  return db.query(
    `SELECT r.*, m.legal_name, m.trade_name FROM runs r JOIN merchants m ON m.id = r.merchant_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY r.started_at DESC LIMIT 200`,
    args,
  );
}

/**
 * @param {Db} db
 * @returns {Promise<Record<string, number>>}
 */
export async function getReviewCounts(db) {
  return /** @type {Promise<Record<string, number>>} */ (db.one(
    `SELECT
       COUNT(*)::int AS runs,
       COUNT(*) FILTER (WHERE COALESCE(override_status, status) = 'APPROVED')::int AS approved,
       COUNT(*) FILTER (WHERE COALESCE(override_status, status) = 'PENDING')::int  AS pending,
       COUNT(*) FILTER (WHERE COALESCE(override_status, status) = 'REJECTED')::int AS rejected,
       COUNT(*) FILTER (WHERE status = 'APPROVED' AND NOT needs_confirmation)::int AS "straightThrough",
       COUNT(*) FILTER (WHERE needs_confirmation AND confirmed_at IS NULL AND override_status IS NULL)::int AS "awaitingConfirmation",
       COUNT(*) FILTER (WHERE run_number = 1 AND status = 'APPROVED')::int AS "firstRunApproved",
       (SELECT COUNT(*)::int FROM merchants) AS merchants
     FROM runs WHERE status <> 'running'`,
  ));
}

/**
 * @param {Db} db
 * @param {string} userId
 * @param {string} runId
 * @returns {Promise<{ status: string, merchant_id: string } | undefined>}
 */
export function confirmRunIfPending(db, userId, runId) {
  return db.one(
    `UPDATE runs SET confirmed_by = $1, confirmed_at = now()
     WHERE id = $2 AND needs_confirmation AND confirmed_at IS NULL AND override_status IS NULL AND status IN ('APPROVED', 'REJECTED')
     RETURNING status, merchant_id`,
    [userId, runId],
  );
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {'APPROVED' | 'PENDING' | 'REJECTED'} status
 * @param {string} reason
 * @param {string} userId
 * @returns {Promise<void>}
 */
export async function setRunOverride(db, runId, status, reason, userId) {
  await db.query('UPDATE runs SET override_status = $1, override_reason = $2, overridden_by = $3 WHERE id = $4', [status, reason, userId, runId]);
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
  return db.query('SELECT stage, seq, status, checks, started_at, finished_at FROM run_steps WHERE run_id = $1 ORDER BY seq', [runId]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {Decision} decision
 * @returns {Promise<void>}
 */
export async function saveRunDecision(db, runId, decision) {
  await db.query(
    'UPDATE runs SET status = $1, risk = $2, summary = $3, ai_assisted = $4, needs_confirmation = $5, has_fraud_signal = $6, action_items = $7 WHERE id = $8',
    [decision.status, decision.risk, decision.summary, decision.aiAssisted, decision.needsConfirmation, decision.hasFraudSignal, JSON.stringify(decision.actionItems), runId],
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
 * @param {'extract' | 'judge' | 'draft'} task
 * @param {AiMeta | null} meta
 * @param {string} [error]
 * @returns {Promise<void>}
 */
export async function insertAiCall(db, runId, task, meta, error) {
  await db.query(
    'INSERT INTO ai_calls (id, run_id, task, model, prompt_version, latency_ms, input_tokens, output_tokens, ok, error) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
    [newId(), runId, task, meta?.model ?? null, meta?.promptVersion ?? null, meta?.latencyMs ?? null, meta?.inputTokens ?? null, meta?.outputTokens ?? null, meta !== null, error ?? null],
  );
}

/**
 * @param {Db} db
 * @param {string} runId
 */
export function listAiCalls(db, runId) {
  return db.query('SELECT task, model, prompt_version, latency_ms, ok, error FROM ai_calls WHERE run_id = $1 ORDER BY created_at', [runId]);
}
