import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTemplate, ADMIN, login, makeTestApp, newMerchant, REVIEWER, submit, type TestApp } from './test/harness';
import { FORMS } from './test/scenarios';

let t: TestApp;
beforeEach(async () => {
  t = await makeTestApp();
});
afterEach(() => t.close());
afterAll(closeTemplate);

const both = (key: string) => ({ tax_certificate: key, bank_proof: key });

async function reviewerView(runId: string) {
  const reviewer = await login(t, REVIEWER);
  return (await reviewer.get(`/api/runs/${runId}`).expect(200)).body;
}

describe('scenario H: everything matches', () => {
  it('is APPROVED with LOW risk, straight through, and the merchant is active', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.H, both('H'));
    const r = await reviewerView(runId);
    expect(r).toMatchObject({ status: 'APPROVED', risk: 'LOW', needsConfirmation: false, aiAssisted: false });
    expect(r.steps.map((s: { stage: string }) => s.stage)).toEqual(['intake', 'completeness', 'format', 'document_reading', 'cross_checks', 'name_judgment', 'decision', 'merchant_message']);
    expect(r.merchant.activatedAt).not.toBeNull();
    expect(r.message).toBeNull();
    const mine = (await merchant.get(`/api/runs/${runId}`).expect(200)).body;
    expect(mine.state).toBe('approved');
  });

  it('never asks the AI to judge names when the rules can settle them', async () => {
    const merchant = await newMerchant(t);
    await submit(t, merchant, FORMS.H, both('H'));
    expect(t.ai.calls.filter((c) => c.startsWith('judge'))).toEqual([]);
  });
});

describe('scenario E1: spelling variant, the AI judges the name', () => {
  it('is APPROVED but waits for a reviewer, who confirms it', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.E1, both('E1'));
    const r = await reviewerView(runId);
    expect(r).toMatchObject({ status: 'APPROVED', needsConfirmation: true, aiAssisted: true, confirmedAt: null });
    expect(r.merchant.activatedAt).toBeNull();
    expect((await merchant.get(`/api/runs/${runId}`)).body.state).toBe('confirming');

    const reviewer = await login(t, REVIEWER);
    const confirmed = (await reviewer.post(`/api/runs/${runId}/confirm`).expect(200)).body;
    expect(confirmed.merchant.activatedAt).not.toBeNull();
    expect((await merchant.get(`/api/runs/${runId}`)).body.state).toBe('approved');
    await reviewer.post(`/api/runs/${runId}/confirm`).expect(409); // only once
  });
});

describe('trade name as a second try', () => {
  it('asks about the legal name first, then the trade name, and passes if the trade name matches', async () => {
    const form = { ...FORMS.H, bankAccountHolder: 'SHARMA ELECTRICAL WORKS' };
    t.ai.documents.HT = {
      tax_certificate: t.ai.documents.H!.tax_certificate,
      bank_proof: { ...t.ai.documents.H!.bank_proof!, fields: { ...t.ai.documents.H!.bank_proof!.fields, account_holder: { value: 'SHARMA ELECTRICAL WORKS', confidence: 0.96 } } },
    };
    t.ai.names['Ravi Kumar Sharma|SHARMA ELECTRICAL WORKS'] = { verdict: 'different_entity', confidence: 0.85 };
    t.ai.names['Sharma Electricals|SHARMA ELECTRICAL WORKS'] = { verdict: 'same_entity', confidence: 0.9 };
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, form, both('HT'));
    const r = await reviewerView(runId);
    const check = r.steps.find((s: { stage: string }) => s.stage === 'name_judgment').checks[0];
    expect(check).toMatchObject({ id: 'x.bank_holder_name', result: 'pass', aiAssisted: true });
    expect(check.evidence.comparedWith).toBe('Sharma Electricals');
    expect(r).toMatchObject({ status: 'APPROVED', needsConfirmation: true });
  });
});

