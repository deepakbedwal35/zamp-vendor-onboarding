// Sensitive identifier masking for PAN, GSTIN, and bank accounts (used by rules and api/views).
/**
 * ABCPS4321K → ABCPS****K
 * @param {string} pan
 * @returns {string}
 */
export function maskPan(pan) {
  return pan.length === 10 ? `${pan.slice(0, 5)}****${pan.slice(9)}` : '****';
}

/**
 * 123456789012 → XXXXXXXX9012 (only the last 4 digits stay visible)
 * @param {string} account
 * @returns {string}
 */
export function maskAccount(account) {
  return account.length <= 4 ? 'XXXX' : `${'X'.repeat(account.length - 4)}${account.slice(-4)}`;
}

/**
 * 29ABCPS4321K1ZG → 29ABCPS****K1ZG (masks the digits of the embedded PAN)
 * @param {string} gstin
 * @returns {string}
 */
export function maskGstin(gstin) {
  return gstin.length === 15 ? `${gstin.slice(0, 7)}****${gstin.slice(11)}` : '****';
}
