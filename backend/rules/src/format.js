// Regex and checksum format checks for GSTIN, PAN, IFSC, bank account, and PIN (used by runner.js).
import { fail, pass } from './check.js';
import { hasValidGstinChecksum, isKnownStateCode } from './gstin.js';
import { maskAccount, maskGstin, maskPan } from './mask.js';

/**
 * @typedef {import('./types.js').Check} Check
 */

export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const ACCOUNT_RE = /^\d{9,18}$/;
export const PIN_RE = /^[1-9]\d{5}$/;

/**
 * @param {string} gstin
 * @returns {Check}
 */
export function checkGstinFormat(gstin) {
  const id = 'in.gstin.format';
  const label = 'GSTIN format';
  return GSTIN_RE.test(gstin)
    ? pass(id, label, 'The GSTIN has the expected 15-character structure.')
    : fail(id, label, 'fixable', 'The GSTIN does not have the expected 15-character structure.',
        'Please check your GSTIN. It should be 15 characters, for example 29ABCDE1234F1Z5.',
        { evidence: { length: gstin.length } });
}

/**
 * Assumes the format already passed. A form typo is a fix, not fraud.
 * @param {string} gstin
 * @returns {Check}
 */
export function checkGstinChecksum(gstin) {
  const id = 'in.gstin.checksum';
  const label = 'GSTIN check digit';
  return hasValidGstinChecksum(gstin)
    ? pass(id, label, 'The last character of the GSTIN is a valid check digit.')
    : fail(id, label, 'fixable', 'The GSTIN check digit is wrong, so at least one character is mistyped.',
        'Your GSTIN looks mistyped. Please copy it exactly from your GST registration certificate.',
        { evidence: { gstin: maskGstin(gstin) } });
}

/**
 * Assumes the format already passed.
 * @param {string} gstin
 * @returns {Check}
 */
export function checkGstinStateCode(gstin) {
  const id = 'in.gstin.state_code';
  const label = 'GSTIN state code';
  const code = gstin.slice(0, 2);
  return isKnownStateCode(code)
    ? pass(id, label, `The GSTIN starts with a valid state code (${code}).`)
    : fail(id, label, 'fixable', `The GSTIN starts with ${code}, which is not a valid state code.`,
        'The first two digits of your GSTIN should be your state code. Please check them.',
        { evidence: { code } });
}

/**
 * @param {string} pan
 * @returns {Check}
 */
export function checkPanFormat(pan) {
  const id = 'in.pan.format';
  const label = 'PAN format';
  return PAN_RE.test(pan)
    ? pass(id, label, 'The PAN has the expected 10-character structure.')
    : fail(id, label, 'fixable', 'The PAN does not have the expected structure (5 letters, 4 digits, 1 letter).',
        'Please check your PAN. It should look like ABCDE1234F.', { evidence: { pan: maskPan(pan) } });
}

/**
 * @param {string} ifsc
 * @returns {Check}
 */
export function checkIfscFormat(ifsc) {
  const id = 'in.ifsc.format';
  const label = 'IFSC format';
  return IFSC_RE.test(ifsc)
    ? pass(id, label, 'The IFSC has the expected 11-character structure.')
    : fail(id, label, 'fixable', 'The IFSC does not have the expected structure (4 letters, 0, 6 letters or digits).',
        'Please check your bank IFSC. It is printed on your cheque book, for example HDFC0001234.',
        { evidence: { ifsc } });
}

/**
 * @param {string} account
 * @returns {Check}
 */
export function checkBankAccountFormat(account) {
  const id = 'in.bank_account.format';
  const label = 'Bank account number format';
  return ACCOUNT_RE.test(account)
    ? pass(id, label, 'The account number is 9 to 18 digits long.')
    : fail(id, label, 'fixable', 'The account number should be 9 to 18 digits.',
        'Please check your bank account number. It should contain digits only.',
        { evidence: { account: maskAccount(account), length: account.length } });
}

/**
 * @param {string} pin
 * @returns {Check}
 */
export function checkPinFormat(pin) {
  const id = 'in.pin.format';
  const label = 'PIN code format';
  return PIN_RE.test(pin)
    ? pass(id, label, 'The PIN code is a valid 6-digit code.')
    : fail(id, label, 'fixable', 'The PIN code should be 6 digits and cannot start with 0.',
        'Please check your PIN code.', { evidence: { pin } });
}
