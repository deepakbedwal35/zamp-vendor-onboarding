// Check result constructors: pass, fail, warn (used by all rule modules and the pipeline).
/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').Severity} Severity
 * @typedef {Pick<Check, 'evidence' | 'fraudSignal' | 'aiAssisted' | 'aiDecided' | 'counterfactual'>} Extra
 */

/**
 * @param {string} id
 * @param {string} label
 * @param {string} reason
 * @param {Extra} [extra]
 * @returns {Check}
 */
export function pass(id, label, reason, extra = {}) {
  return { id, label, result: 'pass', severity: 'info', reason, ...extra };
}

/**
 * A blocking problem. 'critical' forces REJECTED; 'fixable' holds the invoice for a human.
 * @param {string} id
 * @param {string} label
 * @param {Exclude<Severity, 'info'>} severity
 * @param {string} reason
 * @param {string} action
 * @param {Extra} [extra]
 * @returns {Check}
 */
export function fail(id, label, severity, reason, action, extra = {}) {
  return { id, label, result: 'fail', severity, reason, action, ...extra };
}

/**
 * Something a human should look at, but not itself a reason to reject.
 * @param {string} id
 * @param {string} label
 * @param {string} reason
 * @param {string} action
 * @param {Extra} [extra]
 * @returns {Check}
 */
export function warn(id, label, reason, action, extra = {}) {
  return { id, label, result: 'warn', severity: 'fixable', reason, action, ...extra };
}

/**
 * A check that could not be run because what it depends on is missing or unreadable.
 * Recorded explicitly so the audit trail never has a silent gap.
 * @param {string} id
 * @param {string} label
 * @param {string} reason
 * @param {string} action
 * @param {Extra} [extra]
 * @returns {Check}
 */
export function skipped(id, label, reason, action, extra = {}) {
  return { id, label, result: 'warn', severity: 'fixable', reason: `Not checked: ${reason}`, action, ...extra };
}
