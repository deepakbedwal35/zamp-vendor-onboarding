// The deterministic decision policy: checks in, a status and a reason out.
// Pure and total — no AI, no I/O, no randomness — so the same invoice always
// produces the same decision, and a past decision can be replayed and diffed.
import { STATUSES } from './types.js';

/**
 * @typedef {import('./types.js').ActionItem} ActionItem
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').Counterfactual} Counterfactual
 * @typedef {import('./types.js').Decision} Decision
 * @typedef {import('./types.js').Risk} Risk
 * @typedef {import('./types.js').Status} Status
 */

/**
 * Combine every check into a status, a risk level and a confirmation gate.
 *
 * The policy, in order:
 *   1. A quarantined document is never approved, whatever else passed.
 *   2. Any critical failure -> REJECTED.
 *   3. Any remaining non-pass -> HOLD, for a person to decide.
 *   4. Otherwise APPROVED.
 *
 * A human must confirm every rejection, and every approval whose outcome an AI
 * actually settled. Reading the PDF with a model is the premise of the whole
 * process, not a risk in itself, so extraction alone does not require a person:
 * what does is a model *verdict* being load-bearing, a field read below the trusted
 * confidence threshold, or a quarantined document.
 *
 * @param {Check[]} checks
 * @param {{ lowConfidence?: boolean, quarantined?: boolean }} [flags]
 * @returns {Decision}
 */
export function decide(checks, flags = {}) {
  const notPassed = checks.filter((c) => c.result !== 'pass');
  const quarantined = Boolean(flags.quarantined);
  const hasCritical = checks.some((c) => c.result === 'fail' && c.severity === 'critical');

  /** @type {Status} */
  const status = hasCritical
    ? 'REJECTED'
    : notPassed.length > 0 || quarantined || flags.lowConfidence
      ? 'HOLD'
      : 'APPROVED';

  const hasFraudSignal = notPassed.some((c) => c.fraudSignal);
  /** @type {Risk} */
  const risk = hasFraudSignal || quarantined ? 'HIGH' : notPassed.length > 0 ? 'MEDIUM' : 'LOW';

  const aiAssisted = checks.some((c) => c.aiAssisted);
  const aiDecided = checks.some((c) => c.aiDecided);
  const needsConfirmation =
    status === 'REJECTED'
    || quarantined
    || (status === 'APPROVED' && (aiDecided || Boolean(flags.lowConfidence)));

  const actionItems = notPassed
    .filter((c) => Boolean(c.action))
    .map((c) => ({ id: c.id, text: /** @type {string} */ (c.action) }));

  return {
    status,
    risk,
    aiAssisted,
    needsConfirmation,
    hasFraudSignal,
    quarantined,
    actionItems,
    counterfactuals: collectCounterfactuals(checks),
    summary: summarise(checks, { status, risk, needsConfirmation, quarantined }),
  };
}

/**
 * Every "what would have to change" line attached to a failing check, deduplicated.
 * These come from the rules' own arithmetic, so each one is literally true: acting on
 * it would flip that check.
 * @param {Check[]} checks
 * @returns {Counterfactual[]}
 */
export function collectCounterfactuals(checks) {
  /** @type {Map<string, Counterfactual>} */
  const byText = new Map();
  for (const c of checks) {
    if (c.result === 'pass' || !c.counterfactual) continue;
    if (!byText.has(c.counterfactual.text)) byText.set(c.counterfactual.text, c.counterfactual);
  }
  return [...byText.values()];
}

/**
 * One plain-English paragraph for the reviewer, built from the checks themselves.
 * Deliberately not written by the AI: the summary of a decision must be derived
 * from the decision, or it can describe something that did not happen.
 * @param {Check[]} checks
 * @param {{ status: Status, risk: Risk, needsConfirmation: boolean, quarantined?: boolean }} ctx
 * @returns {string}
 */
export function summarise(checks, { status, risk, needsConfirmation, quarantined }) {
  const notPassed = checks.filter((c) => c.result !== 'pass');
  const confirm = needsConfirmation ? ' A reviewer must confirm before this takes effect.' : '';
  const quarantineNote = quarantined
    ? ' The document was quarantined for carrying hidden instructions, so nothing read from it by the model was used.'
    : '';
  if (notPassed.length === 0) {
    const ai = checks.some((c) => c.aiDecided)
      ? ' One or more checks were settled by an AI judgment, so a reviewer must confirm.'
      : checks.some((c) => c.aiAssisted)
        ? ' Values were read by the extraction model and verified against the rules.'
        : '';
    return `All ${checks.length} checks passed. Status ${status}, risk ${risk}.${ai}${quarantineNote}${confirm}`;
  }
  const failures = notPassed.filter((c) => c.result === 'fail');
  const warnings = notPassed.filter((c) => c.result === 'warn');
  const parts = [];
  if (failures.length) parts.push(`${failures.length} failed (${failures.map((c) => c.label.toLowerCase()).join('; ')})`);
  if (warnings.length) parts.push(`${warnings.length} need a look (${warnings.map((c) => c.label.toLowerCase()).join('; ')})`);
  return `Of ${checks.length} checks, ${parts.join(' and ')}. Status ${status}, risk ${risk}.${quarantineNote}${confirm}`;
}

/**
 * Compare two decisions over the same invoice, for the replay view: re-running an
 * old invoice against today's rules and showing exactly what moved.
 * @param {Decision} before
 * @param {Decision} after
 * @returns {{ changed: boolean, statusChange: string | null, riskChange: string | null }}
 */
export function diffDecisions(before, after) {
  const statusChange = before.status === after.status ? null : `${before.status} -> ${after.status}`;
  const riskChange = before.risk === after.risk ? null : `${before.risk} -> ${after.risk}`;
  return { changed: Boolean(statusChange || riskChange), statusChange, riskChange };
}

/**
 * A reviewer may only override to a real status.
 * @param {string} status
 * @returns {boolean}
 */
export function isValidStatus(status) {
  return STATUSES.includes(/** @type {Status} */ (status));
}
