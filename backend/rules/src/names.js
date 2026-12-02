// Vendor-name normalisation, AI judgment-to-check mapping, and look-alike letter
// detection (used by vendors.js, matching.js and the pipeline).
import { fail, pass, warn } from './check.js';
import { POLICY } from './policy.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').NameJudgment} NameJudgment
 */

/** Common abbreviations expanded so "Pvt Ltd" and "Private Limited" normalise alike. */
const EXPANSIONS = Object.freeze({
  PVT: 'PRIVATE',
  PVTE: 'PRIVATE',
  LTD: 'LIMITED',
  LTDE: 'LIMITED',
  CO: 'COMPANY',
  CORP: 'CORPORATION',
  INC: 'INCORPORATED',
  LLP: 'LLP',
  INTL: 'INTERNATIONAL',
  ENTP: 'ENTERPRISES',
  ENT: 'ENTERPRISES',
  IND: 'INDUSTRIES',
  MFG: 'MANUFACTURING',
  TECH: 'TECHNOLOGIES',
  SVCS: 'SERVICES',
  SOLN: 'SOLUTIONS',
});

/** "M/S Northwind" is the same business as "Northwind". */
const LEADING_PREFIXES = Object.freeze(['M S', 'MESSRS', 'MS']);

/**
 * Deterministic name normalisation. Never resolves spelling variants or word order:
 * that judgment is the AI's, and the rules decide what to do with its answer.
 * @param {string} raw
 * @returns {string}
 */
export function normaliseName(raw) {
  let s = raw.normalize('NFKC').toUpperCase().replace(/&/g, ' AND ');
  s = s.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  for (const prefix of LEADING_PREFIXES) {
    if (s.startsWith(`${prefix} `)) {
      s = s.slice(prefix.length + 1);
      break;
    }
  }
  return s
    .split(' ')
    .filter(Boolean)
    .map((t) => EXPANSIONS[/** @type {keyof typeof EXPANSIONS} */ (t)] ?? t)
    .join(' ');
}

/**
 * True when the name equals any candidate after normalisation.
 * Anything else is ambiguous and goes to the AI judge, not to a guess.
 * @param {string} name
 * @param {Array<string | undefined>} candidates
 * @returns {boolean}
 */
export function namesMatch(name, candidates) {
  const target = normaliseName(name);
  if (!target) return false;
  return candidates.some((c) => c !== undefined && c.trim() !== '' && normaliseName(c) === target);
}

/**
 * Turn the AI's answer to "are these the same vendor?" into a Check.
 *
 * The AI never decides anything here. It supplies a verdict and a confidence; this
 * function — plain code, unit tested — maps that to an outcome, and marks the check
 * aiDecided so the decision policy knows a human must confirm any approval that
 * rested on it.
 *
 * @param {{ id: string, label: string, fraudOnMismatch: boolean, evidence?: Record<string, unknown> }} base
 * @param {NameJudgment} judgment
 * @param {number} [threshold]
 * @returns {Check}
 */
export function nameJudgmentToCheck(base, judgment, threshold = POLICY.aiConfidence.nameVerdict) {
  const { id, label, fraudOnMismatch } = base;
  const evidence = {
    ...base.evidence,
    aiVerdict: judgment.verdict,
    aiConfidence: judgment.confidence,
    aiReasoning: judgment.reasoning,
  };
  const action = 'Please confirm the business name on the invoice matches your registered vendor name, or send us an updated name on file.';

  if (judgment.confidence < threshold || judgment.verdict === 'unsure') {
    return warn(id, label,
      `The names differ and the AI was not confident enough (${judgment.confidence.toFixed(2)}) to say whether they are the same vendor.`,
      action, { evidence, aiAssisted: true, aiDecided: true });
  }
  if (judgment.verdict === 'same_entity') {
    return pass(id, label,
      `The names are written differently, but the AI judged them to be the same vendor: ${judgment.reasoning}`,
      { evidence, aiAssisted: true, aiDecided: true });
  }
  return fail(id, label, 'fixable',
    'The name on the invoice appears to belong to a different business from the vendor on the purchase order.',
    action, { evidence, aiAssisted: true, aiDecided: true, fraudSignal: fraudOnMismatch });
}

const SCRIPTS = Object.freeze(['Latin', 'Greek', 'Cyrillic', 'Devanagari', 'Arabic', 'Han']);
const SCRIPT_RES = SCRIPTS.map((s) => /** @type {const} */ ([s, new RegExp(`\\p{Script=${s}}`, 'u')]));

/**
 * Writing systems used by the letters of a string, e.g. "Αcme" (Greek Α) -> Greek + Latin.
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
 * Look-alike letters from another alphabet hidden in a name — a known way to make a
 * fraudulent vendor name pass a glance, and a string comparison, as the real one.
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
    : fail(id, label, 'critical',
        `The ${fieldLabel} mixes letters from different alphabets (${scripts.join(', ')}), a known way to disguise a name as another vendor's.`,
        `Please resend the invoice with the ${fieldLabel} in plain English letters.`,
        { fraudSignal: true, evidence: { scripts, value } });
}
