// Pipeline stage 1: records application receipt and document count (used by runPipeline.js).
import { pass } from '@onboard/rules';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('../../types.js').StoredDoc} StoredDoc
 */

/**
 * @param {StoredDoc[]} docs
 * @returns {Check[]}
 */
export function runIntakeStage(docs) {
  return [pass('intake.received', 'Application received', `Received the application form and ${docs.length} document(s).`)];
}
