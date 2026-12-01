// Synthetic HAPPY_FORM and check() test fixtures (used by *.test.js).
/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').MerchantForm} MerchantForm
 */

/**
 * Synthetic happy-path merchant (scenario H). Fictional person; identifiers are made up
 * (the GSTIN check digit was computed by hand: 29ABCPS4321K1Z → G).
 * @type {MerchantForm}
 */
export const HAPPY_FORM = {
  legalName: 'Ravi Kumar Sharma',
  tradeName: 'Sharma Electricals',
  entityType: 'sole_proprietor',
  addressLine: '12 Example Road',
  city: 'Bengaluru',
  state: 'Karnataka',
  pinCode: '560001',
  contactName: 'Ravi Kumar Sharma',
  contactEmail: 'ravi@example.com',
  gstin: '29ABCPS4321K1ZG',
  pan: 'ABCPS4321K',
  bankAccountHolder: 'RAVI KUMAR SHARMA',
  bankAccountNumber: '123456789012',
  ifsc: 'ABCD0123456',
};

/**
 * @param {Partial<Check>} [overrides]
 * @returns {Check}
 */
export function check(overrides = {}) {
  return { id: 't.check', label: 'Test check', result: 'pass', severity: 'info', reason: 'ok', ...overrides };
}
