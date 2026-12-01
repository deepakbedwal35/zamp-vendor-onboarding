/** ABCPS4321K → ABCPS****K */
export function maskPan(pan: string): string {
  return pan.length === 10 ? `${pan.slice(0, 5)}****${pan.slice(9)}` : '****';
}

/** 123456789012 → XXXXXXXX9012 (only the last 4 digits stay visible) */
export function maskAccount(account: string): string {
  return account.length <= 4 ? 'XXXX' : `${'X'.repeat(account.length - 4)}${account.slice(-4)}`;
}

/** 29ABCPS4321K1ZG → 29ABCPS****K1ZG (masks the digits of the embedded PAN) */
export function maskGstin(gstin: string): string {
  return gstin.length === 15 ? `${gstin.slice(0, 7)}****${gstin.slice(11)}` : '****';
}
