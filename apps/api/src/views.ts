import { maskAccount, maskGstin, maskPan, type ActionItem, type Check, type MerchantForm } from '@onboard/rules';
import type { Db } from './db/database';

// Row types as Postgres returns them: BOOLEAN → boolean, TIMESTAMPTZ → Date, JSONB → parsed value.
export interface RunRow {
  id: string;
  merchant_id: string;
  run_number: number;
  status: 'running' | 'APPROVED' | 'PENDING' | 'REJECTED' | 'error';
  risk: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  summary: string | null;
  ai_assisted: boolean;
  needs_confirmation: boolean;
  has_fraud_signal: boolean;
  action_items: ActionItem[];
  confirmed_by: string | null;
  confirmed_at: Date | null;
  override_status: 'APPROVED' | 'PENDING' | 'REJECTED' | null;
  override_reason: string | null;
  overridden_by: string | null;
  submission_snapshot: MerchantForm;
  started_at: Date;
  finished_at: Date | null;
}

export interface MerchantRow {
  id: string;
  user_id: string;
  legal_name: string;
  trade_name: string | null;
  entity_type: string;
  state: string;
  pan_masked: string;
  latest_run_id: string | null;
  activated_at: Date | null;
  created_at: Date;
}

interface MessageRow {
  id: string;
  subject_draft: string;
  body_draft: string;
  source: 'ai' | 'template';
  verification_notes: string[];
  subject_sent: string | null;
  body_sent: string | null;
  status: 'draft' | 'sent';
  sent_at: Date | null;
}

export type MerchantState = 'checking' | 'approved' | 'confirming' | 'action_needed' | 'under_review' | 'rejected';

const HEADLINES: Record<MerchantState, string> = {
  checking: 'Checking your application…',
  approved: 'Approved: your Payvora account is active.',
  confirming: 'Almost there: a reviewer is confirming your details.',
  action_needed: 'Action needed: please fix the items below and resubmit.',
  under_review: "Under review: we'll message you shortly.",
  rejected: "We can't approve this application.",
};

export const effectiveStatus = (r: RunRow) => r.override_status ?? r.status;

const worstResult = (checks: Check[]): 'pass' | 'warn' | 'fail' =>
  checks.some((c) => c.result === 'fail') ? 'fail' : checks.some((c) => c.result === 'warn') ? 'warn' : 'pass';

/** The merchant sees the decision stage as their own state: final outcomes only, never an unconfirmed rejection. */
const DECISION_STATUS: Record<MerchantState, 'running' | 'pass' | 'warn' | 'fail'> = {
  checking: 'running', approved: 'pass', confirming: 'warn', action_needed: 'warn', under_review: 'warn', rejected: 'fail',
};

export const getRun = (db: Db, id: string) => db.one<RunRow>('SELECT * FROM runs WHERE id = $1', [id]);

/** What the merchant is allowed to see. Fraud signals and risk levels are never shown (spec §12, decision D6). */
export function merchantState(r: RunRow, messageSent: boolean): MerchantState {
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

const messageFor = (db: Db, runId: string) => db.one<MessageRow>('SELECT * FROM messages WHERE run_id = $1', [runId]);

export async function merchantRunView(db: Db, r: RunRow) {
  const message = await messageFor(db, r.id);
  const sent = message?.status === 'sent';
  const state = merchantState(r, sent);
  const showChecklist = state === 'action_needed' && !r.has_fraud_signal && r.override_status === null;
  const documents = await db.query<{ id: string; doc_type: string; filename: string }>(
    'SELECT id, doc_type, filename FROM documents WHERE run_id = $1 ORDER BY doc_type',
    [r.id],
  );
  // Merchants see each stage and every check that did not pass, with its reason, so fixable problems are clear.
  // Decision D6 still holds: fraud-signal checks are left out of the merchant view entirely (they don't count
  // as passed or failed), so a fraudster never learns which check caught them. Risk and check ids stay hidden.
  const steps = await db.query<{ stage: string; status: string; checks: Check[]; started_at: Date; finished_at: Date | null }>(
    'SELECT stage, status, checks, started_at, finished_at FROM run_steps WHERE run_id = $1 ORDER BY seq',
    [r.id],
  );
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
    message: sent ? { subject: message!.subject_sent, body: message!.body_sent, sentAt: message!.sent_at } : null,
    canResubmit: state !== 'approved' && state !== 'checking' && state !== 'confirming',
    form: r.submission_snapshot, // the merchant's own data, for "fix and resubmit"
    documents: documents.map((d) => ({ id: d.id, docType: d.doc_type, filename: d.filename })),
    startedAt: r.started_at,
    finishedAt: r.finished_at,
  };
}

/** Sensitive identifiers are masked even for reviewers (spec §18). */
export function maskForm(f: MerchantForm): MerchantForm {
  return { ...f, pan: maskPan(f.pan), gstin: maskGstin(f.gstin), bankAccountNumber: maskAccount(f.bankAccountNumber) };
}

function maskExtracted(docType: string, extracted: { fields?: Record<string, { value: string | null; confidence: number }> } | null) {
  if (!extracted?.fields) return extracted;
  const fields = { ...extracted.fields };
  const m = (k: string, fn: (v: string) => string) => {
    const f = fields[k];
    if (f?.value) fields[k] = { ...f, value: fn(f.value.replace(/\s+/g, '').toUpperCase()) };
  };
  if (docType === 'tax_certificate') m('gstin', maskGstin);
  if (docType === 'bank_proof') m('account_number', maskAccount);
  return { ...extracted, fields };
}

export async function reviewerRunView(db: Db, r: RunRow) {
  const merchant = (await db.one<MerchantRow>('SELECT * FROM merchants WHERE id = $1', [r.merchant_id]))!;
  const steps = await db.query<{ stage: string; seq: number; status: string; checks: Check[]; started_at: Date; finished_at: Date | null }>(
    'SELECT stage, seq, status, checks, started_at, finished_at FROM run_steps WHERE run_id = $1 ORDER BY seq',
    [r.id],
  );
  const documents = await db.query<{
    id: string; doc_type: string; filename: string; is_scanned: boolean | null; hidden_text_found: boolean | null;
    extracted: { fields?: Record<string, { value: string | null; confidence: number }> } | null;
  }>('SELECT id, doc_type, filename, is_scanned, hidden_text_found, extracted FROM documents WHERE run_id = $1 ORDER BY doc_type', [r.id]);
  const message = await messageFor(db, r.id);
  const history = await db.query<{ id: string; run_number: number; status: string; override_status: string | null; started_at: Date }>(
    'SELECT id, run_number, status, override_status, started_at FROM runs WHERE merchant_id = $1 ORDER BY run_number',
    [r.merchant_id],
  );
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
