// Pipeline stage 5: runs form cross-checks, bank holder check, and document cross-checks (used by runPipeline.js).
import { bankHolderCheck, runFormCrossChecks } from '@onboard/rules';
import { isReadingCheck } from './04_document_reading.js';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').DocumentChecks} DocumentChecks
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('@onboard/rules').NameQuestion} NameQuestion
 */

/**
 * @param {MerchantForm} form
 * @param {DocumentChecks} docResults
 * @returns {{ checks: Check[], questions: NameQuestion[] }}
 */
export function runCrossChecksStage(form, docResults) {
  /** @type {NameQuestion[]} */
  const questions = [];
  const checks = [...runFormCrossChecks(form)];
  const holder = bankHolderCheck(form);
  if (holder.check) checks.push(holder.check);
  if (holder.question) questions.push(holder.question);
  checks.push(...docResults.checks.filter((c) => !isReadingCheck(c)));
  questions.push(...docResults.nameQuestions);
  return { checks, questions };
}
