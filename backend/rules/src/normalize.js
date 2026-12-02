// Turns the AI service's raw reading of a PDF into a clean Invoice plus per-field metadata.
// Deliberately conservative: anything it cannot parse unambiguously becomes null, so a later
// rule records "not read" rather than deciding on an invented value.
import { POLICY } from './policy.js';
import { detectCurrency, parseAmountMinor } from './money.js';

/**
 * @typedef {import('./types.js').Currency} Currency
 * @typedef {import('./types.js').FieldMeta} FieldMeta
 * @typedef {import('./types.js').Invoice} Invoice
 * @typedef {import('./types.js').LineItem} LineItem
 * @typedef {import('./types.js').Provenance} Provenance
 */

/**
 * @typedef {Object} RawField
 * @property {unknown} [value]
 * @property {number} [confidence]
 * @property {Provenance} [provenance]
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Unambiguous written-out formats we accept in addition to ISO. */
const DMY = /^(\d{1,2})[/\- .](\d{1,2})[/\- .](\d{2,4})$/;
const MONTH_NAMES = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun',
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
];
const DMONY = /^(\d{1,2})[\- ]([A-Za-z]{3,9})[\- ,]+(\d{4})$/;
const MONDY = /^([A-Za-z]{3,9})[\- ]+(\d{1,2})[\- ,]+(\d{4})$/;

/**
 * Parse a printed date to ISO yyyy-mm-dd.
 *
 * A purely numeric date where both the first and second parts could be a month
 * (e.g. "03/04/2026") is genuinely ambiguous between conventions, so it is
 * returned as null and a rule asks a human rather than guessing a convention.
 *
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function parseDateIso(raw) {
  if (!raw) return null;
  const s = String(raw).normalize('NFKC').trim();
  if (!s) return null;

  const iso = ISO_DATE.exec(s);
  if (iso) return validIso(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const dmony = DMONY.exec(s);
  if (dmony) {
    const month = MONTH_NAMES.indexOf(dmony[2].slice(0, 3).toLowerCase()) + 1;
    return month ? validIso(Number(dmony[3]), month, Number(dmony[1])) : null;
  }

  const mondy = MONDY.exec(s);
  if (mondy) {
    const month = MONTH_NAMES.indexOf(mondy[1].slice(0, 3).toLowerCase()) + 1;
    return month ? validIso(Number(mondy[3]), month, Number(mondy[2])) : null;
  }

  const dmy = DMY.exec(s);
  if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    const year = Number(dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3]);
    if (a > 12 && b <= 12) return validIso(year, b, a); // day-first
    if (b > 12 && a <= 12) return validIso(year, a, b); // month-first
    return null; // both plausible as a month: ambiguous, do not guess
  }
  return null;
}

/**
 * @param {number} y
 * @param {number} m
 * @param {number} d
 * @returns {string | null}
 */
