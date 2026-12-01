import { maskAccount, maskGstin, maskPan } from '@onboard/rules';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('./types.js').Db} Db
 * @typedef {import('./types.js').MerchantRow} MerchantRow
 * @typedef {import('./types.js').MerchantState} MerchantState
 * @typedef {import('./types.js').RunRow} RunRow
 */

/**
 * @typedef {Object} MessageRow
 * @property {string} id
 * @property {string} subject_draft
 * @property {string} body_draft
 * @property {'ai' | 'template'} source
 * @property {string[]} verification_notes
 * @property {string | null} subject_sent
 * @property {string | null} body_sent
 * @property {'draft' | 'sent'} status
 * @property {Date | null} sent_at
 */

/** @type {Record<MerchantState, string>} */
const HEADLINES = {
  checking: 'Checking your application…',
  approved: 'Approved: your Payvora account is active.',
  confirming: 'Almost there: a reviewer is confirming your details.',
  action_needed: 'Action needed: please fix the items below and resubmit.',
  under_review: "Under review: we'll message you shortly.",
  rejected: "We can't approve this application.",
};

/**
 * @param {RunRow} r
 * @returns {RunRow['status'] | 'APPROVED' | 'PENDING' | 'REJECTED'}
 */
export const effectiveStatus = (r) => r.override_status ?? r.status;

/**
 * @param {Check[]} checks
 * @returns {'pass' | 'warn' | 'fail'}
 */
const worstResult = (checks) =>
  checks.some((c) => c.result === 'fail') ? 'fail' : checks.some((c) => c.result === 'warn') ? 'warn' : 'pass';

/**
 * The merchant sees the decision stage as their own state: final outcomes only, never an unconfirmed rejection.
 * @type {Record<MerchantState, 'running' | 'pass' | 'warn' | 'fail'>}
 */
const DECISION_STATUS = {
  checking: 'running', approved: 'pass', confirming: 'warn', action_needed: 'warn', under_review: 'warn', rejected: 'fail',
};

/**
 * @param {Db} db
 * @param {string} id
 * @returns {Promise<RunRow | undefined>}
 */
export const getRun = (db, id) => db.one('SELECT * FROM runs WHERE id = $1', [id]);

/**
 * What the merchant is allowed to see. Fraud signals and risk levels are never shown (spec §12, decision D6).
 * @param {RunRow} r
 * @param {boolean} messageSent
 * @returns {MerchantState}
 */
export function merchantState(r, messageSent) {
  if (r.status === 'running') return 'checking';
  if (r.status === 'error') return 'under_review';
  const status = effectiveStatus(r);
  if (status === 'APPROVED') {
    const final = r.override_status === 'APPROVED' || !r.needs_confirmation || r.confirmed_at !== null;
    return final ? 'approved' : 'confirming';
  }
  if (status === 'REJECTED') {
    const final = r.override_status === 'REJECTED' || r.confirmed_at !== null;
    return final ? 'rejected' : 'under_review';
  }
  // PENDING: an instant checklist only when nothing suspicious was found; otherwise wait for the reviewer's message.
  if (r.has_fraud_signal || r.override_status === 'PENDING') return messageSent ? 'action_needed' : 'under_review';
  return 'action_needed';
}

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<MessageRow | undefined>}
 */
const messageFor = (db, runId) => db.one('SELECT * FROM messages WHERE run_id = $1', [runId]);

/**
 * @param {Db} db
 * @param {RunRow} r
 */
export async function merchantRunView(db, r) {
  const message = await messageFor(db, r.id);
  const sent = message?.status === 'sent';
  const state = merchantState(r, sent);
  const showChecklist = state === 'action_needed' && !r.has_fraud_signal && r.override_status === null;
  const documents = /** @type {Array<{ id: string, doc_type: string, filename: string }>} */ (await db.query(
    'SELECT id, doc_type, filename FROM documents WHERE run_id = $1 ORDER BY doc_type',
    [r.id],
  ));
  // Merchants see each stage and every check that did not pass, with its reason, so fixable problems are clear.
  // Decision D6 still holds: fraud-signal checks are left out of the merchant view entirely (they don't count
  // as passed or failed), so a fraudster never learns which check caught them. Risk and check ids stay hidden.
  const steps = /** @type {Array<{ stage: string, status: string, checks: Check[], started_at: Date, finished_at: Date | null }>} */ (await db.query(
    'SELECT stage, status, checks, started_at, finished_at FROM run_steps WHERE run_id = $1 ORDER BY seq',
    [r.id],
  ));
  return {
    id: r.id,
    runNumber: r.run_number,
    state,
    headline: HEADLINES[state],
    steps: steps.map((s) => {
      const visible = s.checks.filter((c) => !c.fraudSignal);
      // The decision stage's own check names the status and risk, so the merchant gets its outcome from the state instead.
      const problems = s.stage === 'decision' ? [] : visible.filter((c) => c.result !== 'pass');
      const status = s.status === 'running' ? 'running' : s.stage === 'decision' ? DECISION_STATUS[state] : worstResult(problems);
      return {
        stage: s.stage,
        status,
        passed: visible.filter((c) => c.result === 'pass').length,
        problems: problems.map((c) => ({ label: c.label, result: c.result, reason: c.reason, action: c.merchantAction ?? null })),
        startedAt: s.started_at,
        finishedAt: s.finished_at,
      };
    }),
    actionItems: showChecklist ? r.action_items : [],
    message: sent && message ? { subject: message.subject_sent, body: message.body_sent, sentAt: message.sent_at } : null,
    canResubmit: state !== 'approved' && state !== 'checking' && state !== 'confirming',
    form: r.submission_snapshot, // the merchant's own data, for "fix and resubmit"
    documents: documents.map((d) => ({ id: d.id, docType: d.doc_type, filename: d.filename })),
    startedAt: r.started_at,
    finishedAt: r.finished_at,
  };
}

