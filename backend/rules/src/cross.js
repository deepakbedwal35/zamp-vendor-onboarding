// Cross-field rules: GSTIN-PAN match, GSTIN state-address match, PAN entity type (used by runner.js).
import { fail, pass } from './check.js';
import { STATE_CODES, stateNameForCode } from './gstin.js';
import { maskPan } from './mask.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').EntityType} EntityType
 */

/**
 * Characters 3–12 of a GSTIN are the holder's PAN. Assumes both formats passed.
 * @param {string} gstin
 * @param {string} pan
 * @returns {Check}
 */
export function checkGstinPanMatch(gstin, pan) {
  const id = 'x.gstin_pan';
  const label = 'PAN inside GSTIN matches PAN';
  const embedded = gstin.slice(2, 12);
  return embedded === pan
    ? pass(id, label, 'The PAN matches characters 3–12 of the GSTIN.')
    : fail(id, label, 'fixable', 'The GSTIN contains a different PAN from the one entered on the form.',
        'Please check your PAN and GSTIN. They belong to different taxpayers.',
        { evidence: { pan: maskPan(pan), panInGstin: maskPan(embedded) } });
}

/**
 * The GSTIN state code must belong to the state in the address. Assumes the GSTIN format passed.
 * @param {string} gstin
 * @param {string} state
 * @returns {Check}
 */
export function checkGstinStateMatchesAddress(gstin, state) {
  const id = 'x.gstin_state_address';
  const label = 'GSTIN state matches address';
  const code = gstin.slice(0, 2);
  const expected = STATE_CODES[state];
  if (expected?.includes(code)) {
    return pass(id, label, `The GSTIN state code ${code} belongs to ${state}.`);
  }
  const gstinState = stateNameForCode(code) ?? 'an unknown state';
  return fail(id, label, 'fixable', `The GSTIN is registered in ${gstinState} (code ${code}), but the address says ${state}.`,
    'Your GSTIN and your business address are in different states. Please give the address registered for this GSTIN.',
    { evidence: { gstinStateCode: code, gstinState, addressState: state } });
}

/** @type {Record<EntityType, { char: string, label: string }>} */
const PAN_HOLDER_TYPE = {
  sole_proprietor: { char: 'P', label: 'an individual' },
  partnership: { char: 'F', label: 'a firm' },
  company: { char: 'C', label: 'a company' },
};

/**
 * The 4th character of a PAN shows the holder type. [Assumption] SR3. Assumes the PAN format passed.
 * @param {string} pan
 * @param {EntityType} entityType
 * @returns {Check}
 */
export function checkPanEntityType(pan, entityType) {
  const id = 'x.pan_entity_type';
  const label = 'PAN type matches business type';
  const expected = PAN_HOLDER_TYPE[entityType];
  const actual = pan.charAt(3);
  return actual === expected.char
    ? pass(id, label, `The PAN belongs to ${expected.label}, which matches the business type.`)
    : fail(id, label, 'fixable', `A ${entityType.replace('_', ' ')} should have a PAN whose 4th character is ${expected.char}, but this PAN has ${actual}.`,
        'The PAN you entered does not match your business type. Please check both.',
        { evidence: { pan: maskPan(pan), fourthCharacter: actual, expected: expected.char, entityType } });
}
