// Unit tests for cleanForm() and stage rule runners (run by Vitest).
import { describe, expect, it } from 'vitest';
import { decide } from './decision.js';
import { HAPPY_FORM } from './fixtures.js';
import { cleanForm, runCompletenessChecks, runFormCrossChecks, runFormatChecks } from './runner.js';

/** @param {{ id: string }[]} checks */
const ids = (checks) => checks.map((c) => c.id);

describe('form-level checks for the happy path (scenario H)', () => {
  it('every completeness, format and cross check passes → APPROVED, LOW', () => {
    const checks = [
      ...runCompletenessChecks(HAPPY_FORM, ['tax_certificate', 'bank_proof']),
      ...runFormatChecks(HAPPY_FORM),
      ...runFormCrossChecks(HAPPY_FORM),
    ];
    expect(checks.filter((c) => c.result !== 'pass')).toEqual([]);
    expect(decide(checks)).toMatchObject({ status: 'APPROVED', risk: 'LOW', needsConfirmation: false });
  });
});

describe('cleanForm', () => {
  it('upper-cases identifiers and strips spaces', () => {
    const cleaned = cleanForm({ ...HAPPY_FORM, gstin: ' 29abcps4321k1zg ', pan: 'abcps 4321k', ifsc: 'abcd0123456', bankAccountNumber: '1234 5678 9012' });
    expect(cleaned).toMatchObject({ gstin: '29ABCPS4321K1ZG', pan: 'ABCPS4321K', ifsc: 'ABCD0123456', bankAccountNumber: '123456789012' });
  });

  it('turns a blank trade name into undefined', () => {
    expect(cleanForm({ ...HAPPY_FORM, tradeName: '   ' }).tradeName).toBeUndefined();
  });
});

describe('completeness', () => {
  it('lists missing fields and documents in the merchant action', () => {
    const [fields, docs] = runCompletenessChecks({ ...HAPPY_FORM, gstin: '', ifsc: ' ' }, ['bank_proof']);
    expect(fields?.result).toBe('fail');
    expect(fields?.merchantAction).toBe('Please fill in: GSTIN, IFSC.');
    expect(docs?.result).toBe('fail');
    expect(docs?.merchantAction).toContain('GST registration certificate');
  });
});

describe('format checks skip what cannot be checked', () => {
  it('does not run the checksum or state code when the GSTIN format is wrong', () => {
    const checks = runFormatChecks({ ...HAPPY_FORM, gstin: 'NOT-A-GSTIN' });
    expect(ids(checks)).toContain('in.gstin.format');
    expect(ids(checks)).not.toContain('in.gstin.checksum');
    expect(ids(checks)).not.toContain('in.gstin.state_code');
  });

  it('does not run PAN cross-checks when the PAN format is wrong', () => {
    const checks = runFormCrossChecks({ ...HAPPY_FORM, pan: 'BAD' });
    expect(ids(checks)).not.toContain('x.gstin_pan');
    expect(ids(checks)).not.toContain('x.pan_entity_type');
  });
});

describe('cross-field inconsistencies a tired reviewer could miss', () => {
  it("company using an individual's PAN, registered in another state", () => {
    const checks = runFormCrossChecks({ ...HAPPY_FORM, entityType: 'company', state: 'Maharashtra' });
    const failed = ids(checks.filter((c) => c.result === 'fail'));
    expect(failed).toEqual(expect.arrayContaining(['x.pan_entity_type', 'x.gstin_state_address']));
    expect(decide(checks)).toMatchObject({ status: 'PENDING', risk: 'MEDIUM' });
  });
});
