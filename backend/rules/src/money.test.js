import { describe, expect, it } from 'vitest';
import { detectCurrency, formatMinor, parseAmountMinor, variance } from './money.js';

describe('parseAmountMinor', () => {
  it('reads plain and grouped amounts', () => {
    expect(parseAmountMinor('1234.56')).toBe(123_456);
    expect(parseAmountMinor('1,234.56')).toBe(123_456);
    expect(parseAmountMinor('2,36,000.00')).toBe(23_600_000); // Indian grouping
  });

  it('reads the European convention by position, not by separator', () => {
    expect(parseAmountMinor('1.234,56')).toBe(123_456);
  });

  it('treats three trailing digits as grouping, not decimals', () => {
    expect(parseAmountMinor('1,234')).toBe(123_400);
    expect(parseAmountMinor('1.234')).toBe(123_400);
  });

  it('strips currency symbols and codes', () => {
    expect(parseAmountMinor('₹ 2,36,000.00')).toBe(23_600_000);
    expect(parseAmountMinor('USD 1,200.50')).toBe(120_050);
    expect(parseAmountMinor('$1,200.50')).toBe(120_050);
  });

  it('reads accounting negatives', () => {
    expect(parseAmountMinor('(1,234.56)')).toBe(-123_456);
    expect(parseAmountMinor('-99.00')).toBe(-9_900);
  });

  it('returns null rather than inventing a number', () => {
    expect(parseAmountMinor(null)).toBeNull();
    expect(parseAmountMinor('')).toBeNull();
    expect(parseAmountMinor('see attached')).toBeNull();
  });
});

describe('detectCurrency', () => {
  it('recognises symbols and codes', () => {
    expect(detectCurrency('₹2,36,000')).toBe('INR');
    expect(detectCurrency('Rs. 500')).toBe('INR');
    expect(detectCurrency('USD 1,200')).toBe('USD');
    expect(detectCurrency('$1,200')).toBe('USD');
  });

  it('refuses to guess when two currencies are named', () => {
    expect(detectCurrency('USD 1,200 (₹99,000)')).toBeNull();
    expect(detectCurrency('total')).toBeNull();
  });
});

describe('formatMinor and variance', () => {
  it('formats with grouping and a currency', () => {
    expect(formatMinor(23_600_000, 'INR')).toBe('236,000.00 INR');
    expect(formatMinor(null)).toBe('—');
  });

  it('measures variance against a reference', () => {
    expect(variance(102, 100)).toBeCloseTo(0.02);
    expect(variance(100, 0)).toBeNull();
  });
});
