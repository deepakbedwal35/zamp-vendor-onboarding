import type { ActionItem } from './decision';
import type { Status } from './types';

export interface DraftMessage {
  subject: string;
  body: string;
  coveredActionIds: string[];
}

export interface Verification {
  ok: boolean;
  problems: string[];
}

const PROMISE_WORDS = /\b(approved|approval (is )?(granted|confirmed)|guarantee[sd]?|activated)\b/i;

/** Code check on an AI-drafted message (spec §12). The AI never gets the last word. */
export function verifyMessage(draft: DraftMessage, actionItems: ActionItem[], status: Status): Verification {
  const problems: string[] = [];
  const expected = new Set(actionItems.map((a) => a.id));
  const covered = new Set(draft.coveredActionIds);
  const missing = [...expected].filter((id) => !covered.has(id));
  const extra = [...covered].filter((id) => !expected.has(id));
  if (missing.length) problems.push(`does not cover: ${missing.join(', ')}`);
  if (extra.length) problems.push(`claims to cover unknown items: ${extra.join(', ')}`);
  if (status !== 'APPROVED' && (PROMISE_WORDS.test(draft.body) || PROMISE_WORDS.test(draft.subject))) {
    problems.push('promises approval or activation');
  }
  if (/\d{6,}/.test(draft.body) || /\d{6,}/.test(draft.subject)) problems.push('contains a long number (possible account or ID)');
  if (draft.body.length < 300) problems.push('body is shorter than 300 characters');
  if (draft.body.length > 1500) problems.push('body is longer than 1500 characters');
  return { ok: problems.length === 0, problems };
}

/** Deterministic fallback message, used when the AI is unavailable or its draft fails verification. */
export function templateMessage(firstName: string, status: Status, actionItems: ActionItem[]): { subject: string; body: string } {
  const name = firstName.trim() || 'there';
  const list = actionItems.map((a, i) => `${i + 1}. ${a.text}`).join('\n');
  if (status === 'REJECTED') {
    return {
      subject: 'Your Payvora application',
      body:
        `Dear ${name},\n\nThank you for your interest in Payvora. After reviewing your application, we are unable to continue with it in its current form.\n\n` +
        (list ? `What you can do:\n${list}\n\n` : '') +
        'If you believe this is a mistake, reply to this message and our onboarding team will look at it again.\n\nPayvora Onboarding Team',
    };
  }
  return {
    subject: 'A few things we need to complete your Payvora application',
    body:
      `Dear ${name},\n\nThank you for applying to Payvora. Before we can continue with your application, we need the following from you:\n\n${list || 'Our team is reviewing your application and will contact you shortly.'}\n\n` +
      'Once you have made these changes, please resubmit your application from your Payvora account. If anything is unclear, reply to this message and we will help.\n\nPayvora Onboarding Team',
  };
}
