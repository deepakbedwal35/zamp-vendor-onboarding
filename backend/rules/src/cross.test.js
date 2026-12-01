// Unit tests for cross-field rules (run by Vitest).
import { describe, expect, it } from 'vitest';
import { checkGstinPanMatch, checkGstinStateMatchesAddress, checkPanEntityType } from './cross.js';

describe('PAN inside GSTIN', () => {
  it('passes when characters 3–12 equal the PAN', () => {
    expect(checkGstinPanMatch('29ABCPS4321K1ZG', 'ABCPS4321K').result).toBe('pass');
  });

  it('fails and masks both PANs when they differ', () => {
    const c = checkGstinPanMatch('29ABCPS4321K1ZG', 'ABCPS9999K');
    expect(c.result).toBe('fail');
    expect(c.evidence).toEqual({ pan: 'ABCPS****K', panInGstin: 'ABCPS****K' });
  });
});

describe('GSTIN state vs address', () => {
  it('passes when the code belongs to the address state', () => {
    expect(checkGstinStateMatchesAddress('29ABCPS4321K1ZG', 'Karnataka').result).toBe('pass');
  });

  it('accepts a legacy code for a split state', () => {
    expect(checkGstinStateMatchesAddress('28ABCPS4321K1ZG', 'Andhra Pradesh').result).toBe('pass');
  });

  it('explains the mismatch in plain English', () => {
    const c = checkGstinStateMatchesAddress('29ABCPS4321K1ZG', 'Maharashtra');
    expect(c.result).toBe('fail');
    expect(c.reason).toContain('Karnataka');
    expect(c.reason).toContain('Maharashtra');
  });
});

describe('PAN holder type vs business type', () => {
  it.each([
    ['ABCPS4321K', 'sole_proprietor'],
    ['ABCFS4321K', 'partnership'],
    ['ABCCS4321K', 'company'],
  ] )('%s fits %s', (pan, entity) => {
    expect(checkPanEntityType(pan, entity).result).toBe('pass');
  });

  it("fails when a company gives an individual's PAN", () => {
    const c = checkPanEntityType('ABCPS4321K', 'company');
    expect(c.result).toBe('fail');
    expect(c.evidence).toMatchObject({ fourthCharacter: 'P', expected: 'C' });
  });
});
