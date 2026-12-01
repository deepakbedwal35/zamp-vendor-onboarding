// Deterministic decision policy combining checks into status, risk, and confirmation gate (used by pipeline).
/**
 * @typedef {import('./types.js').ActionItem} ActionItem
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').Decision} Decision
 * @typedef {import('./types.js').Risk} Risk
 * @typedef {import('./types.js').Status} Status
 */

/**
 * Combine all checks into a status, risk and confirmation gate. Pure and deterministic: no AI.
 * @param {Check[]} checks
 * @returns {Decision}
 */
export function decide(checks) {
  const notPassed = checks.filter((c) => c.result !== 'pass');
  /** @type {Status} */
  const status = checks.some((c) => c.result === 'fail' && c.severity === 'critical')
    ? 'REJECTED'
    : notPassed.length > 0
      ? 'PENDING'
      : 'APPROVED';
  const hasFraudSignal = notPassed.some((c) => c.fraudSignal);
  /** @type {Risk} */
  const risk = hasFraudSignal ? 'HIGH' : notPassed.length > 0 ? 'MEDIUM' : 'LOW';
  const aiAssisted = checks.some((c) => c.aiAssisted);
  const needsConfirmation = status === 'REJECTED' || (status === 'APPROVED' && aiAssisted);
  const actionItems = notPassed
    .filter((c) => Boolean(c.merchantAction))
    .map((c) => ({ id: c.id, text: /** @type {string} */ (c.merchantAction) }));

  return {
    status,
    risk,
    aiAssisted,
    needsConfirmation,
    hasFraudSignal,
    actionItems,
    summary: summarise(checks, status, risk, needsConfirmation),
  };
}

/**
 * One plain-English paragraph for the reviewer, built from the checks (not written by AI).
 * @param {Check[]} checks
 * @param {Status} status
 * @param {Risk} risk
 * @param {boolean} needsConfirmation
 * @returns {string}
 */
export function summarise(checks, status, risk, needsConfirmation) {
  const notPassed = checks.filter((c) => c.result !== 'pass');
  const confirm = needsConfirmation ? ' A reviewer must confirm before this takes effect.' : '';
  if (notPassed.length === 0) {
    const ai = checks.some((c) => c.aiAssisted)
      ? ' Some name comparisons relied on an AI judgment.'
      : '';
    return `All ${checks.length} checks passed. Status ${status}, risk ${risk}.${ai}${confirm}`;
  }
  const labels = notPassed.map((c) => c.label.toLowerCase()).join('; ');
  return `${notPassed.length} of ${checks.length} checks need attention: ${labels}. Status ${status}, risk ${risk}.${confirm}`;
}
