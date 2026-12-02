// Response shapes for the two audiences: the AP reviewer, who must see everything,
// and the vendor, who must not.
//
// The split is enforced here rather than in the UI. A fraud-signal check is left out
// of the vendor view entirely — it is not shown as passed or failed — so someone
// probing the process never learns which check caught them. Candidate PO scores,
// risk levels and check ids are reviewer-only for the same reason.
import { formatMinor, POLICY } from '@ap/rules';
import { findMessageByRunId } from '../repositories/messages.js';
import { listAiCalls, listRunSteps, listRunsForInvoice } from '../repositories/runs.js';
import { listPoDraws } from '../repositories/purchase_orders.js';
import { STAGE_LABELS } from '../pipeline/runPipeline.js';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').RunRow} RunRow
 * @typedef {import('../types.js').VendorState} VendorState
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

/** @type {Record<VendorState, string>} */
const HEADLINES = {
  checking: 'Checking your invoice…',
  accepted: 'Accepted: this invoice has gone into our payment process.',
  confirming: 'Almost there: our team is confirming this invoice.',
  action_needed: 'Action needed: please fix the items below and resend.',
  under_review: "Under review: we'll be in touch shortly.",
  rejected: 'We cannot process this invoice.',
};

/**
 * An override replaces the computed status, but never erases it: both are kept and
 * both are shown to a reviewer.
 * @param {{ override_status: string | null, status: string }} r
 * @returns {string}
 */
export const effectiveStatus = (r) => r.override_status ?? r.status;

/**
 * @param {Check[]} checks
 * @returns {'pass' | 'warn' | 'fail'}
 */
const worstResult = (checks) =>
  checks.some((c) => c.result === 'fail') ? 'fail' : checks.some((c) => c.result === 'warn') ? 'warn' : 'pass';

/** @type {Record<VendorState, 'running' | 'pass' | 'warn' | 'fail'>} */
const DECISION_STATUS = {
  checking: 'running', accepted: 'pass', confirming: 'warn',
  action_needed: 'warn', under_review: 'warn', rejected: 'fail',
};

/**
 * What the vendor is allowed to know about their own invoice.
 *
 * A rejection that no person has confirmed yet shows as "under review", not as a
 * rejection: the business should not tell a vendor their invoice is refused on a
 * decision it has not stood behind.
 *
 * @param {RunRow} r
 * @param {boolean} messageSent
 * @returns {VendorState}
 */
export function vendorState(r, messageSent) {
  if (r.status === 'running') return 'checking';
  if (r.status === 'error') return 'under_review';
  const status = effectiveStatus(r);
  if (status === 'APPROVED') {
    const final = r.override_status === 'APPROVED' || !r.needs_confirmation || r.confirmed_at !== null;
    return final ? 'accepted' : 'confirming';
  }
  if (status === 'REJECTED') {
    const final = r.override_status === 'REJECTED' || r.confirmed_at !== null;
    return final ? 'rejected' : 'under_review';
  }
  // HOLD: an immediate checklist only when nothing suspicious was found. Otherwise
  // the vendor waits for a person's message, so a fraud signal is never telegraphed.
  if (r.has_fraud_signal || r.quarantined) return messageSent ? 'action_needed' : 'under_review';
  return 'action_needed';
}

/**
 * The reviewer's full view of one run: every stage, every check, every piece of
 * evidence, the candidate POs that were considered, and what the AI was asked.
 * @param {Db} db
 * @param {Record<string, any>} r
 */
