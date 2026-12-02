// Pure helpers for the screens; tested in lib.test.js.

/**
 * @typedef {import('./types.js').CheckResult} CheckResult
 * @typedef {import('./types.js').RunStatus} RunStatus
 * @typedef {import('./types.js').StepStatus} StepStatus
 * @typedef {import('./types.js').VendorState} VendorState
 * @typedef {'good' | 'warn' | 'bad' | 'neutral' | 'busy'} Tone
 * @typedef {{ text: string, tone: Tone }} BadgeInfo
 */

/** @type {Record<RunStatus, BadgeInfo>} */
const STATUS_BADGE = {
  running: { text: 'Checking', tone: 'busy' },
  APPROVED: { text: 'Approved', tone: 'good' },
  HOLD: { text: 'On hold', tone: 'warn' },
  REJECTED: { text: 'Rejected', tone: 'bad' },
  error: { text: 'Error: needs a person', tone: 'bad' },
};

/**
 * @param {RunStatus} status
 * @returns {BadgeInfo}
 */
export const statusBadge = (status) => STATUS_BADGE[status] ?? { text: status, tone: 'neutral' };

/** @type {Record<VendorState, BadgeInfo>} */
const STATE_BADGE = {
  checking: { text: 'Checking', tone: 'busy' },
  accepted: { text: 'Accepted', tone: 'good' },
  confirming: { text: 'Almost there', tone: 'neutral' },
  action_needed: { text: 'Action needed', tone: 'warn' },
  under_review: { text: 'Under review', tone: 'neutral' },
  rejected: { text: 'Not accepted', tone: 'bad' },
};

/**
 * @param {VendorState} state
 * @returns {BadgeInfo}
 */
export const stateBadge = (state) => STATE_BADGE[state] ?? { text: state, tone: 'neutral' };

/** @type {Record<StepStatus, BadgeInfo>} */
const RESULT_BADGE = {
  pass: { text: 'Passed', tone: 'good' },
  warn: { text: 'Needs a look', tone: 'warn' },
  fail: { text: 'Failed', tone: 'bad' },
  running: { text: 'Running', tone: 'busy' },
};

/**
 * @param {CheckResult | StepStatus} result
 * @returns {BadgeInfo}
 */
export const resultBadge = (result) => RESULT_BADGE[result] ?? { text: result, tone: 'neutral' };

/** @type {Record<string, BadgeInfo>} */
const RISK_BADGE = {
  LOW: { text: 'Low risk', tone: 'good' },
  MEDIUM: { text: 'Medium risk', tone: 'warn' },
  HIGH: { text: 'High risk', tone: 'bad' },
};

/**
 * @param {string | null} risk
 * @returns {BadgeInfo | null}
 */
export const riskBadge = (risk) => (risk ? RISK_BADGE[risk] ?? null : null);

/** How the purchase order was found, in words a reviewer can act on. */
export const MATCH_BASIS = Object.freeze({
  po_reference: 'Matched on the PO number printed on the invoice',
  vendor_and_amount: 'Matched on vendor and amount, with no PO number quoted',
  ambiguous: 'More than one purchase order fits, and none is clearly best',
  none: 'No purchase order fits this invoice',
});

/** The nine stages, in order, with the labels the API also uses. */
export const STAGES = Object.freeze([
  ['intake', 'Intake'],
  ['extraction', 'Reading the PDF'],
  ['integrity', 'Do the numbers add up'],
  ['vendor', 'Vendor checks'],
  ['name_judgment', 'AI name comparison'],
  ['matching', 'Purchase order match'],
  ['duplicates', 'Duplicate detection'],
  ['decision', 'Decision'],
  ['vendor_message', 'Message to vendor'],
]);

/**
 * Polling: once a second while the pipeline is running, every five seconds while a
 * person is expected to act, and not at all once nothing more will change.
 * @param {RunStatus | VendorState | undefined} state
 * @returns {number | false}
 */
export function pollMs(state) {
  if (state === 'running' || state === 'checking') return 1000;
  if (state === 'confirming' || state === 'under_review') return 5000;
  return false;
}

/**
 * @param {{ needsConfirmation: boolean, confirmedAt: string | null, override: unknown }} run
 * @returns {boolean}
 */
export const canConfirm = (run) => run.needsConfirmation && !run.confirmedAt && !run.override;

/**
 * @param {{ status: RunStatus }} run
 * @returns {boolean}
 */
export const canOverride = (run) => run.status !== 'running';

/**
 * @param {string | null | undefined} iso
 * @returns {string}
 */
export function formatTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

/**
 * @param {string | null | undefined} iso - yyyy-mm-dd
 * @returns {string}
 */
export function formatDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

/**
 * Seconds between two times, e.g. "0.6 s". A step still running counts up to `now`.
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
    [n('warn'), n('warn') === 1 ? 'needs a look' : 'need a look'],
    [n('fail'), 'failed'],
  ]
    .filter(([count]) => count)
    .map(([count, word]) => `${count} ${word}`)
    .join(', ');
}

/**
 * The stage a running pipeline is on: the step marked running, else the next to start.
 * @param {Array<{ stage: string, status: string }>} steps
 * @returns {{ index: number, total: number, label: string }}
 */
export function currentStage(steps) {
  const running = steps.findIndex((s) => s.status === 'running');
  const stage = running >= 0
    ? steps[running].stage
    : STAGES[Math.min(steps.length, STAGES.length - 1)][0];
  const index = STAGES.findIndex(([s]) => s === stage);
  return { index: index + 1, total: STAGES.length, label: STAGES[index]?.[1] ?? stage };
}

/**
 * @param {number} ratio
 * @returns {string}
 */
export const percent = (ratio) => `${Math.round(ratio * 100)}%`;

/**
 * A confidence as a percentage, plus whether it cleared the bar to approve on.
 * @param {number | undefined} confidence
 * @param {number} [trusted]
 * @returns {{ text: string, tone: Tone } | null}
 */
export function confidenceBadge(confidence, trusted = 0.8) {
  if (confidence === undefined || confidence === null) return null;
  if (confidence === 0) return { text: 'not read', tone: 'bad' };
  return {
    text: `${Math.round(confidence * 100)}% sure`,
    tone: confidence >= trusted ? 'neutral' : 'warn',
  };
}

/** Field keys, in the order a person reads an invoice. */
export const INVOICE_FIELD_ORDER = Object.freeze([
  ['invoiceNumber', 'Invoice number'],
  ['invoiceDate', 'Invoice date'],
  ['dueDate', 'Due date'],
  ['vendorName', 'Vendor'],
  ['vendorTaxId', 'Vendor tax id'],
  ['poReference', 'PO reference'],
  ['currency', 'Currency'],
  ['subtotalMinor', 'Subtotal'],
  ['taxMinor', 'Tax'],
  ['totalMinor', 'Total'],
  ['bankAccountLast4', 'Account ending'],
]);

/**
 * The displayed value for one invoice field, using the pre-formatted amounts the API
 * sends so the browser never re-does money arithmetic.
 * @param {Record<string, any> | null} invoice
 * @param {string} key
 * @returns {string}
 */
export function fieldValue(invoice, key) {
  if (!invoice) return '—';
  if (key === 'totalMinor') return invoice.totalFormatted ?? '—';
  if (key === 'subtotalMinor') return invoice.subtotalFormatted ?? '—';
  if (key === 'taxMinor') return invoice.taxFormatted ?? '—';
  if (key === 'invoiceDate' || key === 'dueDate') return formatDate(invoice[key]);
  return invoice[key] ?? '—';
}
