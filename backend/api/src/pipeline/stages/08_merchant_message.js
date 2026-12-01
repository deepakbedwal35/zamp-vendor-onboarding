// Pipeline stage 8: drafts and verifies the merchant message (with deterministic template fallback) (used by runPipeline.js).
import { pass, templateMessage, verifyMessage } from '@onboard/rules';
import { AiUnavailableError } from '../../clients/ai.js';
import { insertDraftMessage } from '../../repositories/messages.js';
import { insertAiCall } from '../../repositories/runs.js';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').Decision} Decision
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('../../types.js').AiClient} AiClient
 * @typedef {import('../../types.js').Db} Db
 */

/**
 * @param {unknown} err
 * @returns {string}
 */
function aiFailure(err) {
  if (err instanceof AiUnavailableError) return err.message;
  throw err;
}

/**
 * @param {{ db: Db, ai: AiClient }} deps
 * @param {string} runId
 * @param {MerchantForm} form
 * @param {Decision} decision
 * @param {boolean} aiOn
 * @returns {Promise<Check[]>}
 */
export async function runMerchantMessageStage({ db, ai }, runId, form, decision, aiOn) {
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
      await insertAiCall(db, runId, 'draft', meta);
      const v = verifyMessage(d, decision.actionItems, decision.status);
      if (v.ok) draft = d;
      else notes.push(`AI draft ${attempt} failed the check: ${v.problems.join('; ')}`);
    } catch (err) {
      await insertAiCall(db, runId, 'draft', null, aiFailure(err));
      notes.push('AI service unavailable');
      break;
    }
  }
  const source = draft ? 'ai' : 'template';
  const final = draft ?? templateMessage(firstName, decision.status, decision.actionItems);
  await insertDraftMessage(db, runId, final.subject, final.body, source, notes);
  return [
    source === 'ai'
      ? pass('message.drafted', 'Message to merchant', 'Drafted by AI and passed the code check. Waiting for a reviewer to edit and send it.')
      : pass('message.template', 'Message to merchant', `Template used (${notes.join('; ') || 'no AI draft'}). Waiting for a reviewer to edit and send it.`),
  ];
}