export async function reviewerRunView(db, r) {
  const steps = await listRunSteps(db, r.id);
  const message = await findMessageByRunId(db, r.id);
  const aiCalls = await listAiCalls(db, r.id);
  const history = await listRunsForInvoice(db, r.invoice_id);
  const draws = r.matched_po_id ? await listPoDraws(db, r.matched_po_id) : [];
  const extracted = r.extracted ?? null;
  const invoice = extracted?.invoice ?? null;

  return {
    id: r.id,
    invoiceId: r.invoice_id,
    runNumber: r.run_number,
    status: r.status,
    effectiveStatus: effectiveStatus(r),
    risk: r.risk,
    summary: r.summary,
    aiAssisted: r.ai_assisted,
    needsConfirmation: r.needs_confirmation,
    confirmedAt: r.confirmed_at,
    quarantined: r.quarantined,
    hasFraudSignal: r.has_fraud_signal,
    override: r.override_status ? { status: r.override_status, reason: r.override_reason } : null,
    actionItems: r.action_items,
    counterfactuals: r.counterfactuals,
    rulesVersion: r.rules_version,
    policy: { autoApprove: POLICY.tolerance.autoApprove, review: POLICY.tolerance.review },

    document: {
      filename: r.filename,
      isScanned: r.is_scanned,
      url: `/api/invoices/${r.invoice_id}/file`,
    },
    // Every field with the confidence it was read at and where on the page it came
    // from, so a reviewer can check a number against the PDF without hunting for it.
    invoice: invoice
      ? {
          ...invoice,
          totalFormatted: formatMinor(invoice.totalMinor, invoice.currency),
          subtotalFormatted: formatMinor(invoice.subtotalMinor, invoice.currency),
          taxFormatted: formatMinor(invoice.taxMinor, invoice.currency),
        }
      : null,
    fieldMeta: extracted?.fieldMeta ?? null,

    vendor: r.vendor_name ? { name: r.vendor_name, bankAccountLast4: r.bank_account_last4 } : null,
    purchaseOrder: r.po_number
      ? {
          id: r.matched_po_id,
          poNumber: r.po_number,
          basis: r.match_basis,
          draws: draws.map((d) => ({
            invoiceId: d.invoice_id,
            invoiceNumber: d.invoice_number,
            amountMinor: Number(d.amount_minor),
            createdAt: d.created_at,
          })),
        }
      : { id: null, poNumber: null, basis: r.match_basis, draws: [] },

    steps: steps.map((s) => ({
      stage: s.stage,
      label: STAGE_LABELS[/** @type {keyof typeof STAGE_LABELS} */ (s.stage)] ?? s.stage,
      seq: s.seq,
      status: s.status,
      checks: s.checks,
      startedAt: s.started_at,
      finishedAt: s.finished_at,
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

    history: history.map((h) => ({
      id: h.id,
      runNumber: h.run_number,
      status: h.override_status ?? h.status,
      risk: h.risk,
      rulesVersion: h.rules_version,
      startedAt: h.started_at,
    })),
    aiCalls,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
  };
}

/**
 * The vendor's view of their own invoice.
 * @param {Db} db
 * @param {Record<string, any>} r
 */
export async function vendorRunView(db, r) {
  const message = await findMessageByRunId(db, r.id);
  const sent = message?.status === 'sent';
  const state = vendorState(/** @type {RunRow} */ (r), sent);
  const showChecklist = state === 'action_needed' && !r.has_fraud_signal && !r.quarantined;
  const steps = await listRunSteps(db, r.id);
  const invoice = r.extracted?.invoice ?? null;

  return {
    id: r.id,
    invoiceId: r.invoice_id,
    runNumber: r.run_number,
    state,
    headline: HEADLINES[state],
    invoice: invoice
      ? {
          invoiceNumber: invoice.invoiceNumber,
          invoiceDate: invoice.invoiceDate,
          currency: invoice.currency,
          totalFormatted: formatMinor(invoice.totalMinor, invoice.currency),
          poReference: invoice.poReference,
        }
      : null,
    document: { filename: r.filename },
    steps: steps.map((s) => {
      // Fraud-signal checks are dropped before anything is counted, so neither the
      // pass count nor the problem list can reveal that one exists.
      const visible = s.checks.filter((c) => !c.fraudSignal);
      const problems = s.stage === 'decision' ? [] : visible.filter((c) => c.result !== 'pass');
      const status = s.status === 'running'
        ? 'running'
        : s.stage === 'decision'
          ? DECISION_STATUS[state]
          : worstResult(problems);
      return {
        stage: s.stage,
        label: STAGE_LABELS[/** @type {keyof typeof STAGE_LABELS} */ (s.stage)] ?? s.stage,
        status,
        passed: visible.filter((c) => c.result === 'pass').length,
        problems: problems.map((c) => ({ label: c.label, result: c.result, reason: c.reason, action: c.action ?? null })),
        startedAt: s.started_at,
        finishedAt: s.finished_at,
      };
    }),
    actionItems: showChecklist ? r.action_items : [],
    message: sent && message ? { subject: message.subject_sent, body: message.body_sent, sentAt: message.sent_at } : null,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
  };
}

/**
 * One row of the AP work queue.
 * @param {Record<string, any>} row
 */
export function queueRowView(row) {
  return {
    invoiceId: row.invoice_id,
    runId: row.run_id,
    runNumber: row.run_number,
    invoiceNumber: row.invoice_number,
    invoiceDate: isoDate(row.invoice_date),
    vendorName: row.vendor_name,
    poNumber: row.po_number,
    matchBasis: row.match_basis,
    currency: row.currency,
    totalMinor: row.total_minor === null ? null : Number(row.total_minor),
    totalFormatted: formatMinor(row.total_minor === null ? null : Number(row.total_minor), row.currency),
    filename: row.filename,
    isScanned: row.is_scanned,
    status: row.status === null ? 'running' : effectiveStatus(row),
    risk: row.risk,
    summary: row.summary,
    quarantined: row.quarantined,
    hasFraudSignal: row.has_fraud_signal,
    awaitingConfirmation: Boolean(row.needs_confirmation && !row.confirmed_at && !row.override_status),
    overridden: Boolean(row.override_status),
    receivedAt: row.created_at,
  };
}

/**
 * The same row, in the vendor-safe shape: no risk, no fraud flag, no PO scoring.
 * @param {Record<string, any>} row
 */
export function vendorInvoiceView(row) {
  const state = row.status === null || row.status === 'running'
    ? 'checking'
    : vendorState(/** @type {RunRow} */ (row), false);
  return {
    invoiceId: row.invoice_id,
    runId: row.run_id,
    invoiceNumber: row.invoice_number,
    invoiceDate: isoDate(row.invoice_date),
    totalFormatted: formatMinor(row.total_minor === null ? null : Number(row.total_minor), row.currency),
    filename: row.filename,
    state,
    headline: HEADLINES[state],
    receivedAt: row.created_at,
  };
}

/** @param {unknown} v @returns {string | null} */
function isoDate(v) {
  if (!v) return null;
  return typeof v === 'string' ? v.slice(0, 10) : /** @type {Date} */ (v).toISOString().slice(0, 10);
}
