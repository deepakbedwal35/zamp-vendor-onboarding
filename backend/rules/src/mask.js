// Masking for values that must not be stored or displayed in full (used by rules and api/views).

/**
 * 123456789012 -> XXXXXXXX9012. Only the last four digits stay visible, which is
 * enough to compare an invoice against the account on file without holding the
 * account number itself.
 * @param {string} account
 * @returns {string}
 */
export function maskAccount(account) {
  const digits = account.replace(/\s/g, '');
  return digits.length <= 4 ? 'XXXX' : `${'X'.repeat(digits.length - 4)}${digits.slice(-4)}`;
}

/**
 * The last four digits of an account number, or null when there are not four.
 * @param {string | null | undefined} account
 * @returns {string | null}
 */
export function accountLast4(account) {
  if (!account) return null;
  const digits = String(account).replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/**
 * A tax identifier, partially hidden: 29ABCPS4321K1ZG -> 29ABCPS****K1ZG.
 * @param {string} taxId
 * @returns {string}
 */
export function maskTaxId(taxId) {
  const s = taxId.replace(/\s/g, '');
  if (s.length < 8) return '****';
  return `${s.slice(0, 7)}${'*'.repeat(4)}${s.slice(11)}`;
}