/**
 * Sensitive identifiers are masked even for reviewers (spec §18).
 * @param {MerchantForm} f
 * @returns {MerchantForm}
 */
export function maskForm(f) {
  return { ...f, pan: maskPan(f.pan), gstin: maskGstin(f.gstin), bankAccountNumber: maskAccount(f.bankAccountNumber) };
}

/**
 * @param {string} docType
 * @param {{ fields?: Record<string, { value: string | null, confidence: number }> } | null} extracted
 */
function maskExtracted(docType, extracted) {
  if (!extracted?.fields) return extracted;
  const fields = { ...extracted.fields };
  /**
   * @param {string} k
   * @param {(v: string) => string} fn
   */
  const m = (k, fn) => {
    const f = fields[k];
    if (f?.value) fields[k] = { ...f, value: fn(f.value.replace(/\s+/g, '').toUpperCase()) };
  };
  if (docType === 'tax_certificate') m('gstin', maskGstin);
  if (docType === 'bank_proof') m('account_number', maskAccount);
  return { ...extracted, fields };
}

/**
 * @param {Db} db
 * @param {RunRow} r
 */
export async function reviewerRunView(db, r) {
  const merchant = /** @type {MerchantRow} */ (await db.one('SELECT * FROM merchants WHERE id = $1', [r.merchant_id]));
  const steps = /** @type {Array<{ stage: string, seq: number, status: string, checks: Check[], started_at: Date, finished_at: Date | null }>} */ (await db.query(
    'SELECT stage, seq, status, checks, started_at, finished_at FROM run_steps WHERE run_id = $1 ORDER BY seq',
    [r.id],
  ));
  const documents = /** @type {Array<{ id: string, doc_type: string, filename: string, is_scanned: boolean | null, hidden_text_found: boolean | null, extracted: { fields?: Record<string, { value: string | null, confidence: number }> } | null }>} */ (await db.query(
    'SELECT id, doc_type, filename, is_scanned, hidden_text_found, extracted FROM documents WHERE run_id = $1 ORDER BY doc_type',
    [r.id],
  ));
  const message = await messageFor(db, r.id);
  const history = /** @type {Array<{ id: string, run_number: number, status: string, override_status: string | null, started_at: Date }>} */ (await db.query(
    'SELECT id, run_number, status, override_status, started_at FROM runs WHERE merchant_id = $1 ORDER BY run_number',
    [r.merchant_id],
  ));
  const aiCalls = await db.query('SELECT task, model, prompt_version, latency_ms, ok, error FROM ai_calls WHERE run_id = $1 ORDER BY created_at', [r.id]);
  return {
    id: r.id,
    runNumber: r.run_number,
    status: r.status,
    effectiveStatus: effectiveStatus(r),
    risk: r.risk,
    summary: r.summary,
    aiAssisted: r.ai_assisted,
    needsConfirmation: r.needs_confirmation,
    confirmedAt: r.confirmed_at,
    override: r.override_status ? { status: r.override_status, reason: r.override_reason } : null,
    hasFraudSignal: r.has_fraud_signal,
    actionItems: r.action_items,
    merchant: { id: merchant.id, legalName: merchant.legal_name, tradeName: merchant.trade_name, entityType: merchant.entity_type, state: merchant.state, activatedAt: merchant.activated_at },
    form: maskForm(r.submission_snapshot),
    steps: steps.map((s) => ({ stage: s.stage, seq: s.seq, status: s.status, checks: s.checks, startedAt: s.started_at, finishedAt: s.finished_at })),
    documents: documents.map((d) => ({
      id: d.id,
      docType: d.doc_type,
      filename: d.filename,
      isScanned: d.is_scanned,
      hiddenTextFound: d.hidden_text_found,
      extracted: maskExtracted(d.doc_type, d.extracted),
    })),
    message: message
      ? {
          id: message.id,
          status: message.status,
          source: message.source,
          notes: message.verification_notes,
          subject: message.status === 'sent' ? message.subject_sent : message.subject_draft,
          body: message.status === 'sent' ? message.body_sent : message.body_draft,
          sentAt: message.sent_at,
        }
      : null,
    history: history.map((h) => ({ id: h.id, runNumber: h.run_number, status: h.override_status ?? h.status, startedAt: h.started_at })),
    aiCalls,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
  };
}
