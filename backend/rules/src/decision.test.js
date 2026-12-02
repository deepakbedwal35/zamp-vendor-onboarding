import { describe, expect, it } from 'vitest';
import { collectCounterfactuals, decide, diffDecisions } from './decision.js';
import { check } from './fixtures.js';

describe('decide', () => {
  it('approves when every check passed on machine-readable evidence', () => {
    const d = decide([check(), check({ id: 't.2' })]);
    expect(d.status).toBe('APPROVED');
    expect(d.risk).toBe('LOW');
    expect(d.needsConfirmation).toBe(false);
  });

  it('requires a human to confirm an approval an AI judgment actually settled', () => {
    const d = decide([check({ aiAssisted: true, aiDecided: true })]);
    expect(d.status).toBe('APPROVED');
    expect(d.needsConfirmation).toBe(true);
  });

  it('does not require a human just because the PDF was read by a model', () => {
    // Extraction is always AI: if that alone demanded a reviewer, nothing would
    // ever be straight-through and the process would save no work at all.
    const d = decide([check({ aiAssisted: true })]);
    expect(d.status).toBe('APPROVED');
    expect(d.needsConfirmation).toBe(false);
    expect(d.aiAssisted).toBe(true);
  });

  it('holds on a warning rather than approving or rejecting', () => {
    const d = decide([check(), check({ id: 't.2', result: 'warn', severity: 'fixable', action: 'Confirm the variance.' })]);
    expect(d.status).toBe('HOLD');
    expect(d.risk).toBe('MEDIUM');
    expect(d.actionItems).toHaveLength(1);
  });

  it('rejects on any critical failure', () => {
    const d = decide([check(), check({ id: 't.2', result: 'fail', severity: 'critical', action: 'x' })]);
    expect(d.status).toBe('REJECTED');
    expect(d.needsConfirmation).toBe(true);
  });

  it('raises risk to HIGH on a fraud signal', () => {
    const d = decide([check({ result: 'fail', severity: 'fixable', fraudSignal: true, action: 'x' })]);
    expect(d.risk).toBe('HIGH');
    expect(d.hasFraudSignal).toBe(true);
  });

  it('never approves a quarantined document, even with every check passing', () => {
    const d = decide([check(), check({ id: 't.2' })], { quarantined: true });
    expect(d.status).toBe('HOLD');
    expect(d.risk).toBe('HIGH');
    expect(d.needsConfirmation).toBe(true);
    expect(d.summary).toContain('quarantined');
  });

  it('blocks auto-approval when a field was read below the trusted threshold', () => {
    const d = decide([check()], { lowConfidence: true });
    expect(d.status).toBe('HOLD');
  });

  it('is deterministic: the same checks always give the same decision', () => {
    const checks = [check({ result: 'warn', severity: 'fixable', action: 'x' })];
    expect(decide(checks)).toEqual(decide(checks));
  });
});

describe('collectCounterfactuals', () => {
  it('gathers them from failing checks only, without duplicates', () => {
    const cf = { text: 'would pass if the total were 100.00 INR lower' };
    const out = collectCounterfactuals([
      check({ result: 'fail', severity: 'fixable', counterfactual: cf, action: 'x' }),
      check({ id: 't.2', result: 'warn', severity: 'fixable', counterfactual: cf, action: 'x' }),
      check({ id: 't.3', counterfactual: { text: 'ignored because this check passed' } }),
    ]);
    expect(out).toHaveLength(1);
  });
});

describe('diffDecisions', () => {
  it('reports what moved when an invoice is replayed against current rules', () => {
    const before = decide([check({ result: 'warn', severity: 'fixable', action: 'x' })]);
    const after = decide([check()]);
    const d = diffDecisions(before, after);
    expect(d.changed).toBe(true);
    expect(d.statusChange).toBe('HOLD -> APPROVED');
  });

  it('reports no change when the decision is stable', () => {
    const d = decide([check()]);
    expect(diffDecisions(d, d).changed).toBe(false);
  });
});
