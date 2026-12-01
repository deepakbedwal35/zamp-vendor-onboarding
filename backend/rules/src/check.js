// Check result constructors: pass, fail, warn (used by all rule modules and pipeline).
/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').Severity} Severity
 * @typedef {Pick<Check, 'evidence' | 'fraudSignal' | 'aiAssisted'>} Extra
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
 * @param {string} id
 * @param {string} label
 * @param {Exclude<Severity, 'info'>} severity
 * @param {string} reason
 * @param {string} merchantAction
 * @param {Extra} [extra]
 * @returns {Check}
 */
export function fail(id, label, severity, reason, merchantAction, extra = {}) {
  return { id, label, result: 'fail', severity, reason, merchantAction, ...extra };
}

/**
 * @param {string} id
 * @param {string} label
 * @param {string} reason
 * @param {string} merchantAction
 * @param {Extra} [extra]
 * @returns {Check}
 */
export function warn(id, label, reason, merchantAction, extra = {}) {
  return { id, label, result: 'warn', severity: 'fixable', reason, merchantAction, ...extra };
}
