// Stage 5: ask the AI judge about vendor names that normalisation could not settle,
// then let the rules decide what each verdict means.
import { aiUnavailableCheck, nameJudgmentToCheck, pass } from '@ap/rules';
import { insertAiCall } from '../../repositories/runs.js';
import { aiFailure, dedupeById } from './ai-failure.js';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').NameQuestion} NameQuestion
 * @typedef {import('../../types.js').AiClient} AiClient
 * @typedef {import('../../types.js').Config} Config
 * @typedef {import('../../types.js').Db} Db
 */

/**
 * @param {{ db: Db, ai: AiClient, config: Config }} deps
 * @param {string} runId
 * @param {NameQuestion[]} questions
 * @param {boolean} aiOn
 * @returns {Promise<Check[]>}
 */
export async function runNameJudgmentStage({ db, ai, config }, runId, questions, aiOn) {
  if (questions.length === 0) {
    return [pass('ai.name_judgment', 'AI name comparison', 'Not needed: the vendor name matched after normalisation, in code.')];
  }
  if (!aiOn) return [aiUnavailableCheck('name_judgment', 'AI is switched off')];

  /** @type {Check[]} */
  const checks = [];
  for (const q of questions) {
    try {
      const { meta, ...judgment } = await ai.judgeNames(q.nameA, q.nameB, q.alsoTry ?? []);
      await insertAiCall(db, runId, 'judge', meta);
      checks.push(nameJudgmentToCheck(q, judgment, config.nameMatchThreshold));
    } catch (err) {
      await insertAiCall(db, runId, 'judge', null, aiFailure(err));
      checks.push(aiUnavailableCheck('name_judgment'));
    }
  }
  return dedupeById(checks);
}
