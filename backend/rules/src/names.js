// Name normalisation, AI judgment-to-check mapping, and homoglyph detection (used by documents.js, runner.js, pipeline).
import { fail, pass, warn } from './check.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').EntityType} EntityType
 * @typedef {import('./types.js').NameJudgment} NameJudgment
 * @typedef {import('./types.js').NameVerdict} NameVerdict
 */

/** @type {Record<string, string>} */
const EXPANSIONS = {
  PVT: 'PRIVATE',
  LTD: 'LIMITED',
  CO: 'COMPANY',
  CORP: 'CORPORATION',
};
const LEADING_PREFIXES = ['M S', 'MESSRS', 'MS']; // "M/S" becomes "M S" once punctuation is removed
const PERSONAL_HONORIFICS = ['SHRI', 'SRI', 'SMT', 'MR', 'MRS', 'MS', 'DR'];

/**
 * Deterministic name normalisation (spec §9.4). Never resolves spelling variants: that is the AI's job.
 * @param {string} raw
 * @param {EntityType} [entityType]
 * @returns {string}
 */
export function normaliseName(raw, entityType) {
  let s = raw.normalize('NFKC').toUpperCase().replace(/&/g, ' AND ');
  s = s.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  for (const prefix of LEADING_PREFIXES) {
    if (s.startsWith(prefix + ' ')) {
      s = s.slice(prefix.length + 1);
      break;
    }
  }
  let tokens = s
    .split(' ')
    .filter(Boolean)
    .map((t) => EXPANSIONS[t] ?? t);
  if (entityType === 'sole_proprietor') {
    while (tokens.length > 1 && PERSONAL_HONORIFICS.includes(tokens[0])) tokens = tokens.slice(1);
  }
  return tokens.join(' ');
}

/**
 * True when the name equals any candidate after normalisation. Otherwise the comparison is ambiguous.
 * @param {string} name
 * @param {Array<string | undefined>} candidates
 * @param {EntityType} [entityType]
 * @returns {boolean}
 */
export function namesMatch(name, candidates, entityType) {
  const target = normaliseName(name, entityType);
  if (!target) return false;
  return candidates.some(
    (c) => c !== undefined && c.trim() !== '' && normaliseName(c, entityType) === target,
  );
}

/**
 * Turn the AI's answer to "are these the same holder?" into a Check (spec §10.2).
 * The rules, not the AI, decide what each verdict means.
 * @param {{ id: string, label: string, fraudOnMismatch: boolean, evidence?: Record<string, unknown> }} base
 * @param {NameJudgment} judgment
 * @param {EntityType} entityType
 * @param {number} [threshold]
 * @returns {Check}
 */
export function nameJudgmentToCheck(base, judgment, entityType, threshold = 0.8) {
  const { id, label, fraudOnMismatch } = base;
  const evidence = {
    ...base.evidence,
    aiVerdict: judgment.verdict,
    aiConfidence: judgment.confidence,
    aiReasoning: judgment.reasoning,
  };
  const ownershipAction =
    'Please upload a bank letter or statement that shows the account is held by your business.';

  if (judgment.confidence < threshold || judgment.verdict === 'unsure') {
    return warn(
      id,
      label,
      `The names differ and the AI was not confident enough (${judgment.confidence.toFixed(2)}) to say whether they are the same holder.`,
      ownershipAction,
      { evidence, aiAssisted: true },
    );
  }
  switch (judgment.verdict) {
    case 'same_entity':
      return pass(
        id,
        label,
        `The names are written differently, but the AI judged them to be the same holder: ${judgment.reasoning}`,
        { evidence, aiAssisted: true },
      );
    case 'individual_person':
      if (entityType === 'sole_proprietor') {
        return pass(
          id,
          label,
          'The account is held by an individual, which is expected for a sole proprietor.',
          { evidence, aiAssisted: true },
        );
      }
      return fail(
        id,
        label,
        'fixable',
        'The account appears to be held by a person, not by the business.',
        ownershipAction,
        { evidence, aiAssisted: true, fraudSignal: fraudOnMismatch },
      );
    case 'different_entity':
      return fail(
        id,
        label,
        'fixable',
        'The names appear to belong to a different business.',
        ownershipAction,
        { evidence, aiAssisted: true, fraudSignal: fraudOnMismatch },
      );
  }
}

const SCRIPTS = Object.freeze(['Latin', 'Greek', 'Cyrillic', 'Devanagari', 'Arabic', 'Han']);
const SCRIPT_RES = SCRIPTS.map((s) => /** @type {const} */ ([s, new RegExp('\\p{Script=' + s + '}', 'u')]));

/**
 * Writing systems used by the letters of a string, e.g. "Αcme" (Greek Α) → Greek + Latin.
 * @param {string} text
 * @returns {string[]}
 */
export function scriptsUsed(text) {
  /** @type {Set<string>} */
  const found = new Set();
  for (const ch of text.normalize('NFKC')) {
    if (!/\p{L}/u.test(ch)) continue;
    found.add(SCRIPT_RES.find(([, re]) => re.test(ch))?.[0] ?? 'Other');
  }
  return [...found];
}

/**
 * Look-alike letters from another alphabet hidden in a name (spec §9.3, P1).
 * @param {string} fieldLabel
 * @param {string} value
 * @returns {Check}
 */
export function checkHomoglyphs(fieldLabel, value) {
  const id = 'fraud.homoglyph';
  const label = `Look-alike letters in ${fieldLabel}`;
  const scripts = scriptsUsed(value);
  return scripts.length <= 1
    ? pass(id, label, `The ${fieldLabel} uses a single alphabet.`)
    : fail(
        id,
        label,
        'fixable',
        `The ${fieldLabel} mixes letters from different alphabets (${scripts.join(', ')}), a known way to disguise a name.`,
        `Please retype the ${fieldLabel} using plain English letters.`,
        { fraudSignal: true, evidence: { scripts } },
      );
}
