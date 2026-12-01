// Pure helpers for the screens; tested in lib.test.js.

/**
 * @typedef {import('./types.js').CheckResult} CheckResult
 * @typedef {import('./types.js').MerchantRun} MerchantRun
 * @typedef {import('./types.js').MerchantState} MerchantState
 * @typedef {import('./types.js').ReviewRun} ReviewRun
 * @typedef {import('./types.js').RunStatus} RunStatus
 * @typedef {import('./types.js').StepStatus} StepStatus
 * @typedef {'good' | 'warn' | 'bad' | 'neutral' | 'busy'} Tone
 * @typedef {{ text: string, tone: Tone }} BadgeInfo
 */

/** @type {Record<MerchantState, BadgeInfo>} */
const STATE_BADGE = {
  checking: { text: 'Checking', tone: 'busy' },
  approved: { text: 'Approved', tone: 'good' },
  confirming: { text: 'Almost there', tone: 'neutral' },
  action_needed: { text: 'Action needed', tone: 'warn' },
  under_review: { text: 'Under review', tone: 'neutral' },
  rejected: { text: 'Not approved', tone: 'bad' },
};
/**
 * @param {MerchantState} state
 * @returns {BadgeInfo}
 */
export const stateBadge = (state) => STATE_BADGE[state];

/** @type {Record<RunStatus, BadgeInfo>} */
const STATUS_BADGE = {
  running: { text: 'Running', tone: 'busy' },
  APPROVED: { text: 'Approved', tone: 'good' },
  PENDING: { text: 'Pending', tone: 'warn' },
  REJECTED: { text: 'Rejected', tone: 'bad' },
  error: { text: 'Error: needs a person', tone: 'bad' },
};
/**
 * @param {RunStatus} status
 * @returns {BadgeInfo}
 */
export const statusBadge = (status) => STATUS_BADGE[status];

/** @type {Record<StepStatus, BadgeInfo>} */
const RESULT_BADGE = {
  pass: { text: 'Passed', tone: 'good' },
  warn: { text: 'Warning', tone: 'warn' },
  fail: { text: 'Failed', tone: 'bad' },
  running: { text: 'Running', tone: 'busy' },
};
/**
 * @param {CheckResult | StepStatus} result
 * @returns {BadgeInfo}
 */
export const resultBadge = (result) => RESULT_BADGE[result];

/**
 * Merchant polling: 1 s while checking, 5 s while a person is looking, otherwise stop.
 * @param {MerchantState | undefined} state
 * @returns {number | false}
 */
export function merchantPollMs(state) {
  if (state === 'checking') return 1000;
  if (state === 'confirming' || state === 'under_review') return 5000;
  return false;
}

/**
 * @param {Pick<MerchantRun, 'canResubmit' | 'state'>} run
 * @returns {boolean}
 */
export const canResubmit = (run) =>
  run.canResubmit && run.state !== 'checking';

/**
 * @param {Pick<ReviewRun, 'needsConfirmation' | 'confirmedAt' | 'override'>} run
 * @returns {boolean}
 */
export const canConfirm = (run) =>
  run.needsConfirmation && !run.confirmedAt && !run.override;

/**
 * @param {Pick<ReviewRun, 'status'>} run
 * @returns {boolean}
 */
export const canOverride = (run) => run.status !== 'running';

export const STAGES = Object.freeze([
  ['intake', 'Intake'],
  ['completeness', 'Completeness'],
  ['format', 'Format checks'],
  ['document_reading', 'Document reading'],
  ['cross_checks', 'Cross-checks'],
  ['name_judgment', 'Name judgment'],
  ['decision', 'Decision'],
  ['merchant_message', 'Merchant message'],
]);

export const DOC_LABEL = Object.freeze({ tax_certificate: 'GST certificate', bank_proof: 'Bank proof' });

/**
 * @param {string | null | undefined} iso
 * @returns {string}
 */
export function formatTime(iso) {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * Seconds between two times, e.g. "0.6 s"; a step still running counts up to `now`.
 * @param {string | null} start
 * @param {string | null} end
 * @param {number} now
 * @returns {string}
 */
export function duration(start, end, now) {
  if (!start) return '';
  const ms = (end ? Date.parse(end) : now) - Date.parse(start);
  return `${Math.max(0, ms / 1000).toFixed(1)} s`;
}

/**
 * "3 passed, 1 failed" for a stage's checks.
 * @param {string[]} results
 * @returns {string}
 */
export function checkCounts(results) {
  /** @param {string} r */
  const n = (r) => results.filter((x) => x === r).length;
  return [
    [n('pass'), 'passed'],
    [n('warn'), n('warn') === 1 ? 'warning' : 'warnings'],
    [n('fail'), 'failed'],
  ]
    .filter(([count]) => count)
    .map(([count, word]) => `${count} ${word}`)
    .join(', ');
}

/**
 * The stage a running run is on: the step marked running, else the next one to start.
 * @param {Array<{ stage: string, status: string }>} steps
 * @returns {{ index: number, label: string }}
 */
export function currentStage(steps) {
  const running = steps.findIndex((s) => s.status === 'running');
  const stage = running >= 0 ? steps[running].stage : STAGES[Math.min(steps.length, STAGES.length - 1)][0];
  const index = STAGES.findIndex(([s]) => s === stage);
  return { index: index + 1, label: STAGES[index]?.[1] ?? stage };
}

/**
 * @param {number} ratio
 * @returns {string}
 */
export const percent = (ratio) => `${Math.round(ratio * 100)}%`;
