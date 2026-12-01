import {
  aiUnavailableCheck,
  bankHolderCheck,
  decide,
  nameJudgmentToCheck,
  pass,
  runCompletenessChecks,
  runDocumentChecks,
  runFormatChecks,
  runFormCrossChecks,
  templateMessage,
  verifyMessage,
  warn,
} from '@onboard/rules';
import { AiUnavailableError } from '../ai/client.js';
import { isAiEnabled, newId } from '../db/database.js';
import { getFile } from '../storage.js';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').Decision} Decision
 * @typedef {import('@onboard/rules').DocType} DocType
 * @typedef {import('@onboard/rules').DocumentChecks} DocumentChecks
 * @typedef {import('@onboard/rules').Extraction} Extraction
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('@onboard/rules').NameQuestion} NameQuestion
 * @typedef {import('../types.js').AiMeta} AiMeta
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
 * Checks produced while reading a document (type, hidden text, readability) belong to stage 4.
 * @param {Check} c
 */
const isReadingCheck = (c) =>
  c.id.startsWith('x.doc_type.') || c.id.startsWith('fraud.hidden_text.') || c.id.startsWith('x.extraction_confidence.');

/**
 * @param {Check[]} checks
 * @returns {'pass' | 'warn' | 'fail'}
 */
const worst = (checks) =>
  checks.some((c) => c.result === 'fail') ? 'fail' : checks.some((c) => c.result === 'warn') ? 'warn' : 'pass';

/** @param {Check[]} checks */
const dedupeById = (checks) => [...new Map(checks.map((c) => [c.id, c])).values()];

/**
 * @param {Db} db
 * @param {string} runId
 * @param {'extract' | 'judge' | 'draft'} task
 * @param {AiMeta | null} meta
 * @param {string} [error]
 * @returns {Promise<void>}
 */
async function logAiCall(db, runId, task, meta, error) {
  await db.query(
    'INSERT INTO ai_calls (id, run_id, task, model, prompt_version, latency_ms, input_tokens, output_tokens, ok, error) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
    [newId(), runId, task, meta?.model ?? null, meta?.promptVersion ?? null, meta?.latencyMs ?? null, meta?.inputTokens ?? null, meta?.outputTokens ?? null, meta !== null, error ?? null],
  );
}

/**
 * Only an AI outage becomes "AI unavailable → manual review". Anything else is a bug: rethrow it so the queue retries.
 * @param {unknown} err
 * @returns {string}
 */
function aiFailure(err) {
  if (err instanceof AiUnavailableError) return err.message;
  throw err;
}

/**
 * @param {Decision} d
 * @returns {Check}
 */
function decisionCheck(d) {
  const label = 'Decision';
  if (d.status === 'APPROVED') return pass('decision', label, d.summary);
  if (d.status === 'PENDING') return warn('decision', label, d.summary, '');
  return { id: 'decision', label, result: 'fail', severity: 'critical', reason: d.summary };
}

/**
 * Everything a worker needs is in the database, so any worker on any machine can run any job.
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<{ merchantId: string, form: MerchantForm, docs: StoredDoc[] }>}
 */
