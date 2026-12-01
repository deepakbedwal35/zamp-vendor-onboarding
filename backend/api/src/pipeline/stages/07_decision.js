// Pipeline stage 7: computes deterministic decision, persists run outcome, and activates eligible merchants (used by runPipeline.js).
import { decide, pass, warn } from '@onboard/rules';
import { setMerchantActivated } from '../../repositories/merchants.js';
import { saveRunDecision } from '../../repositories/runs.js';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').Decision} Decision
 * @typedef {import('../../types.js').Db} Db
 */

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
 * @param {Db} db
 * @param {string} runId
 * @param {string} merchantId
 * @param {Check[]} decisionInputs
 * @returns {Promise<{ decision: Decision, checks: Check[] }>}
 */
export async function runDecisionStage(db, runId, merchantId, decisionInputs) {
  const decision = decide(decisionInputs);
  await saveRunDecision(db, runId, decision);
  if (decision.status === 'APPROVED' && !decision.needsConfirmation) {
    await setMerchantActivated(db, merchantId, true);
  }
  return { decision, checks: [decisionCheck(decision)] };
}
