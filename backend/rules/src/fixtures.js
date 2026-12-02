// Synthetic fixtures for the rule unit tests. Every vendor, PO and invoice here is invented.
/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').Invoice} Invoice
 * @typedef {import('./types.js').PurchaseOrder} PurchaseOrder
 * @typedef {import('./types.js').Vendor} Vendor
 */

/** @type {Vendor} */
export const VENDOR = Object.freeze({
  id: 'ven_northwind',
  name: 'Northwind Supplies Private Limited',
  alsoKnownAs: ['Northwind Supplies'],
  taxId: '29ABCPS4321K1ZG',
  approved: true,
  bankAccountLast4: '9012',
});

/** A 240,000.00 INR purchase order that may be invoiced in parts. @type {PurchaseOrder} */
export const PO = Object.freeze({
  id: 'po_1',
  poNumber: 'PO-2026-0417',
  vendorId: 'ven_northwind',
  vendorName: 'Northwind Supplies Private Limited',
  currency: /** @type {'INR'} */ ('INR'),
  amountMinor: 24_000_000,
  invoicedMinor: 0,
  status: /** @type {'open'} */ ('open'),
  issuedAt: '2026-03-01',
  allowPartial: true,
});

/**
 * The happy-path invoice: machine-readable, quotes its PO, and adds up.
 * 200,000.00 + 36,000.00 tax = 236,000.00, inside the PO.
 * @param {Partial<Invoice>} [overrides]
 * @returns {Invoice}
 */
export function invoice(overrides = {}) {
  return {
    invoiceNumber: 'INV-2026-0042',
    invoiceDate: '2026-04-17',
    dueDate: '2026-05-17',
    vendorName: 'Northwind Supplies Private Limited',
    vendorTaxId: '29ABCPS4321K1ZG',
    poReference: 'PO20260417',
    currency: 'INR',
    subtotalMinor: 20_000_000,
    taxMinor: 3_600_000,
    totalMinor: 23_600_000,
    bankAccountLast4: '9012',
    lineItems: [
      line({ description: 'Steel brackets, 12mm', quantity: 400, unitPriceMinor: 25_000, amountMinor: 10_000_000 }),
      line({ description: 'Mounting plates', quantity: 200, unitPriceMinor: 50_000, amountMinor: 10_000_000 }),
    ],
    ...overrides,
  };
}

/**
 * @param {Partial<import('./types.js').LineItem>} [overrides]
 * @returns {import('./types.js').LineItem}
 */
export function line(overrides = {}) {
  return {
    description: 'Item',
    quantity: 1,
    unitPriceMinor: 100,
    amountMinor: 100,
    confidence: 0.95,
    ...overrides,
  };
}

/**
 * @param {Partial<import('./types.js').Extraction>} [overrides]
 * @returns {import('./types.js').Extraction}
 */
export function extraction(overrides = {}) {
  const inv = overrides.invoice ?? invoice();
  return {
    isScanned: false,
    hiddenText: { found: false, reasons: [], snippets: [] },
    invoice: inv,
    fieldMeta: meta(0.95),
    ...overrides,
  };
}

/**
 * Uniform confidence across every watched field.
 * @param {number} confidence
 * @returns {import('./types.js').FieldMeta}
 */
export function meta(confidence) {
  const keys = ['invoiceNumber', 'invoiceDate', 'vendorName', 'currency', 'totalMinor', 'poReference', 'subtotalMinor', 'taxMinor'];
  return Object.fromEntries(keys.map((k) => [k, { confidence, provenance: { page: 1, source: /** @type {'text_layer'} */ ('text_layer') } }]));
}

/**
 * @param {Partial<Check>} [overrides]
 * @returns {Check}
 */
export function check(overrides = {}) {
  return { id: 't.check', label: 'Test check', result: 'pass', severity: 'info', reason: 'ok', ...overrides };
}
