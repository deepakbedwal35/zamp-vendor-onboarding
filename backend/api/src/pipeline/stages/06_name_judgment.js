// Pipeline stage 6: sends unresolved name comparisons to the AI judge and applies rule verdicts (used by runPipeline.js).
import { aiUnavailableCheck, nameJudgmentToCheck, pass } from '@onboard/rules';
import { AiUnavailableError } from '../../clients/ai.js';
import { insertAiCall } from '../../repositories/runs.js';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('@onboard/rules').NameQuestion} NameQuestion
 * @typedef {import('../../types.js').AiClient} AiClient
 * @typedef {import('../../types.js').Config} Config
 * @typedef {import('../../types.js').Db} Db
 */

/** @param {Check[]} checks */
const dedupeById = (checks) => [...new Map(checks.map((c) => [c.id, c])).values()];

/**
 * @param {unknown} err
 * @returns {string}
 */
function aiFailure(err) {
  if (err instanceof AiUnavailableError) return err.message;
  throw err;
}

/**
 * @param {{ db: Db, ai: AiClient, config: Config }} deps
 * @param {string} runId
 * @param {MerchantForm} form
 * @param {NameQuestion[]} questions
 * @param {boolean} aiOn
 * @returns {Promise<Check[]>}
 */
export async function runNameJudgmentStage({ db, ai, config }, runId, form, questions, aiOn) {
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
        await insertAiCall(db, runId, 'judge', meta);
        const attempt = nameJudgmentToCheck({ ...q, evidence: { ...q.evidence, comparedWith: nameA } }, judgment, form.entityType, config.nameMatchThreshold);
        if (!check || attempt.result === 'pass') check = attempt;
        if (attempt.result === 'pass') break;
      }
      if (check) checks.push(check);
    } catch (err) {
      await insertAiCall(db, runId, 'judge', null, aiFailure(err));
      checks.push(aiUnavailableCheck('name_judgment'));
    }
  }
  return dedupeById(checks);
}
