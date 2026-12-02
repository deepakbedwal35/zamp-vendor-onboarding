// Stage 9: draft the message to the vendor, check it in code, and fall back to a
// deterministic template whenever the draft cannot be trusted.
import { pass, templateMessage, verifyMessage } from '@ap/rules';
import { insertDraftMessage } from '../../repositories/messages.js';
import { insertAiCall } from '../../repositories/runs.js';
import { aiFailure } from './ai-failure.js';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').Decision} Decision
 * @typedef {import('../../types.js').AiClient} AiClient
 * @typedef {import('../../types.js').Db} Db
 */

/**
 * @param {{ db: Db, ai: AiClient }} deps
 * @param {{ runId: string, vendorName: string, invoiceNumber: string | null }} ctx
 * @param {Decision} decision
 * @param {boolean} aiOn
 * @returns {Promise<Check[]>}
 */
export async function runVendorMessageStage({ db, ai }, ctx, decision, aiOn) {
  if (decision.status === 'APPROVED' && decision.actionItems.length === 0) {
    return [pass('message.none', 'Message to vendor', 'Not needed: the invoice passed every check.')];
  }

  /** @type {string[]} */
  const notes = [];
  /** @type {{ subject: string, body: string, coveredActionIds: string[] } | null} */
  let draft = null;

  // A quarantined document must not have its text fed back into a model that then
  // writes something on our behalf.
  if (decision.quarantined) notes.push('the document was quarantined, so no AI draft was requested');
  else if (!aiOn) notes.push('AI is switched off');

  const useAi = aiOn && !decision.quarantined;
  // Two attempts: a draft that fails the code check is often fixed by retrying once.
  for (let attempt = 1; useAi && attempt <= 2 && !draft; attempt += 1) {
    try {
      const { meta, ...d } = await ai.draftMessage({
        vendorName: ctx.vendorName,
        invoiceNumber: ctx.invoiceNumber,
        status: decision.status,
        actionItems: decision.actionItems,
      });
      await insertAiCall(db, ctx.runId, 'draft', meta);
      const v = verifyMessage(d, decision.actionItems, decision.status);
      if (v.ok) draft = d;
      else notes.push(`AI draft ${attempt} failed the code check: ${v.problems.join('; ')}`);
    } catch (err) {
      await insertAiCall(db, ctx.runId, 'draft', null, aiFailure(err));
      notes.push('AI service unavailable');
      break;
    }
  }

  const source = draft ? 'ai' : 'template';
  const final = draft ?? templateMessage({
    vendorName: ctx.vendorName,
    invoiceNumber: ctx.invoiceNumber,
    status: decision.status,
    actionItems: decision.actionItems,
  });
  await insertDraftMessage(db, ctx.runId, final.subject, final.body, source, notes);

  return [
    source === 'ai'
      ? pass('message.drafted', 'Message to vendor', 'Drafted by AI and passed the code check. Waiting for a reviewer to edit and send it.')
      : pass('message.template', 'Message to vendor', `Template used (${notes.join('; ') || 'no AI draft'}). Waiting for a reviewer to edit and send it.`),
  ];
}