async function loadRun(db, runId) {
  const run = /** @type {{ merchant_id: string, submission_snapshot: MerchantForm } | undefined} */ (
    await db.one('SELECT merchant_id, submission_snapshot FROM runs WHERE id = $1', [runId])
  );
  if (!run) throw new Error(`run ${runId} not found`);
  const rows = /** @type {Array<{ doc_type: DocType, filename: string, sha256: string }>} */ (await db.query(
    'SELECT doc_type, filename, sha256 FROM documents WHERE run_id = $1 ORDER BY doc_type',
    [runId],
  ));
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
 * Runs the 8 stages for one submission (called by a queue worker). Each stage is saved to run_steps BEFORE
 * the next one starts, so the reviewer timeline can be replayed and a page refresh never loses progress.
 * The AI only ever produces inputs to rules; the status comes from decide() in packages/rules.
 * If this throws, the queue retries the whole run, so it starts by clearing any half-finished attempt.
 * @param {Omit<PipelineDeps, 'onQueued'>} deps
 * @param {string} runId
 * @returns {Promise<void>}
 */
export async function runPipeline(deps, runId) {
  const { db, ai, config } = deps;
  const { merchantId, form, docs } = await loadRun(db, runId);
  await db.tx(async (t) => {
    await t.query('DELETE FROM run_steps WHERE run_id = $1', [runId]);
    await t.query("DELETE FROM messages WHERE run_id = $1 AND status = 'draft'", [runId]);
    await t.query("UPDATE runs SET status = 'running', finished_at = NULL WHERE id = $1", [runId]);
  });
  const aiOn = await isAiEnabled(db);
  /** @type {Check[]} */
  const decisionInputs = [];
  let seq = 0;

  /**
   * @param {Stage} stage
   * @param {() => Check[] | Promise<Check[]>} fn
   * @param {boolean} [countsTowardDecision]
   */
  async function step(stage, fn, countsTowardDecision = true) {
    const stepId = newId();
    await db.query("INSERT INTO run_steps (id, run_id, stage, seq, status) VALUES ($1, $2, $3, $4, 'running')", [stepId, runId, stage, ++seq]);
    const checks = await fn();
    await db.query('UPDATE run_steps SET status = $1, checks = $2, finished_at = now() WHERE id = $3', [worst(checks), JSON.stringify(checks), stepId]);
    if (countsTowardDecision) decisionInputs.push(...checks);
  }

  await step('intake', () => [pass('intake.received', 'Application received', `Received the application form and ${docs.length} document(s).`)]);
  await step('completeness', () => runCompletenessChecks(form, docs.map((d) => d.docType)));
  await step('format', () => runFormatChecks(form));

  // Stage 4: the AI reads each document. Hidden-text detection happens in code inside the AI service.
  /** @type {Partial<Record<DocType, Extraction>>} */
  const extractions = {};
  /** @type {DocumentChecks} */
  let docResults = { checks: [], nameQuestions: [] };
  await step('document_reading', async () => {
    if (!aiOn) return [aiUnavailableCheck('document_reading')];
    /** @type {Check[]} */
    const checks = [];
    for (const d of docs) {
      try {
        const { meta, ...extraction } = await ai.extract(d.buffer, d.filename, d.docType);
        await logAiCall(db, runId, 'extract', meta);
        extractions[d.docType] = extraction;
        await db.query('UPDATE documents SET is_scanned = $1, hidden_text_found = $2, extracted = $3 WHERE run_id = $4 AND doc_type = $5', [
          extraction.isScanned, extraction.hiddenText.found, JSON.stringify(extraction), runId, d.docType,
        ]);
      } catch (err) {
        await logAiCall(db, runId, 'extract', null, aiFailure(err));
        checks.push(aiUnavailableCheck('document_reading'));
      }
    }
    docResults = runDocumentChecks(form, extractions, config.confidenceThreshold);
    return dedupeById([...checks, ...docResults.checks.filter(isReadingCheck)]);
  });

  // Stage 5: rules compare the form with itself and with the documents.
  /** @type {NameQuestion[]} */
  const questions = [];
  await step('cross_checks', () => {
    const checks = [...runFormCrossChecks(form)];
    const holder = bankHolderCheck(form);
    if (holder.check) checks.push(holder.check);
    if (holder.question) questions.push(holder.question);
    checks.push(...docResults.checks.filter((c) => !isReadingCheck(c)));
    questions.push(...docResults.nameQuestions);
    return checks;
  });

  // Stage 6: only names the rules could not settle go to the AI judge; the rules interpret its verdict.
  await step('name_judgment', async () => {
    if (questions.length === 0) return [pass('ai.name_judgment', 'AI name comparison', 'Not needed: every name matched after normalisation.')];
    if (!aiOn) return [aiUnavailableCheck('name_judgment')];
    /** @type {Check[]} */
    const checks = [];
    for (const q of questions) {
      try {
        // One clean name per AI call: the legal name first, then any distinct trade name if needed.
        /** @type {Check | null} */
        let check = null;
        for (const nameA of [q.nameA, ...(q.alsoTry ?? [])]) {
          const { meta, ...judgment } = await ai.judgeNames(nameA, q.nameB, form.entityType);
          await logAiCall(db, runId, 'judge', meta);
          const attempt = nameJudgmentToCheck({ ...q, evidence: { ...q.evidence, comparedWith: nameA } }, judgment, form.entityType, config.nameMatchThreshold);
          if (!check || attempt.result === 'pass') check = attempt;
          if (attempt.result === 'pass') break;
        }
        if (check) checks.push(check);
      } catch (err) {
        await logAiCall(db, runId, 'judge', null, aiFailure(err));
        checks.push(aiUnavailableCheck('name_judgment'));
      }
    }
    return dedupeById(checks);
  });

  // Stage 7: deterministic decision. The AI never sets the status.
  const decision = decide(decisionInputs);
  await step('decision', () => [decisionCheck(decision)], false);
  await db.query(
    'UPDATE runs SET status = $1, risk = $2, summary = $3, ai_assisted = $4, needs_confirmation = $5, has_fraud_signal = $6, action_items = $7 WHERE id = $8',
    [decision.status, decision.risk, decision.summary, decision.aiAssisted, decision.needsConfirmation, decision.hasFraudSignal, JSON.stringify(decision.actionItems), runId],
  );
  if (decision.status === 'APPROVED' && !decision.needsConfirmation) {
    await db.query('UPDATE merchants SET activated_at = now() WHERE id = $1', [merchantId]);
  }

  // Stage 8: draft the message; code verifies it; a reviewer edits and sends it.
  await step(
    'merchant_message',
    async () => {
      if (decision.status === 'APPROVED') return [pass('message.none', 'Message to merchant', 'Not needed: the application was approved.')];
      const firstName = form.contactName.trim().split(/\s+/)[0] ?? '';
      /** @type {string[]} */
      const notes = [];
      /** @type {{ subject: string, body: string } | null} */
      let draft = null;
      if (!aiOn) notes.push('AI is switched off');
      for (let attempt = 1; aiOn && attempt <= 2 && !draft; attempt++) {
        try {
          const { meta, ...d } = await ai.draftMessage(firstName, decision.status, decision.actionItems);
          await logAiCall(db, runId, 'draft', meta);
          const v = verifyMessage(d, decision.actionItems, decision.status);
          if (v.ok) draft = d;
          else notes.push(`AI draft ${attempt} failed the check: ${v.problems.join('; ')}`);
        } catch (err) {
          await logAiCall(db, runId, 'draft', null, aiFailure(err));
          notes.push('AI service unavailable');
          break;
        }
      }
      const source = draft ? 'ai' : 'template';
      const final = draft ?? templateMessage(firstName, decision.status, decision.actionItems);
      await db.query(
        "INSERT INTO messages (id, run_id, subject_draft, body_draft, source, verified, verification_notes, status) VALUES ($1, $2, $3, $4, $5, true, $6, 'draft')",
        [newId(), runId, final.subject, final.body, source, JSON.stringify(notes)],
      );
      return [
        source === 'ai'
          ? pass('message.drafted', 'Message to merchant', 'Drafted by AI and passed the code check. Waiting for a reviewer to edit and send it.')
          : pass('message.template', 'Message to merchant', `Template used (${notes.join('; ') || 'no AI draft'}). Waiting for a reviewer to edit and send it.`),
      ];
    },
    false,
  );

  await db.query('UPDATE runs SET finished_at = now() WHERE id = $1', [runId]);
}