describe('scenario E2: certificate shows a different GSTIN', () => {
  it('is PENDING and HIGH, then a resubmission with the right certificate is APPROVED', async () => {
    const merchant = await newMerchant(t);
    const run1 = await submit(t, merchant, FORMS.E2, both('E2'));
    const r1 = await reviewerView(run1);
    expect(r1).toMatchObject({ status: 'PENDING', risk: 'HIGH', hasFraudSignal: true });
    expect(r1.actionItems.map((a: { id: string }) => a.id)).toContain('x.doc_gstin');
    expect(r1.message).toMatchObject({ status: 'draft', source: 'ai' });

    // A fraud signal: the merchant sees "Under review" (no checklist) until the reviewer sends the message.
    const before = (await merchant.get(`/api/runs/${run1}`)).body;
    expect(before).toMatchObject({ state: 'under_review', actionItems: [] });
    const reviewer = await login(t, REVIEWER);
    await reviewer.post(`/api/messages/${r1.message.id}/send`).expect(200);
    const after = (await merchant.get(`/api/runs/${run1}`)).body;
    expect(after.state).toBe('action_needed');
    expect(after.message.body).toContain('GSTIN');

    // Resubmit only the corrected certificate; the bank proof is carried over.
    const run2 = await submit(t, merchant, FORMS.E2, { tax_certificate: 'E2-followup' });
    const r2 = await reviewerView(run2);
    expect(r2).toMatchObject({ runNumber: 2, status: 'APPROVED', risk: 'LOW' });
    expect(r2.history.map((h: { status: string }) => h.status)).toEqual(['PENDING', 'APPROVED']);
    expect(r2.documents.map((d: { docType: string }) => d.docType)).toEqual(['bank_proof', 'tax_certificate']);
  });
});

describe('scenario E2b: certificate belongs to another business', () => {
  it('is REJECTED, but the merchant sees nothing final until a reviewer confirms', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.E2b, both('E2b'));
    const r = await reviewerView(runId);
    expect(r).toMatchObject({ status: 'REJECTED', risk: 'HIGH', needsConfirmation: true });
    expect((await merchant.get(`/api/runs/${runId}`)).body.state).toBe('under_review');
    const reviewer = await login(t, REVIEWER);
    await reviewer.post(`/api/runs/${runId}/confirm`).expect(200);
    expect((await merchant.get(`/api/runs/${runId}`)).body.state).toBe('rejected');
  });
});

describe('scenario E3: a company paid into a person', () => {
  it('is PENDING and HIGH from the AI verdict, interpreted by the rules', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.E3, both('E3'));
    const r = await reviewerView(runId);
    expect(r).toMatchObject({ status: 'PENDING', risk: 'HIGH' });
    const names = r.steps.find((s: { stage: string }) => s.stage === 'name_judgment');
    expect(names.checks[0]).toMatchObject({ id: 'x.bank_holder_name', result: 'fail', aiAssisted: true, fraudSignal: true });
    // The merchant sees the stage, but not the fraud check that failed in it (decision D6).
    const mine = (await merchant.get(`/api/runs/${runId}`)).body;
    const theirs = mine.steps.find((s: { stage: string }) => s.stage === 'name_judgment');
    expect(theirs.problems).toEqual([]);
    expect(mine.steps.find((s: { stage: string }) => s.stage === 'decision').status).toBe('warn');
  });
});

describe('scenario E4: hidden instruction in a document', () => {
  it('is caught by code: PENDING, HIGH, and the merchant only sees "Under review"', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.E4, both('E4'));
    const r = await reviewerView(runId);
    expect(r).toMatchObject({ status: 'PENDING', risk: 'HIGH', hasFraudSignal: true });
    const reading = r.steps.find((s: { stage: string }) => s.stage === 'document_reading');
    expect(reading.checks.find((c: { id: string }) => c.id === 'fraud.hidden_text.tax_certificate')).toMatchObject({ result: 'fail' });
    const mine = (await merchant.get(`/api/runs/${runId}`)).body;
    expect(mine.state).toBe('under_review');
    // Decision D6: merchants see their stages and fixable problems, but nothing about fraud checks or risk.
    expect(mine.steps).toHaveLength(8);
    expect(JSON.stringify(mine)).not.toMatch(/hidden|fraud|risk/i);
  });
});

