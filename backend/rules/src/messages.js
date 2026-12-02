// Safety verifier for the AI-drafted vendor query, plus a deterministic template
// fallback. The AI may draft the wording; it never gets the last word on whether
// the wording is sent.
import { formatMinor } from './money.js';

/**
 * @typedef {import('./types.js').ActionItem} ActionItem
 * @typedef {import('./types.js').DraftMessage} DraftMessage
 * @typedef {import('./types.js').Status} Status
 * @typedef {import('./types.js').Verification} Verification
 */

/** Words that would commit the business to a payment it has not approved. */
const PROMISE_WORDS = /\b(approved|approval (is )?(granted|confirmed)|will be paid|payment (has been |is )?(released|scheduled)|guarantee[sd]?)\b/i;

/**
 * Code check on an AI-drafted vendor message.
 *
 * Three ways a draft can be wrong and must be thrown away: it leaves out something
 * the vendor has to act on, it claims to address something that was never a problem,
 * or it promises an outcome the decision does not support. Any of those and the
 * deterministic template is sent instead.
 *
 * @param {DraftMessage} draft
 * @param {ActionItem[]} actionItems
 * @param {Status} status
 * @returns {Verification}
 */
export function verifyMessage(draft, actionItems, status) {
  /** @type {string[]} */
  const problems = [];
  const expected = new Set(actionItems.map((a) => a.id));
  const covered = new Set(draft.coveredActionIds);
  const missing = [...expected].filter((id) => !covered.has(id));
  const extra = [...covered].filter((id) => !expected.has(id));
  if (missing.length) problems.push(`does not cover: ${missing.join(', ')}`);
  if (extra.length) problems.push(`claims to cover unknown items: ${extra.join(', ')}`);
  if (status !== 'APPROVED' && (PROMISE_WORDS.test(draft.body) || PROMISE_WORDS.test(draft.subject))) {
    problems.push('promises payment or approval the decision does not support');
  }
  // A long digit run is almost always a bank account or tax id that should not be
  // restated in an outbound email.
  if (/\d{7,}/.test(draft.body) || /\d{7,}/.test(draft.subject)) {
    problems.push('contains a long number (possible bank account or tax id)');
  }
  if (draft.body.length < 200) problems.push('body is shorter than 200 characters');
  if (draft.body.length > 1500) problems.push('body is longer than 1500 characters');
  return { ok: problems.length === 0, problems };
}

/**
 * Deterministic fallback message, used when the AI is unavailable, the document was
 * quarantined, or the draft failed verification.
 * @param {Object} input
 * @param {string} input.vendorName
 * @param {string | null} input.invoiceNumber
 * @param {Status} input.status
 * @param {ActionItem[]} input.actionItems
 * @returns {{ subject: string, body: string }}
 */
export function templateMessage({ vendorName, invoiceNumber, status, actionItems }) {
  const who = vendorName.trim() || 'there';
  const ref = invoiceNumber ? ` ${invoiceNumber}` : '';
  const list = actionItems.map((a, i) => `${i + 1}. ${a.text}`).join('\n');

  if (status === 'REJECTED') {
    return {
      subject: `We cannot process invoice${ref}`,
      body:
        `Dear ${who},\n\nThank you for sending invoice${ref}. We are not able to process it in its current form.\n\n` +
        (list ? `What needs to happen:\n${list}\n\n` : '') +
        'If you think this is a mistake, reply to this message and our accounts payable team will look at it again.\n\nAccounts Payable',
    };
  }
  if (status === 'HOLD') {
    return {
      subject: `A question about invoice${ref}`,
      body:
        `Dear ${who},\n\nThank you for sending invoice${ref}. Before we can process it for payment we need to clear up the following:\n\n` +
        `${list || 'Our accounts payable team is reviewing it and will be in touch shortly.'}\n\n` +
        'Once we have this, the invoice will continue through our normal payment process. If anything is unclear, reply to this message and we will help.\n\nAccounts Payable',
    };
  }
  return {
    subject: `Invoice${ref} received`,
    body:
      `Dear ${who},\n\nThank you for sending invoice${ref}. It has passed our checks and has gone into our normal payment process according to the agreed terms.\n\n` +
      'No action is needed from you. If anything changes, we will be in touch.\n\nAccounts Payable',
  };
}

/**
 * A one-line, human-readable statement of what was decided and why, for the AP
 * reviewer's own records. Built from the decision, never from model output.
 * @param {Object} input
 * @param {string | null} input.invoiceNumber
 * @param {string} input.vendorName
 * @param {number | null} input.totalMinor
 * @param {string | null} input.currency
 * @param {string | null} input.poNumber
 * @param {Status} input.status
 * @returns {string}
 */
export function decisionLine({ invoiceNumber, vendorName, totalMinor, currency, poNumber, status }) {
  const parts = [
    `Invoice ${invoiceNumber ?? '(no number)'}`,
    `from ${vendorName}`,
    `for ${formatMinor(totalMinor, currency)}`,
    poNumber ? `against PO ${poNumber}` : 'with no matched PO',
    `-> ${status}`,
  ];
  return parts.join(' ');
}
