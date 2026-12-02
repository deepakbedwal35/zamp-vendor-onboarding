import { describe, expect, it } from 'vitest';
import {
  checkCounts,
  confidenceBadge,
  currentStage,
  duration,
  fieldValue,
  formatDate,
  canConfirm,
  canOverride,
  percent,
  pollMs,
  resultBadge,
  riskBadge,
  stateBadge,
  statusBadge,
} from './lib.js';

describe('badges', () => {
  it('names every run status in words, not only colour', () => {
    for (const s of ['running', 'APPROVED', 'HOLD', 'REJECTED', 'error']) {
      expect(statusBadge(/** @type {any} */ (s)).text).toBeTruthy();
    }
    expect(statusBadge('HOLD')).toEqual({ text: 'On hold', tone: 'warn' });
  });

  it('falls back to showing an unknown status rather than nothing', () => {
    expect(statusBadge(/** @type {any} */ ('WEIRD')).text).toBe('WEIRD');
  });

  it('uses the vendor\'s own vocabulary for their state', () => {
    expect(stateBadge('accepted').text).toBe('Accepted');
    expect(stateBadge('rejected').text).toBe('Not accepted');
  });

  it('describes a check result as an action, not a colour', () => {
    expect(resultBadge('warn').text).toBe('Needs a look');
  });

  it('has no risk badge when there is no risk level yet', () => {
    expect(riskBadge(null)).toBeNull();
    expect(riskBadge('HIGH')?.tone).toBe('bad');
  });
});

describe('confidenceBadge', () => {
  it('flags a confidence below the trusted threshold', () => {
    expect(confidenceBadge(0.58)).toEqual({ text: '58% sure', tone: 'warn' });
    expect(confidenceBadge(0.95)).toEqual({ text: '95% sure', tone: 'neutral' });
  });

  it('says "not read" rather than "0% sure"', () => {
    expect(confidenceBadge(0)).toEqual({ text: 'not read', tone: 'bad' });
  });

  it('shows nothing when there is no confidence to show', () => {
    expect(confidenceBadge(undefined)).toBeNull();
  });
});

describe('pollMs', () => {
  it('polls fast while the pipeline runs, slowly while a person is expected, then stops', () => {
    expect(pollMs('running')).toBe(1000);
    expect(pollMs('checking')).toBe(1000);
    expect(pollMs('under_review')).toBe(5000);
    expect(pollMs('APPROVED')).toBe(false);
    expect(pollMs(undefined)).toBe(false);
  });
});

describe('reviewer actions', () => {
  it('offers confirm only while a decision is actually waiting for one', () => {
    expect(canConfirm({ needsConfirmation: true, confirmedAt: null, override: null })).toBe(true);
    expect(canConfirm({ needsConfirmation: true, confirmedAt: '2026-04-17', override: null })).toBe(false);
    expect(canConfirm({ needsConfirmation: false, confirmedAt: null, override: null })).toBe(false);
  });

  it('never offers an override while the checks are still running', () => {
    expect(canOverride({ status: 'running' })).toBe(false);
    expect(canOverride({ status: 'HOLD' })).toBe(true);
  });
});

describe('checkCounts', () => {
  it('reads as a sentence, and leaves out what did not happen', () => {
    expect(checkCounts(['pass', 'pass', 'fail'])).toBe('2 passed, 1 failed');
    expect(checkCounts(['pass', 'warn'])).toBe('1 passed, 1 needs a look');
    expect(checkCounts(['warn', 'warn'])).toBe('2 need a look');
    expect(checkCounts([])).toBe('');
  });
});

describe('currentStage', () => {
  it('names the stage in progress', () => {
    const steps = [
      { stage: 'intake', status: 'pass' },
      { stage: 'extraction', status: 'running' },
    ];
    expect(currentStage(steps)).toMatchObject({ index: 2, total: 9, label: 'Reading the PDF' });
  });

  it('names the next stage when none is marked running', () => {
    expect(currentStage([{ stage: 'intake', status: 'pass' }]).label).toBe('Reading the PDF');
  });
});

describe('formatting', () => {
  it('formats a date without shifting it across a timezone', () => {
    expect(formatDate('2026-04-17')).toContain('2026');
    expect(formatDate(null)).toBe('—');
  });

  it('counts a still-running step up to now', () => {
    const start = '2026-04-17T10:00:00.000Z';
    expect(duration(start, null, Date.parse(start) + 1500)).toBe('1.5 s');
    expect(duration(start, '2026-04-17T10:00:02.000Z', 0)).toBe('2.0 s');
    expect(duration(null, null, 0)).toBe('');
  });

  it('rounds a ratio to whole percent', () => {
    expect(percent(1 / 3)).toBe('33%');
  });
});

describe('fieldValue', () => {
  const invoice = {
    invoiceNumber: 'INV-1',
    invoiceDate: '2026-04-17',
    dueDate: null,
    totalMinor: 23_600_000,
    totalFormatted: '236,000.00 INR',
    subtotalFormatted: '200,000.00 INR',
    taxFormatted: '36,000.00 INR',
  };

  it('uses the amounts the API already formatted, rather than re-doing money maths', () => {
    expect(fieldValue(invoice, 'totalMinor')).toBe('236,000.00 INR');
    expect(fieldValue(invoice, 'subtotalMinor')).toBe('200,000.00 INR');
  });

  it('shows a dash for anything that was not read', () => {
    expect(fieldValue(invoice, 'dueDate')).toBe('—');
    expect(fieldValue(null, 'totalMinor')).toBe('—');
  });
});
