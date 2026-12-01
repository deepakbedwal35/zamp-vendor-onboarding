// Orchestrates the 8-stage onboarding pipeline for one run, persisting each step before the next starts (used by jobs/worker.js).
import { listRunDocumentsWithSha } from '../repositories/documents.js';
import { deleteDraftMessages } from '../repositories/messages.js';
import { finishRunStep, findRunById, insertRunStep, markRunFinished, resetRunForPipeline } from '../repositories/runs.js';
import { getAiEnabled } from '../repositories/settings.js';
import { getFile } from '../storage/storage.js';
import { runIntakeStage } from './stages/01_intake.js';
import { runCompletenessStage } from './stages/02_completeness.js';
import { runFormatStage } from './stages/03_format.js';
import { runDocumentReadingStage } from './stages/04_document_reading.js';
import { runCrossChecksStage } from './stages/05_cross_checks.js';
import { runNameJudgmentStage } from './stages/06_name_judgment.js';
import { runDecisionStage } from './stages/07_decision.js';
import { runMerchantMessageStage } from './stages/08_merchant_message.js';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').DocumentChecks} DocumentChecks
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('@onboard/rules').NameQuestion} NameQuestion
 * @typedef {import('../types.js').AppDeps} PipelineDeps
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').Stage} Stage
 * @typedef {import('../types.js').StoredDoc} StoredDoc
 */

export const STAGES = Object.freeze([
  'intake',
  'completeness',
  'format',
  'document_reading',
  'cross_checks',
  'name_judgment',
  'decision',
  'merchant_message',
]);

/**
 * @param {Check[]} checks
 * @returns {'pass' | 'warn' | 'fail'}
 */
const worst = (checks) =>
  checks.some((c) => c.result === 'fail') ? 'fail' : checks.some((c) => c.result === 'warn') ? 'warn' : 'pass';

/**
 * Everything a worker needs is in the database, so any worker on any machine can run any job.
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<{ merchantId: string, form: MerchantForm, docs: StoredDoc[] }>}
 */
async function loadRun(db, runId) {
  const run = await findRunById(db, runId);
  if (!run) throw new Error(`run ${runId} not found`);
  const rows = await listRunDocumentsWithSha(db, runId);
  /** @type {StoredDoc[]} */
  const docs = [];
  for (const d of rows) {
    const buffer = await getFile(db, d.sha256);
    if (!buffer) throw new Error(`the ${d.doc_type} file for run ${runId} is missing`);
    docs.push({ docType: d.doc_type, filename: d.filename, buffer });
  }
  return { merchantId: run.merchant_id, form: run.submission_snapshot, docs };
}

/**
 * Runs the 8 stages for one submission (called by a queue worker).
 * @param {Omit<PipelineDeps, 'onQueued'>} deps
 * @param {string} runId
 * @returns {Promise<void>}
 */
export async function runPipeline(deps, runId) {
  const { db, ai, config } = deps;
  const { merchantId, form, docs } = await loadRun(db, runId);
  await db.tx(async (t) => {
    await resetRunForPipeline(t, runId);
    await deleteDraftMessages(t, runId);
  });
  const aiOn = await getAiEnabled(db);
  /** @type {Check[]} */
  const decisionInputs = [];
  let seq = 0;

  /**
   * @param {Stage} stage
   * @param {() => Check[] | Promise<Check[]>} fn
   * @param {boolean} [countsTowardDecision]
   */
  async function step(stage, fn, countsTowardDecision = true) {
    const stepId = await insertRunStep(db, runId, stage, ++seq);
    const checks = await fn();
    await finishRunStep(db, stepId, worst(checks), checks);
    if (countsTowardDecision) decisionInputs.push(...checks);
  }

  await step('intake', () => runIntakeStage(docs));
  await step('completeness', () => runCompletenessStage(form, docs));
  await step('format', () => runFormatStage(form));

  /** @type {DocumentChecks} */
  let docResults = { checks: [], nameQuestions: [] };
  await step('document_reading', async () => {
    const res = await runDocumentReadingStage({ db, ai, config }, runId, form, docs, aiOn);
    docResults = res.docResults;
    return res.checks;
  });

  /** @type {NameQuestion[]} */
  let questions = [];
  await step('cross_checks', () => {
    const res = runCrossChecksStage(form, docResults);
    questions = res.questions;
    return res.checks;
  });

  await step('name_judgment', () => runNameJudgmentStage({ db, ai, config }, runId, form, questions, aiOn));

  /** @type {import('@onboard/rules').Decision | undefined} */
  let decision;
  await step(
    'decision',
    async () => {
      const res = await runDecisionStage(db, runId, merchantId, decisionInputs);
      decision = res.decision;
      return res.checks;
    },
    false,
  );

  await step('merchant_message', () => runMerchantMessageStage({ db, ai }, runId, form, /** @type {import('@onboard/rules').Decision} */ (decision), aiOn), false);

  await markRunFinished(db, runId);
}