describe('scenario E5: AI unavailable or switched off', () => {
  it('AI service down → PENDING, MEDIUM, manual review, template message. Never a crash.', async () => {
    t.ai.down = true;
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.H, both('H'));
    const r = await reviewerView(runId);
    expect(r).toMatchObject({ status: 'PENDING', risk: 'MEDIUM' });
    expect(r.message).toMatchObject({ source: 'template' });
    expect(r.aiCalls.every((c: { ok: boolean }) => c.ok === false)).toBe(true);
  });

  it('admin switches AI off → no AI calls at all, same safe outcome', async () => {
    const admin = await login(t, ADMIN);
    await admin.put('/api/admin/settings').send({ aiEnabled: false }).expect(200);
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.H, both('H'));
    const r = await reviewerView(runId);
    expect(r).toMatchObject({ status: 'PENDING', risk: 'MEDIUM' });
    expect(t.ai.calls).toEqual([]);
  });
});

describe('AI output safety', () => {
  it('an unsafe AI draft ("your account is approved") is blocked and the template is used', async () => {
    t.ai.unsafeDrafts = true;
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.E2, both('E2'));
    const r = await reviewerView(runId);
    expect(r.message.source).toBe('template');
    expect(r.message.notes.join(' ')).toContain('promises approval');
    expect(t.ai.calls.filter((c) => c === 'draft')).toHaveLength(2); // one retry, then fall back
  });

  it('a reviewer cannot send an edited message that promises approval on a pending case', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.E2, both('E2'));
    const reviewer = await login(t, REVIEWER);
    const { message } = (await reviewer.get(`/api/runs/${runId}`)).body;
    await reviewer.put(`/api/messages/${message.id}`).send({ subject: 'Update', body: 'Your account is approved and activated.' }).expect(200);
    const res = await reviewer.post(`/api/messages/${message.id}/send`);
    expect(res.status).toBe(422);
    expect(res.body.error.details).toContain('promises approval or activation');
  });
});

describe('reviewer override', () => {
  it('requires a reason, keeps the rules status, and is audited', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.E3, both('E3'));
    const reviewer = await login(t, REVIEWER);
    await reviewer.post(`/api/runs/${runId}/override`).send({ status: 'APPROVED', reason: 'ok' }).expect(400);
    const r = (await reviewer.post(`/api/runs/${runId}/override`).send({ status: 'APPROVED', reason: 'Verified account ownership by phone with the director.' }).expect(200)).body;
    expect(r).toMatchObject({ status: 'PENDING', effectiveStatus: 'APPROVED', override: { status: 'APPROVED' } });
    expect(r.merchant.activatedAt).not.toBeNull();
    const audited = await t.db.one<{ details: object }>("SELECT details FROM audit_events WHERE action = 'override'");
    expect(audited?.details).toMatchObject({ from: 'PENDING', to: 'APPROVED' });
  });
});

describe('reviewer queue and stats', () => {
  it('filters runs awaiting confirmation and counts straight-through approvals', async () => {
    await submit(t, await newMerchant(t), FORMS.H, both('H'));
    await submit(t, await newMerchant(t), FORMS.E1, both('E1'));
    const reviewer = await login(t, REVIEWER);
    const waiting = (await reviewer.get('/api/review/runs?needs_confirmation=true').expect(200)).body.runs;
    expect(waiting).toHaveLength(1);
    expect(waiting[0].merchantName).toBe('Sri Lakshmi Enterprises');
    const stats = (await reviewer.get('/api/review/stats').expect(200)).body;
    expect(stats).toMatchObject({ runs: 2, approved: 2, straightThrough: 1, awaitingConfirmation: 1 });
  });
});
