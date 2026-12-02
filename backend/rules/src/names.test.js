import { describe, expect, it } from 'vitest';
import { checkHomoglyphs, nameJudgmentToCheck, namesMatch, normaliseName, scriptsUsed } from './names.js';

describe('normaliseName', () => {
  it('expands common abbreviations', () => {
    expect(normaliseName('Northwind Supplies Pvt Ltd')).toBe('NORTHWIND SUPPLIES PRIVATE LIMITED');
  });

  it('drops the M/s prefix', () => {
    expect(normaliseName('M/s Northwind Supplies')).toBe('NORTHWIND SUPPLIES');
  });

  it('normalises ampersands and punctuation', () => {
    expect(normaliseName('Patel & Sons, Co.')).toBe('PATEL AND SONS COMPANY');
  });
});

describe('namesMatch', () => {
  it('matches across abbreviation and prefix differences', () => {
    expect(namesMatch('M/s Northwind Supplies Pvt. Ltd.', ['Northwind Supplies Private Limited'])).toBe(true);
  });

  it('does not match a different business', () => {
    expect(namesMatch('Contoso Trading', ['Northwind Supplies'])).toBe(false);
  });

  it('ignores blank candidates', () => {
    expect(namesMatch('Northwind', ['', undefined])).toBe(false);
  });
});

describe('nameJudgmentToCheck', () => {
  const base = { id: 'vendor.name', label: 'Vendor name on invoice', fraudOnMismatch: true };

  it('passes a confident same-entity verdict and marks it AI-assisted', () => {
    const c = nameJudgmentToCheck(base, { verdict: 'same_entity', confidence: 0.94, reasoning: 'trading name' });
    expect(c.result).toBe('pass');
    expect(c.aiAssisted).toBe(true);
  });

  it('will not settle the comparison below the confidence threshold', () => {
    const c = nameJudgmentToCheck(base, { verdict: 'same_entity', confidence: 0.6, reasoning: 'maybe' });
    expect(c.result).toBe('warn');
  });

  it('treats an explicit unsure as unsettled however confident the model claims to be', () => {
    const c = nameJudgmentToCheck(base, { verdict: 'unsure', confidence: 0.99, reasoning: 'cannot tell' });
    expect(c.result).toBe('warn');
  });

  it('fails a different-entity verdict as a fraud signal', () => {
    const c = nameJudgmentToCheck(base, { verdict: 'different_entity', confidence: 0.95, reasoning: 'unrelated' });
    expect(c.result).toBe('fail');
    expect(c.fraudSignal).toBe(true);
  });
});

describe('checkHomoglyphs', () => {
  it('passes a single-alphabet name', () => {
    expect(checkHomoglyphs('vendor name', 'Northwind Supplies').result).toBe('pass');
  });

  it('rejects a name disguised with look-alike letters from another alphabet', () => {
    // The first letter here is a Cyrillic Е, not a Latin E.
    const c = checkHomoglyphs('vendor name', 'Еnterprise Supplies');
    expect(c.result).toBe('fail');
    expect(c.severity).toBe('critical');
    expect(c.fraudSignal).toBe(true);
  });

  it('names the scripts it found', () => {
    expect(scriptsUsed('Еnterprise')).toEqual(expect.arrayContaining(['Cyrillic', 'Latin']));
  });
});
