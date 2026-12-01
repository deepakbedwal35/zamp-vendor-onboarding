// Integration tests for role-based access control, masking, and upload validation (run by Vitest).
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTemplate, login, makeTestApp, newMerchant, REVIEWER, submit } from './test/harness.js';
import { FORMS, pdf } from './test/scenarios.js';

/** @type {import('./test/harness.js').TestApp} */
let t;
beforeEach(async () => {
  t = await makeTestApp();
});
afterEach(() => t.close());
afterAll(closeTemplate);

describe('merchants can only see their own data', () => {
  it("another merchant's run and documents return 404 (not 403, so existence isn't revealed)", async () => {
    const alice = await newMerchant(t);
    const runId = await submit(t, alice, FORMS.H, { tax_certificate: 'H', bank_proof: 'H' });
    const bob = await newMerchant(t);
    await bob.get(`/api/runs/${runId}`).expect(404);

    const reviewer = await login(t, REVIEWER);
    const docId = (await reviewer.get(`/api/runs/${runId}`)).body.documents[0].id;
    await bob.get(`/api/documents/${docId}/file`).expect(404);
    await alice.get(`/api/documents/${docId}/file`).expect(200).expect('Content-Type', /pdf/);
  });

  it('merchants cannot confirm or override', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.E1, { tax_certificate: 'E1', bank_proof: 'E1' });
    await merchant.post(`/api/runs/${runId}/confirm`).expect(403);
    await merchant.post(`/api/runs/${runId}/override`).send({ status: 'APPROVED', reason: 'please approve me now' }).expect(403);
  });
});

describe('sensitive values are masked for reviewers', () => {
  it('PAN, GSTIN and account number never appear in full in the reviewer view', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.H, { tax_certificate: 'H', bank_proof: 'H' });
    const reviewer = await login(t, REVIEWER);
    const text = JSON.stringify((await reviewer.get(`/api/runs/${runId}`)).body);
    expect(text).not.toContain(FORMS.H.pan);
    expect(text).not.toContain(FORMS.H.gstin);
    expect(text).not.toContain(FORMS.H.bankAccountNumber);
  });
});

describe('upload validation', () => {
  it('rejects a file that is not a PDF', async () => {
    const merchant = await newMerchant(t);
    const res = await merchant
      .post('/api/applications')
      .field('form', JSON.stringify(FORMS.H))
      .attach('tax_certificate', Buffer.from('<html>not a pdf</html>'), 'cert.pdf')
      .attach('bank_proof', pdf('H'), 'bank.pdf');
    expect(res.status).toBe(422);
  });

  it('rejects a file over 5 MB', async () => {
    const merchant = await newMerchant(t);
    const big = Buffer.concat([pdf('H'), Buffer.alloc(5 * 1024 * 1024 + 1)]);
    const res = await merchant.post('/api/applications').field('form', JSON.stringify(FORMS.H)).attach('tax_certificate', big, 'big.pdf');
    expect(res.status).toBe(413);
  });

  it('rejects an invalid business type with field details', async () => {
    const merchant = await newMerchant(t);
    const res = await merchant.post('/api/applications').field('form', JSON.stringify({ ...FORMS.H, entityType: 'trust' }));
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('entityType');
  });

  it('a missing document is explained, not crashed on', async () => {
    const merchant = await newMerchant(t);
    const runId = await submit(t, merchant, FORMS.H, { tax_certificate: 'H' });
    const mine = (await merchant.get(`/api/runs/${runId}`)).body;
    expect(mine.state).toBe('action_needed');
    expect(mine.actionItems.map((a) => a.id)).toContain('complete.documents');
  });
});
