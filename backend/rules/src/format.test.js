// Unit tests for format checks (run by Vitest).
import { describe, expect, it } from 'vitest';
import {
  checkBankAccountFormat,
  checkGstinChecksum,
  checkGstinFormat,
  checkGstinStateCode,
  checkIfscFormat,
  checkPanFormat,
  checkPinFormat,
} from './format.js';

describe('GSTIN format', () => {
  it('accepts a well-formed GSTIN', () => {
    expect(checkGstinFormat('29ABCPS4321K1ZG').result).toBe('pass');
  });

  it.each([
    ['too short', '29ABCPS4321K1Z'],
    ['14th character is not Z', '29ABCPS4321K1XG'],
    ['13th character cannot be 0', '29ABCPS4321K0ZG'],
    ['letters where digits belong', 'AAABCPS4321K1ZG'],
    ['lower case', '29abcps4321k1zg'],
  ])('rejects: %s', (_label, gstin) => {
    const c = checkGstinFormat(gstin);
    expect(c.result).toBe('fail');
    expect(c.severity).toBe('fixable');
    expect(c.merchantAction).toBeTruthy();
  });
});

describe('GSTIN checksum and state code', () => {
  it('passes a valid check digit and fails a typo, as fixable (not fraud)', () => {
    expect(checkGstinChecksum('29ABCPS4321K1ZG').result).toBe('pass');
    const typo = checkGstinChecksum('29ABCPS4322K1ZG');
    expect(typo.result).toBe('fail');
    expect(typo.severity).toBe('fixable');
    expect(typo.fraudSignal).toBeUndefined();
  });

  it('masks the PAN digits in evidence', () => {
    expect(checkGstinChecksum('29ABCPS4322K1ZG').evidence).toEqual({ gstin: '29ABCPS****K1ZG' });
  });

  it('checks the state code', () => {
    expect(checkGstinStateCode('29ABCPS4321K1ZG').result).toBe('pass');
    expect(checkGstinStateCode('39ABCPS4321K1ZG').result).toBe('fail');
  });
});

describe('PAN, IFSC, account number and PIN', () => {
  it('PAN: 5 letters, 4 digits, 1 letter', () => {
    expect(checkPanFormat('ABCPS4321K').result).toBe('pass');
    expect(checkPanFormat('ABCP4321K').result).toBe('fail');
    expect(checkPanFormat('ABCPS43210').result).toBe('fail');
  });

  it('IFSC: 5th character must be 0', () => {
    expect(checkIfscFormat('ABCD0123456').result).toBe('pass');
    expect(checkIfscFormat('ABCD1123456').result).toBe('fail');
    expect(checkIfscFormat('ABC00123456').result).toBe('fail');
  });

  it('account number: 9 to 18 digits (boundaries)', () => {
    expect(checkBankAccountFormat('12345678').result).toBe('fail');
    expect(checkBankAccountFormat('123456789').result).toBe('pass');
    expect(checkBankAccountFormat('123456789012345678').result).toBe('pass');
    expect(checkBankAccountFormat('1234567890123456789').result).toBe('fail');
    expect(checkBankAccountFormat('12345678901A').result).toBe('fail');
  });

  it('never exposes the full account number in evidence', () => {
    expect(checkBankAccountFormat('12345678').evidence?.account).toBe('XXXX5678');
  });

  it('PIN: 6 digits, not starting with 0', () => {
    expect(checkPinFormat('560001').result).toBe('pass');
    expect(checkPinFormat('060001').result).toBe('fail');
    expect(checkPinFormat('56001').result).toBe('fail');
  });
});
