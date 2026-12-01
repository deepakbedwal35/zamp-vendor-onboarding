// Unit tests for name normalisation, AI judgment mapping, and homoglyphs (run by Vitest).
import { describe, expect, it } from 'vitest';
import { checkHomoglyphs, nameJudgmentToCheck, namesMatch, normaliseName, scriptsUsed } from './names.js';

describe('normaliseName', () => {
  it('removes M/S, punctuation and case, and expands Pvt/Ltd', () => {
    expect(normaliseName('M/S. Acme Supplies Pvt. Ltd.')).toBe('ACME SUPPLIES PRIVATE LIMITED');
    expect(normaliseName('ACME SUPPLIES PRIVATE LTD')).toBe('ACME SUPPLIES PRIVATE LIMITED');
  });

  it('treats & and "and" the same', () => {
    expect(namesMatch('R&D Traders', ['R and D Traders'])).toBe(true);
  });

  it('drops personal honorifics only for sole proprietors', () => {
    expect(normaliseName('Shri Ravi Kumar Sharma', 'sole_proprietor')).toBe('RAVI KUMAR SHARMA');
    expect(normaliseName('Sri Lakshmi Enterprises', 'partnership')).toBe('SRI LAKSHMI ENTERPRISES');
  });
});

describe('namesMatch', () => {
  it('matches the legal name or the trade name', () => {
    expect(namesMatch('RAVI KUMAR SHARMA', ['Ravi Kumar Sharma', 'Sharma Electricals'], 'sole_proprietor')).toBe(true);
    expect(namesMatch('SHARMA ELECTRICALS', ['Ravi Kumar Sharma', 'Sharma Electricals'], 'sole_proprietor')).toBe(true);
  });

  it('does NOT resolve spelling variants: those go to the AI (scenario E1)', () => {
    expect(namesMatch('SHRI LAXMI ENTERPRISES', ['Sri Lakshmi Enterprises'], 'partnership')).toBe(false);
  });

  it('never matches empty names', () => {
    expect(namesMatch('', [''])).toBe(false);
    expect(namesMatch('Acme', [undefined, '  '])).toBe(false);
  });
});

describe('nameJudgmentToCheck (rules decide what the AI verdict means)', () => {
  const base = { id: 'x.bank_holder_name', label: 'Bank account holder', fraudOnMismatch: true };

  it('same entity with enough confidence → pass, marked AI-assisted', () => {
    const c = nameJudgmentToCheck(base, { verdict: 'same_entity', confidence: 0.92, reasoning: 'Sri/Shri and Lakshmi/Laxmi are spelling variants' }, 'partnership');
    expect(c.result).toBe('pass');
    expect(c.aiAssisted).toBe(true);
    expect(c.evidence).toMatchObject({ aiVerdict: 'same_entity', aiConfidence: 0.92 });
  });

  it('low confidence → warn, even if the verdict is "same"', () => {
    const c = nameJudgmentToCheck(base, { verdict: 'same_entity', confidence: 0.6, reasoning: '' }, 'partnership');
    expect(c.result).toBe('warn');
  });

  it('unsure → warn', () => {
    expect(nameJudgmentToCheck(base, { verdict: 'unsure', confidence: 0.95, reasoning: '' }, 'company').result).toBe('warn');
  });

  it('a person holding a company account → fail with a fraud signal (scenario E3)', () => {
    const c = nameJudgmentToCheck(base, { verdict: 'individual_person', confidence: 0.9, reasoning: '' }, 'company');
    expect(c.result).toBe('fail');
    expect(c.fraudSignal).toBe(true);
  });

  it('a person holding a sole proprietor account is expected → pass', () => {
    expect(nameJudgmentToCheck(base, { verdict: 'individual_person', confidence: 0.9, reasoning: '' }, 'sole_proprietor').result).toBe('pass');
  });

  it('a different business → fail with a fraud signal', () => {
    const c = nameJudgmentToCheck(base, { verdict: 'different_entity', confidence: 0.95, reasoning: '' }, 'partnership');
    expect(c.result).toBe('fail');
    expect(c.fraudSignal).toBe(true);
  });
});

describe('look-alike letters', () => {
  it('flags a Greek Alpha hidden in a Latin name (scenario E6)', () => {
    const disguised = 'Αcme Traders'; // "Αcme" with Greek capital Alpha
    expect(scriptsUsed(disguised).sort()).toEqual(['Greek', 'Latin']);
    const c = checkHomoglyphs('legal name', disguised);
    expect(c.result).toBe('fail');
    expect(c.fraudSignal).toBe(true);
  });

  it('accepts names written in a single alphabet', () => {
    expect(checkHomoglyphs('legal name', 'Acme Traders').result).toBe('pass');
    expect(checkHomoglyphs('legal name', 'शर्मा ट्रेडर्स').result).toBe('pass');
  });
});
