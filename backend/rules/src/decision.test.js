// Unit tests for decide() and summarise() (run by Vitest).
import { describe, expect, it } from 'vitest';
import { decide } from './decision.js';
import { check } from './fixtures.js';

describe('decide: status, risk and the confirmation gate', () => {
  it('all deterministic passes → APPROVED, LOW, straight-through (no confirmation)', () => {
    const d = decide([check(), check({ id: 'b' })]);
    expect(d).toMatchObject({ status: 'APPROVED', risk: 'LOW', needsConfirmation: false, aiAssisted: false });
    expect(d.actionItems).toEqual([]);
    expect(d.summary).toContain('All 2 checks passed');
  });

  it('an approval that relied on AI needs a reviewer (AI is never the sole basis)', () => {
    const d = decide([check(), check({ id: 'x.bank_holder_name', aiAssisted: true })]);
    expect(d).toMatchObject({ status: 'APPROVED', risk: 'LOW', needsConfirmation: true, aiAssisted: true });
  });

  it('any warn → PENDING, MEDIUM, with the merchant action listed', () => {
    const d = decide([check(), check({ id: 'x.extraction_confidence', result: 'warn', severity: 'fixable', merchantAction: 'Upload a clearer copy.' })]);
    expect(d).toMatchObject({ status: 'PENDING', risk: 'MEDIUM', needsConfirmation: false, hasFraudSignal: false });
    expect(d.actionItems).toEqual([{ id: 'x.extraction_confidence', text: 'Upload a clearer copy.' }]);
  });

  it('a fraud signal raises risk to HIGH and is flagged (merchant then sees "Under review")', () => {
    const d = decide([check({ id: 'fraud.hidden_text', result: 'fail', severity: 'fixable', fraudSignal: true, merchantAction: 'Upload the original PDF.' })]);
    expect(d).toMatchObject({ status: 'PENDING', risk: 'HIGH', hasFraudSignal: true });
  });

  it('a critical failure → REJECTED, and a reviewer must confirm it', () => {
    const d = decide([check(), check({ id: 'x.doc_belongs_to_other', result: 'fail', severity: 'critical', fraudSignal: true, merchantAction: 'x' })]);
    expect(d).toMatchObject({ status: 'REJECTED', risk: 'HIGH', needsConfirmation: true });
  });

  it('a critical failure wins over warnings', () => {
    const d = decide([
      check({ result: 'warn', severity: 'fixable' }),
      check({ id: 'c', result: 'fail', severity: 'critical' }),
    ]);
    expect(d.status).toBe('REJECTED');
  });

  it('summarises failing checks in plain English', () => {
    const d = decide([check(), check({ id: 'x', label: 'GSTIN format', result: 'fail', severity: 'fixable' })]);
    expect(d.summary).toBe('1 of 2 checks need attention: gstin format. Status PENDING, risk MEDIUM.');
  });
});