function validIso(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Normalise a PO reference for comparison: upper-case, separators removed.
 * "po-2026/0417" and "PO 2026 0417" both become "PO20260417".
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function normalisePoRef(raw) {
  if (!raw) return null;
  const s = String(raw).normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s || null;
}

/**
 * Normalise an invoice number for duplicate comparison. Keeps alphanumerics only,
 * so "INV-0042" and "INV 0042" are recognised as the same number.
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function normaliseInvoiceNumber(raw) {
  if (!raw) return null;
  const s = String(raw).normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s || null;
}

/**
 * Read one raw field, dropping the value when the model's confidence is below the floor.
 * @template T
 * @param {RawField | undefined} field
 * @param {(v: unknown) => T | null} parse
 * @returns {{ value: T | null, confidence: number, provenance?: Provenance }}
 */
function read(field, parse) {
  const confidence = typeof field?.confidence === 'number' ? clamp01(field.confidence) : 0;
  if (!field || field.value === null || field.value === undefined || field.value === '') {
    return { value: null, confidence: 0, provenance: field?.provenance };
  }
  if (confidence < POLICY.aiConfidence.fieldFloor) {
    // Read, but too uncertain to use. Kept out of the invoice; the confidence is
    // retained so the reviewer can see the model did see something here.
    return { value: null, confidence, provenance: field.provenance };
  }
  return { value: parse(field.value), confidence, provenance: field.provenance };
}

/** @param {number} n */
const clamp01 = (n) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/** @param {unknown} v */
const asText = (v) => {
  const s = String(v).normalize('NFKC').replace(/\s+/g, ' ').trim();
  return s || null;
};

/**
 * Normalise one raw line-item row.
 * @param {Record<string, RawField> & { confidence?: number }} row
 * @returns {LineItem}
 */
function normaliseLine(row) {
  const description = read(row.description, asText);
  const quantity = read(row.quantity, (v) => {
    const n = Number(String(v).replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : null;
  });
  const unitPrice = read(row.unitPrice, (v) => parseAmountMinor(/** @type {string} */ (v)));
  const amount = read(row.amount, (v) => parseAmountMinor(/** @type {string} */ (v)));
  const taxRate = read(row.taxRate, (v) => {
    const n = Number(String(v).replace(/[^\d.]/g, ''));
    return Number.isFinite(n) ? n : null;
  });
  const confidences = [description, quantity, unitPrice, amount].map((f) => f.confidence);
  return {
    description: description.value ?? '(no description)',
    quantity: quantity.value,
    unitPriceMinor: unitPrice.value,
    amountMinor: amount.value,
    taxRate: taxRate.value ?? undefined,
    taxInclusive: row.taxInclusive?.value === true || undefined,
    confidence: Math.min(...confidences.filter((c) => c > 0), 1),
    provenance: amount.provenance ?? description.provenance,
  };
}

/**
 * Build a clean Invoice and its field metadata from the AI service's raw fields.
 * @param {Record<string, RawField>} fields
 * @param {Array<Record<string, RawField>>} [rawLines]
 * @returns {{ invoice: Invoice, fieldMeta: FieldMeta }}
 */
export function normaliseExtraction(fields, rawLines = []) {
  const invoiceNumber = read(fields.invoiceNumber, asText);
  const invoiceDate = read(fields.invoiceDate, (v) => parseDateIso(/** @type {string} */ (v)));
  const dueDate = read(fields.dueDate, (v) => parseDateIso(/** @type {string} */ (v)));
  const vendorName = read(fields.vendorName, asText);
  const vendorTaxId = read(fields.vendorTaxId, (v) => asText(v)?.replace(/\s/g, '').toUpperCase() ?? null);
  const poReference = read(fields.poReference, (v) => normalisePoRef(/** @type {string} */ (v)));
  const subtotal = read(fields.subtotal, (v) => parseAmountMinor(/** @type {string} */ (v)));
  const tax = read(fields.tax, (v) => parseAmountMinor(/** @type {string} */ (v)));
  const total = read(fields.total, (v) => parseAmountMinor(/** @type {string} */ (v)));
  const bankLast4 = read(fields.bankAccountLast4, (v) => {
    const digits = String(v).replace(/\D/g, '');
    return digits.length >= 4 ? digits.slice(-4) : null;
  });

  // Currency may be stated as a code or implied by a symbol on the total.
  const currencyField = read(fields.currency, (v) => detectCurrency(String(v)));
  const currency = currencyField.value
    ?? detectCurrency(String(fields.total?.value ?? ''))
    ?? detectCurrency(String(fields.subtotal?.value ?? ''));

  const lineItems = rawLines.map(normaliseLine);

  /** @type {FieldMeta} */
  const fieldMeta = {};
  /** @type {Array<[string, { confidence: number, provenance?: Provenance }]>} */
  const entries = [
    ['invoiceNumber', invoiceNumber],
    ['invoiceDate', invoiceDate],
    ['dueDate', dueDate],
    ['vendorName', vendorName],
    ['vendorTaxId', vendorTaxId],
    ['poReference', poReference],
    ['currency', currencyField],
    ['subtotalMinor', subtotal],
    ['taxMinor', tax],
    ['totalMinor', total],
    ['bankAccountLast4', bankLast4],
  ];
  for (const [key, f] of entries) {
    fieldMeta[key] = { confidence: f.confidence, provenance: f.provenance };
  }

  return {
    invoice: {
      invoiceNumber: invoiceNumber.value,
      invoiceDate: invoiceDate.value,
      dueDate: dueDate.value,
      vendorName: vendorName.value,
      vendorTaxId: vendorTaxId.value,
      poReference: poReference.value,
      currency,
      subtotalMinor: subtotal.value,
      taxMinor: tax.value,
      totalMinor: total.value,
      lineItems,
      bankAccountLast4: bankLast4.value,
    },
    fieldMeta,
  };
}

/**
 * Fields that must be present before the invoice can be processed at all.
 * @type {Array<[keyof Invoice, string]>}
 */
export const REQUIRED_INVOICE_FIELDS = Object.freeze([
  ['invoiceNumber', 'invoice number'],
  ['invoiceDate', 'invoice date'],
  ['vendorName', 'vendor name'],
  ['currency', 'currency'],
  ['totalMinor', 'invoice total'],
]);
