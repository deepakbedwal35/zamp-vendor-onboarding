// GSTIN mod-36 check-digit math and state code lookup table (used by format.js, cross.js, documents.js).
const CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * GSTIN check digit (character 15), computed from the first 14 characters:
 * value of each character in 0-9A-Z (0..35), weights alternate 1,2,1,2…,
 * each product contributes floor(p/36) + p mod 36, and the check digit is
 * CHARSET[(36 - sum mod 36) mod 36].
 * [Assumption] algorithm as publicly documented; see docs/01-problem-framing.md (SR2).
 * @param {string} first14
 * @returns {string}
 */
export function gstinCheckDigit(first14) {
  if (first14.length !== 14) throw new Error('gstinCheckDigit expects 14 characters');
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const value = CHARSET.indexOf(first14.charAt(i));
    if (value < 0) throw new Error(`invalid GSTIN character at position ${i + 1}`);
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARSET.charAt((36 - (sum % 36)) % 36);
}

/**
 * @param {string} gstin
 * @returns {boolean}
 */
export function hasValidGstinChecksum(gstin) {
  if (gstin.length !== 15) return false;
  try {
    return gstinCheckDigit(gstin.slice(0, 14)) === gstin.charAt(14);
  } catch {
    return false;
  }
}

/**
 * State / UT name → GSTIN state code(s). Legacy codes kept where states were split or merged.
 * [Assumption] table to be confirmed against the official GST source (SR2).
 * @type {Record<string, string[]>}
 */
export const STATE_CODES = {
  'Jammu and Kashmir': ['01'],
  'Himachal Pradesh': ['02'],
  Punjab: ['03'],
  Chandigarh: ['04'],
  Uttarakhand: ['05'],
  Haryana: ['06'],
  Delhi: ['07'],
  Rajasthan: ['08'],
  'Uttar Pradesh': ['09'],
  Bihar: ['10'],
  Sikkim: ['11'],
  'Arunachal Pradesh': ['12'],
  Nagaland: ['13'],
  Manipur: ['14'],
  Mizoram: ['15'],
  Tripura: ['16'],
  Meghalaya: ['17'],
  Assam: ['18'],
  'West Bengal': ['19'],
  Jharkhand: ['20'],
  Odisha: ['21'],
  Chhattisgarh: ['22'],
  'Madhya Pradesh': ['23'],
  Gujarat: ['24'],
  'Dadra and Nagar Haveli and Daman and Diu': ['26', '25'],
  Maharashtra: ['27'],
  Karnataka: ['29'],
  Goa: ['30'],
  Lakshadweep: ['31'],
  Kerala: ['32'],
  'Tamil Nadu': ['33'],
  Puducherry: ['34'],
  'Andaman and Nicobar Islands': ['35'],
  Telangana: ['36'],
  'Andhra Pradesh': ['37', '28'],
  Ladakh: ['38'],
};

export const STATE_NAMES = Object.keys(STATE_CODES);

/**
 * @param {string} code
 * @returns {boolean}
 */
export function isKnownStateCode(code) {
  return Object.values(STATE_CODES).some((codes) => codes.includes(code));
}

/**
 * @param {string} code
 * @returns {string | undefined}
 */
export function stateNameForCode(code) {
  return Object.entries(STATE_CODES).find(([, codes]) => codes.includes(code))?.[0];
}
