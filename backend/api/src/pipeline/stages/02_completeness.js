// Pipeline stage 2: checks that all required form fields and documents are present (used by runPipeline.js).
import { runCompletenessChecks } from '@onboard/rules';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('../../types.js').StoredDoc} StoredDoc
 */

/**
 * @param {MerchantForm} form
 * @param {StoredDoc[]} docs
 * @returns {Check[]}
 */
export function runCompletenessStage(form, docs) {
  return runCompletenessChecks(form, docs.map((d) => d.docType));
}
