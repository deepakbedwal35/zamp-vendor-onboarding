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
  type Check,
  type Decision,
  type DocType,
  type DocumentChecks,
  type Extraction,
  type MerchantForm,
  type NameQuestion,
} from '@onboard/rules';
import { AiUnavailableError, type AiClient, type AiMeta } from '../ai/client';
import type { Config } from '../config';
import { isAiEnabled, newId, type Db } from '../db/database';
import { getFile } from '../storage';

export interface StoredDoc {
  docType: DocType;
  filename: string;
  buffer: Buffer;
}

export interface PipelineDeps {
  db: Db;
  ai: AiClient;
  config: Config;
}

export const STAGES = [
  'intake',
  'completeness',
  'format',
  'document_reading',
  'cross_checks',
  'name_judgment',
  'decision',
  'merchant_message',
] as const;
export type Stage = (typeof STAGES)[number];

/** Checks produced while reading a document (type, hidden text, readability) belong to stage 4. */
const isReadingCheck = (c: Check) =>
  c.id.startsWith('x.doc_type.') || c.id.startsWith('fraud.hidden_text.') || c.id.startsWith('x.extraction_confidence.');

const worst = (checks: Check[]): 'pass' | 'warn' | 'fail' =>
  checks.some((c) => c.result === 'fail') ? 'fail' : checks.some((c) => c.result === 'warn') ? 'warn' : 'pass';

const dedupeById = (checks: Check[]) => [...new Map(checks.map((c) => [c.id, c])).values()];

async function logAiCall(db: Db, runId: string, task: 'extract' | 'judge' | 'draft', meta: AiMeta | null, error?: string): Promise<void> {
  await db.query(
    'INSERT INTO ai_calls (id, run_id, task, model, prompt_version, latency_ms, input_tokens, output_tokens, ok, error) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
    [newId(), runId, task, meta?.model ?? null, meta?.promptVersion ?? null, meta?.latencyMs ?? null, meta?.inputTokens ?? null, meta?.outputTokens ?? null, meta !== null, error ?? null],
  );
}

/** Only an AI outage becomes "AI unavailable → manual review". Anything else is a bug: rethrow it so the queue retries. */
function aiFailure(err: unknown): string {
  if (err instanceof AiUnavailableError) return err.message;
  throw err;
}

function decisionCheck(d: Decision): Check {
  const label = 'Decision';
  if (d.status === 'APPROVED') return pass('decision', label, d.summary);
  if (d.status === 'PENDING') return warn('decision', label, d.summary, '');
  return { id: 'decision', label, result: 'fail', severity: 'critical', reason: d.summary };
}

/** Everything a worker needs is in the database, so any worker on any machine can run any job. */
async function loadRun(db: Db, runId: string): Promise<{ merchantId: string; form: MerchantForm; docs: StoredDoc[] }> {
  const run = await db.one<{ merchant_id: string; submission_snapshot: MerchantForm }>('SELECT merchant_id, submission_snapshot FROM runs WHERE id = $1', [runId]);
  if (!run) throw new Error(`run ${runId} not found`);
  const rows = await db.query<{ doc_type: DocType; filename: string; sha256: string }>(
    'SELECT doc_type, filename, sha256 FROM documents WHERE run_id = $1 ORDER BY doc_type',
    [runId],
  );
  const docs: StoredDoc[] = [];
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
 */
export async function runPipeline(deps: PipelineDeps, runId: string): Promise<void> {
  const { db, ai, config } = deps;
  const { merchantId, form, docs } = await loadRun(db, runId);
  await db.tx(async (t) => {
    await t.query('DELETE FROM run_steps WHERE run_id = $1', [runId]);
    await t.query("DELETE FROM messages WHERE run_id = $1 AND status = 'draft'", [runId]);
    await t.query("UPDATE runs SET status = 'running', finished_at = NULL WHERE id = $1", [runId]);
  });
  const aiOn = await isAiEnabled(db);
  const decisionInputs: Check[] = [];
  let seq = 0;

  async function step(stage: Stage, fn: () => Check[] | Promise<Check[]>, countsTowardDecision = true): Promise<void> {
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
  const extractions: Partial<Record<DocType, Extraction>> = {};
  let docResults: DocumentChecks = { checks: [], nameQuestions: [] };
  await step('document_reading', async () => {
    if (!aiOn) return [aiUnavailableCheck('document_reading')];
    const checks: Check[] = [];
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
  const questions: NameQuestion[] = [];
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
    const checks: Check[] = [];
    for (const q of questions) {
      try {
        // One clean name per AI call: the legal name first, then any distinct trade name if needed.
        let check: Check | null = null;
        for (const nameA of [q.nameA, ...(q.alsoTry ?? [])]) {
          const { meta, ...judgment } = await ai.judgeNames(nameA, q.nameB, form.entityType);
          await logAiCall(db, runId, 'judge', meta);
          const attempt = nameJudgmentToCheck({ ...q, evidence: { ...q.evidence, comparedWith: nameA } }, judgment, form.entityType, config.nameMatchThreshold);
          if (!check || attempt.result === 'pass') check = attempt;
          if (attempt.result === 'pass') break;
        }
        checks.push(check!);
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
      const notes: string[] = [];
      let draft: { subject: string; body: string } | null = null;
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
