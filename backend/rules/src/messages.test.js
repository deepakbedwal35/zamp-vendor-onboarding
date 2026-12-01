// Unit tests for verifyMessage() and templateMessage() (run by Vitest).
import { describe, expect, it } from 'vitest';
import { templateMessage, verifyMessage } from './messages.js';

const items = [
  { id: 'x.doc_gstin', text: 'Please confirm the correct GSTIN and upload the matching certificate.' },
  { id: 'x.extraction_confidence.bank_proof', text: 'Please upload a clearer copy of your bank proof.' },
];
const goodBody =
  'Dear Priya,\n\nThank you for applying to Payvora. To continue, we need two things from you. First, please confirm the correct GSTIN and upload the certificate that matches it. Second, please upload a clearer copy of your bank proof so we can read it.\n\nOnce done, resubmit from your account and we will take it from there.\n\nPayvora Onboarding Team';

describe('verifyMessage: code checks every AI-drafted message', () => {
  it('accepts a message that covers every item and promises nothing', () => {
    const v = verifyMessage({ subject: 'Next steps', body: goodBody, coveredActionIds: items.map((i) => i.id) }, items, 'PENDING');
    expect(v).toEqual({ ok: true, problems: [] });
  });

  it('rejects a draft that skips an action item', () => {
    const v = verifyMessage({ subject: 'Next steps', body: goodBody, coveredActionIds: ['x.doc_gstin'] }, items, 'PENDING');
    expect(v.ok).toBe(false);
    expect(v.problems[0]).toContain('x.extraction_confidence.bank_proof');
  });

  it('rejects a draft that promises approval on a PENDING case (unsafe output)', () => {
    const body = goodBody.replace('Thank you', 'Your account is approved. Thank you');
    const v = verifyMessage({ subject: 'Next steps', body, coveredActionIds: items.map((i) => i.id) }, items, 'PENDING');
    expect(v.problems).toContain('promises approval or activation');
  });

  it('rejects a draft that leaks a long number', () => {
    const body = goodBody.replace('your bank proof', 'your bank proof for account 123456789012');
    const v = verifyMessage({ subject: 'Next steps', body, coveredActionIds: items.map((i) => i.id) }, items, 'PENDING');
    expect(v.problems).toContain('contains a long number (possible account or ID)');
  });

  it('rejects drafts that are too short', () => {
    const v = verifyMessage({ subject: 'x', body: 'Too short.', coveredActionIds: items.map((i) => i.id) }, items, 'PENDING');
    expect(v.problems).toContain('body is shorter than 300 characters');
  });
});

describe('templateMessage: the deterministic fallback', () => {
  it('lists every action item and never promises approval', () => {
    const t = templateMessage('Priya', 'PENDING', items);
    for (const i of items) expect(t.body).toContain(i.text);
    expect(verifyMessage({ ...t, coveredActionIds: items.map((i) => i.id) }, items, 'PENDING').problems).not.toContain('promises approval or activation');
  });

  it('words a rejection differently', () => {
    expect(templateMessage('Priya', 'REJECTED', items).body).toContain('unable to continue');
  });
});
