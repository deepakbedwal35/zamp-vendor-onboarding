// Currency-aware money parsing, formatting and comparison (used by every rule that touches an amount).
// Money is carried as integer minor units so no rule performs floating-point arithmetic on money.

/**
 * @typedef {import('./types.js').Currency} Currency
 */

/** Symbols and codes we recognise on an invoice, mapped to a currency code. */
const CURRENCY_HINTS = Object.freeze([
  [/(?:₹|\bINR\b|\bRs\.?\b|\bRUPEES?\b)/iu, 'INR'],
  [/(?:\$|\bUSD\b|\bUS\s?DOLLARS?\b)/iu, 'USD'],
]);

/**
 * Detect the currency named in a string. Returns null rather than guessing.
 * A string naming two currencies is ambiguous and also returns null.
 * @param {string | null | undefined} text
 * @returns {Currency | null}
 */
export function detectCurrency(text) {
  if (!text) return null;
  const hits = CURRENCY_HINTS.filter(([re]) => re.test(text)).map(([, code]) => code);
  return hits.length === 1 ? /** @type {Currency} */ (hits[0]) : null;
}

/**
 * Parse a printed amount into integer minor units.
 *
 * Handles both separator conventions by reading the *last* separator as the decimal
 * point when it is followed by exactly two digits: "1,234.56" and "1.234,56" both
 * give 123456. Returns null when the text is not a single unambiguous amount, so a
 * caller can record "not read" instead of inventing a number.
 *
 * @param {string | number | null | undefined} raw
 * @returns {number | null}
 */
export function parseAmountMinor(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw * 100) : null;
  }
  let s = raw.normalize('NFKC').trim();
  if (!s) return null;

  // A trailing or leading minus, or accounting-style parentheses, mean a negative amount.
  const negative = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
  s = s.replace(/[()]/g, '').replace(/^-|-$/g, '');

  // Drop currency symbols, codes and spaces; keep digits and separators only.
  s = s.replace(/[^\d.,]/gu, '');
  if (!/\d/.test(s)) return null;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  const lastSep = Math.max(lastDot, lastComma);
  let whole = s;
  let frac = '';
  if (lastSep !== -1) {
    const tail = s.slice(lastSep + 1);
    // Exactly two trailing digits -> that separator was the decimal point.
    // Three digits -> it was a thousands separator and the amount is whole.
    if (/^\d{2}$/.test(tail)) {
      whole = s.slice(0, lastSep);
      frac = tail;
    }
  }
  whole = whole.replace(/[.,]/g, '');
  if (!/^\d+$/.test(whole)) return null;
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0') || 0);
  if (!Number.isSafeInteger(minor)) return null;
  return negative ? -minor : minor;
}

/**
 * Format minor units for a human, e.g. 123456 INR -> "1,234.56 INR".
 * @param {number | null | undefined} minor
 * @param {string | null} [currency]
 * @returns {string}
 */
export function formatMinor(minor, currency = null) {
  if (minor === null || minor === undefined) return '—';
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  const major = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, '0');
  const grouped = major.toLocaleString('en-US');
  return `${sign}${grouped}.${cents}${currency ? ` ${currency}` : ''}`;
}

/**
 * Absolute difference between two amounts, in minor units.
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
export function diffMinor(a, b) {
  return Math.abs(a - b);
}

/**
 * Difference as a fraction of the reference amount. Returns null when the
 * reference is zero, because a percentage of zero has no meaning.
 * @param {number} actual
 * @param {number} reference
 * @returns {number | null}
 */
export function variance(actual, reference) {
  if (reference === 0) return null;
  return Math.abs(actual - reference) / Math.abs(reference);
}

/**
 * Render a fraction as a percentage string, e.g. 0.0234 -> "2.34%".
 * @param {number | null} fraction
 * @returns {string}
 */
export function formatPercent(fraction) {
  return fraction === null ? '—' : `${(fraction * 100).toFixed(2)}%`;
}
