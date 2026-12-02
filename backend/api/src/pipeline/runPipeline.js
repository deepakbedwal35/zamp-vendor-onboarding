// Orchestrates the nine-stage invoice pipeline for one run, persisting each stage
// before the next starts (used by jobs/worker.js).
//
// Everything a worker needs is in the database, so any worker on any machine can run
// any job, and a run that dies halfway still shows every stage it completed.
import { skipped } from '@ap/rules';
import { deleteDraftMessages } from '../repositories/messages.js';
import { findInvoiceById, setInvoiceLatestRun } from '../repositories/invoices.js';
import {
  finishRunStep,
  findRunById,
  insertRunStep,
  markRunFinished,
  resetRunForPipeline,
} from '../repositories/runs.js';
import { getAiEnabled } from '../repositories/settings.js';
import { getFile } from '../storage/storage.js';
import { applyFinalDecision } from '../services/consumption.js';
import { runIntakeStage } from './stages/01_intake.js';
import { runExtractionStage } from './stages/02_extraction.js';
import { runIntegrityStage } from './stages/03_integrity.js';
import { runVendorStage } from './stages/04_vendor.js';
import { runNameJudgmentStage } from './stages/05_name_judgment.js';
import { runMatchingStage } from './stages/06_matching.js';
import { runDuplicatesStage } from './stages/07_duplicates.js';
import { runDecisionStage } from './stages/08_decision.js';
import { runVendorMessageStage } from './stages/09_vendor_message.js';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').Decision} Decision
 * @typedef {import('@ap/rules').Extraction} Extraction
 * @typedef {import('@ap/rules').MatchResult} MatchResult
 * @typedef {import('@ap/rules').NameQuestion} NameQuestion
 * @typedef {import('@ap/rules').Vendor} Vendor
 * @typedef {import('../types.js').AppDeps} PipelineDeps
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').Stage} Stage
 */

/** @type {readonly Stage[]} */
export const STAGES = Object.freeze([
  'intake',
  'extraction',
  'integrity',
  'vendor',
  'name_judgment',
  'matching',
  'duplicates',
  'decision',
  'vendor_message',
]);

/** Human labels for the reviewer's timeline. */
export const STAGE_LABELS = Object.freeze({
  intake: 'Intake',
  extraction: 'Reading the PDF',
  integrity: 'Do the numbers add up',
  vendor: 'Vendor checks',
  name_judgment: 'AI name comparison',
  matching: 'Purchase order match',
  duplicates: 'Duplicate detection',
  decision: 'Decision',
  vendor_message: 'Message to vendor',
});

/**
 * The worst result in a stage decides the stage's own status.
 * @param {Check[]} checks
 * @returns {'pass' | 'warn' | 'fail'}
 */
const worst = (checks) =>
  checks.some((c) => c.result === 'fail') ? 'fail' : checks.some((c) => c.result === 'warn') ? 'warn' : 'pass';

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<{ invoiceId: string, filename: string, sha256: string, buffer: Buffer }>}
 */
async function loadRun(db, runId) {
  const run = await findRunById(db, runId);
  if (!run) throw new Error(`run ${runId} not found`);
  const invoice = await findInvoiceById(db, run.invoice_id);
  if (!invoice) throw new Error(`invoice for run ${runId} not found`);
  const buffer = await getFile(db, invoice.sha256);
  if (!buffer) throw new Error(`the PDF for invoice ${invoice.id} is missing`);
  return { invoiceId: invoice.id, filename: invoice.filename, sha256: invoice.sha256, buffer };
}

/**
 * Run the nine stages for one invoice (called by a queue worker).
 * @param {Omit<PipelineDeps, 'onQueued'>} deps
 * @param {string} runId
 * @param {{ now?: Date }} [opts]
 * @returns {Promise<void>}
 */
