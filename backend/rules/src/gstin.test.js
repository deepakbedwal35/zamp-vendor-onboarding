// Unit tests for GSTIN checksum and state code helpers (run by Vitest).
import { describe, expect, it } from 'vitest';
import { gstinCheckDigit, hasValidGstinChecksum, isKnownStateCode, stateNameForCode } from './gstin.js';

describe('GSTIN check digit', () => {
  it('matches a hand-computed synthetic example', () => {
    // Worked by hand: weighted sum = 164, 164 mod 36 = 20, (36 - 20) mod 36 = 16 → 'G'
    expect(gstinCheckDigit('29ABCPS4321K1Z')).toBe('G');
    expect(hasValidGstinChecksum('29ABCPS4321K1ZG')).toBe(true);
  });

  it('detects a wrong check character', () => {
    expect(hasValidGstinChecksum('29ABCPS4321K1ZH')).toBe(false);
  });

  it('detects a single mistyped digit', () => {
    expect(hasValidGstinChecksum('29ABCPS4322K1ZG')).toBe(false);
  });

  it('detects two swapped neighbouring characters', () => {
    expect(hasValidGstinChecksum('92ABCPS4321K1ZG')).toBe(false);
  });

  it('rejects wrong lengths and lower-case input', () => {
    expect(hasValidGstinChecksum('29ABCPS4321K1Z')).toBe(false);
    expect(hasValidGstinChecksum('29abcps4321k1zg')).toBe(false);
  });

  it('always validates a GSTIN built with its own check digit', () => {
    for (const first14 of ['27AAACZ9999Q1Z', '07AAAFX1234M1Z', '33ZZZPQ0001A2Z']) {
      expect(hasValidGstinChecksum(first14 + gstinCheckDigit(first14))).toBe(true);
    }
  });

  it('refuses malformed input instead of guessing', () => {
    expect(() => gstinCheckDigit('29ABC')).toThrow();
    expect(() => gstinCheckDigit('29ABCPS4321K1#')).toThrow();
  });
});

describe('state codes', () => {
  it('knows valid codes and rejects unknown ones', () => {
    expect(isKnownStateCode('29')).toBe(true);
    expect(isKnownStateCode('00')).toBe(false);
    expect(isKnownStateCode('39')).toBe(false);
  });

  it('maps codes to state names, including legacy codes', () => {
    expect(stateNameForCode('27')).toBe('Maharashtra');
    expect(stateNameForCode('28')).toBe('Andhra Pradesh');
    expect(stateNameForCode('99')).toBeUndefined();
  });
});
