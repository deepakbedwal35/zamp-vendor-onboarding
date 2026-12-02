// Stage 8: combine every check into one decision, and record it.
//
// Nothing is consumed from a purchase order here. A PO is only drawn down once the
// decision is final — automatically for a straight-through approval, or when a
// reviewer confirms — so an invoice sitting on hold never silently uses up budget.
import { RULES_VERSION, decide, hasLowConfidenceFields, isQuarantined, pass, warn } from '@ap/rules';
import { saveRunDecision } from '../../repositories/runs.js';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').Decision} Decision
 * @typedef {import('../../types.js').Db} Db
 */

/**
 * The decision restated as a check, so the stage timeline ends with the outcome
 * rather than the reader having to infer it.
 * @param {Decision} d
 * @returns {Check}
 */
function decisionCheck(d) {
  const label = 'Decision';
  if (d.status === 'APPROVED') return pass('decision', label, d.summary);
  if (d.status === 'HOLD') return warn('decision', label, d.summary, '');
  return { id: 'decision', label, result: 'fail', severity: 'critical', reason: d.summary };
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {Check[]} decisionInputs
 * @returns {Promise<{ decision: Decision, checks: Check[] }>}
 */
export async function runDecisionStage(db, runId, decisionInputs) {
  const decision = decide(decisionInputs, {
    quarantined: isQuarantined(decisionInputs),
    lowConfidence: hasLowConfidenceFields(decisionInputs),
  });
  await saveRunDecision(db, runId, decision, RULES_VERSION);
  return { decision, checks: [decisionCheck(decision)] };
}