export async function runPipeline(deps, runId, opts = {}) {
  const { db, ai, config } = deps;
  const now = opts.now ?? new Date();
  const ctx = await loadRun(db, runId);

  // A re-run replaces its own stages, so the timeline shown is always the latest
  // attempt for this run while earlier *runs* stay intact for the replay diff.
  await db.tx(async (t) => {
    await resetRunForPipeline(t, runId);
    await deleteDraftMessages(t, runId);
  });
  await setInvoiceLatestRun(db, ctx.invoiceId, runId);

  const aiOn = await getAiEnabled(db);
  /** @type {Check[]} */
  const decisionInputs = [];
  let seq = 0;

  /**
   * @template T
   * @param {Stage} stage
   * @param {() => T | Promise<T>} fn
   * @param {(value: T) => Check[]} pick
   * @param {boolean} [countsTowardDecision]
   * @returns {Promise<T>}
   */
  async function step(stage, fn, pick, countsTowardDecision = true) {
    const stepId = await insertRunStep(db, runId, stage, (seq += 1));
    const value = await fn();
    const checks = pick(value);
    await finishRunStep(db, stepId, worst(checks), checks);
    if (countsTowardDecision) decisionInputs.push(...checks);
    return value;
  }

  const intake = await step('intake', () => runIntakeStage(ctx, config.maxUploadBytes), (c) => c);

  // A file that is not a readable PDF cannot be read, matched or compared. The later
  // stages would only restate that one fact in seven different ways, so they are
  // recorded as not run — never omitted, which would leave a hole in the timeline.
  const unreadable = intake.some((c) => c.result === 'fail');

  /** @type {{ checks: Check[], extraction: Extraction | null, resolution: import('@ap/rules').VendorResolution, quarantined: boolean }} */
  const read = await step(
    'extraction',
    () => (unreadable
      ? {
          checks: [skipped('read.source', 'How the invoice was read',
            'the uploaded file is not a readable PDF, so there was nothing to read.',
            'Please resend the invoice as a PDF.')],
          extraction: null,
          resolution: /** @type {import('@ap/rules').VendorResolution} */ ({ vendor: null, basis: 'none' }),
          quarantined: false,
        }
      : runExtractionStage({ db, ai }, { ...ctx, runId }, aiOn)),
    (r) => r.checks,
  );

  const invoice = read.extraction?.invoice ?? null;

  await step('integrity', () => runIntegrityStage(invoice, now), (c) => c);

  const vendorStage = await step('vendor', () => runVendorStage(invoice, read.resolution), (r) => r.checks);

  await step(
    'name_judgment',
    () => runNameJudgmentStage({ db, ai, config }, runId, vendorStage.questions, aiOn),
    (c) => c,
  );

  const matching = await step(
    'matching',
    () => runMatchingStage(db, runId, invoice, read.resolution.vendor),
    (r) => r.checks,
  );

  await step('duplicates', () => runDuplicatesStage(db, ctx, invoice, read.resolution.vendor), (c) => c);

  const { decision } = await step(
    'decision',
    () => runDecisionStage(db, runId, decisionInputs),
    (r) => r.checks,
    false,
  );

  await step(
    'vendor_message',
    () => runVendorMessageStage(
      { db, ai },
      { runId, vendorName: read.resolution.vendor?.name ?? invoice?.vendorName ?? 'there', invoiceNumber: invoice?.invoiceNumber ?? null },
      decision,
      aiOn,
    ),
    (c) => c,
    false,
  );

  // A straight-through approval is final the moment it is made, so it draws on the
  // PO now. Anything needing a person draws down only when that person confirms.
  if (decision.status === 'APPROVED' && !decision.needsConfirmation) {
    await applyFinalDecision(db, {
      runId,
      invoiceId: ctx.invoiceId,
      poId: matching.match?.matched?.id ?? null,
      totalMinor: invoice?.totalMinor ?? null,
      status: 'APPROVED',
    });
  }

  await markRunFinished(db, runId);
}
