// Unit tests for pure frontend display, polling, and stage helpers (run by Vitest).
import { describe, expect, it } from 'vitest';
import { buildApplicationData } from '../services/applications.js';
import { ApiError, fieldErrors, toApiError } from '../services/client.js';
import { canConfirm, canResubmit, checkCounts, currentStage, duration, merchantPollMs, stateBadge, statusBadge } from './lib.js';

/**
 * @typedef {import('./types.js').MerchantForm} MerchantForm
 */

/** @type {MerchantForm} */
const FORM = {
  legalName: 'Sri Lakshmi Enterprises',
  tradeName: '',
  entityType: 'sole_proprietor',
  addressLine: '12 Test Road',
  city: 'Bengaluru',
  state: 'Karnataka',
  pinCode: '560001',
  contactName: 'Test Person',
  contactEmail: 'test@example.com',
  gstin: '29ABCDE1234F1Z5',
  pan: 'ABCDE1234F',
  bankAccountHolder: 'Sri Lakshmi Enterprises',
  bankAccountNumber: '1234567890',
  ifsc: 'TEST0001234',
};

describe('buildApplicationData', () => {
  it('sends the form as JSON and attaches chosen files under their doc type', async () => {
    const pdf = new File(['%PDF-1.4'], 'gst.pdf', { type: 'application/pdf' });
    const data = buildApplicationData(FORM, { tax_certificate: pdf });
    const form = JSON.parse(/** @type {string} */ (data.get('form')));
    expect(form.legalName).toBe('Sri Lakshmi Enterprises');
    expect('tradeName' in form).toBe(false); // blank optional field is left out
    expect(/** @type {File} */ (data.get('tax_certificate')).name).toBe('gst.pdf');
    expect(data.get('bank_proof')).toBeNull(); // not chosen: carried over by the API
  });

  it('keeps a filled trade name', () => {
    const form = JSON.parse(/** @type {string} */ (buildApplicationData({ ...FORM, tradeName: 'SLE' }, {}).get('form')));
    expect(form.tradeName).toBe('SLE');
  });
});

describe('toApiError', () => {
  it('reads the standard error body', () => {
    const err = toApiError(400, { error: { code: 'invalid_input', message: 'Some fields are missing.', details: [{ path: 'gstin', message: 'Too long' }] } });
    expect(err).toBeInstanceOf(ApiError);
    expect([err.status, err.code, err.message]).toEqual([400, 'invalid_input', 'Some fields are missing.']);
    expect(fieldErrors(err)).toEqual({ gstin: 'Too long' });
  });

  it('falls back to a plain message for an unexpected body', () => {
    const err = toApiError(500, '<html>');
    expect(err.code).toBe('http_error');
    expect(err.message).toContain('500');
    expect(fieldErrors(err)).toEqual({});
  });
});

describe('canConfirm', () => {
  const base = { needsConfirmation: true, confirmedAt: null, override: null };
  it('is true only when confirmation is needed and nothing has happened yet', () => {
    expect(canConfirm(base)).toBe(true);
    expect(canConfirm({ ...base, needsConfirmation: false })).toBe(false);
    expect(canConfirm({ ...base, confirmedAt: '2026-11-30T12:00:00Z' })).toBe(false);
    expect(canConfirm({ ...base, override: { status: 'APPROVED', reason: 'checked by phone' } })).toBe(false);
  });
});

describe('canResubmit', () => {
  it('follows the API flag but never while checking', () => {
    expect(canResubmit({ canResubmit: true, state: 'action_needed' })).toBe(true);
    expect(canResubmit({ canResubmit: false, state: 'action_needed' })).toBe(false);
    expect(canResubmit({ canResubmit: true, state: 'checking' })).toBe(false);
  });
});

describe('stage helpers', () => {
  it('counts check results in words', () => {
    expect(checkCounts(['pass', 'pass', 'fail'])).toBe('2 passed, 1 failed');
    expect(checkCounts(['warn'])).toBe('1 warning');
    expect(checkCounts([])).toBe('');
  });

  it('shows the running stage, or the next one to start', () => {
    expect(currentStage([{ stage: 'intake', status: 'pass' }, { stage: 'completeness', status: 'running' }])).toEqual({ index: 2, label: 'Completeness' });
    expect(currentStage([{ stage: 'intake', status: 'pass' }])).toEqual({ index: 2, label: 'Completeness' });
    expect(currentStage([])).toEqual({ index: 1, label: 'Intake' });
  });

  it('measures a finished step, and a running one up to now', () => {
    expect(duration('2026-11-30T12:00:00.000Z', '2026-11-30T12:00:00.600Z', 0)).toBe('0.6 s');
    expect(duration('2026-11-30T12:00:00.000Z', null, Date.parse('2026-11-30T12:00:01.800Z'))).toBe('1.8 s');
    expect(duration(null, null, 0)).toBe('');
  });
});

describe('badges and polling', () => {
  it('maps every state and status to words and a tone', () => {
    expect(stateBadge('action_needed')).toEqual({ text: 'Action needed', tone: 'warn' });
    expect(stateBadge('rejected').tone).toBe('bad');
    expect(statusBadge('APPROVED')).toEqual({ text: 'Approved', tone: 'good' });
    expect(statusBadge('error').text).toBe('Error: needs a person');
  });

  it('polls every second while checking, every 5 s under review, else not at all', () => {
    expect(merchantPollMs('checking')).toBe(1000);
    expect(merchantPollMs('under_review')).toBe(5000);
    expect(merchantPollMs('approved')).toBe(false);
  });
});
