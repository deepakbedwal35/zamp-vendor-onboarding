// The synthetic vendor master and PO register the matcher reads.
//
// This is reference data, not test data: the process cannot match an invoice without
// it. Every vendor, purchase order and amount here is invented. Seeding is idempotent
// (ON CONFLICT DO NOTHING), so restarting the API never duplicates or resets a PO
// whose balance has already moved.
//
// The PO amounts are chosen so the designed edge cases are reachable with the sample
// invoices in samples/ — see docs/09-testing-and-evaluation.md.
import { insertPo } from '../repositories/purchase_orders.js';
import { insertVendor } from '../repositories/vendors.js';

/**
 * @typedef {import('../types.js').Db} Db
 */

/** Fixed ids so the samples, the seed and the docs can refer to the same rows. */
export const VENDORS = Object.freeze([
  {
    id: 'ven_northwind',
    name: 'Northwind Supplies Private Limited',
    // The variants this vendor actually prints on its invoices, so a legitimate
    // difference is settled in code instead of costing an AI call every time.
    alsoKnownAs: ['Northwind Supplies', 'M/s Northwind Supplies'],
    taxId: '29ABCPS4321K1ZG',
    approved: true,
    bankAccountLast4: '9012',
  },
  {
    id: 'ven_contoso',
    name: 'Contoso Trading Co',
    alsoKnownAs: ['Contoso Trading'],
    taxId: '27AAFCC1234D1ZP',
    approved: true,
    bankAccountLast4: '4455',
  },
  {
    id: 'ven_fabrikam',
    name: 'Fabrikam Logistics LLP',
    alsoKnownAs: [],
    taxId: '07AAGCF5678E1ZQ',
    approved: true,
    bankAccountLast4: '7781',
  },
  {
    id: 'ven_globex',
    // On file but switched off, so an invoice from them must stop even though the
    // name matches perfectly.
    name: 'Globex Industrial Supply',
    alsoKnownAs: [],
    taxId: '24AAHCG9012F1ZR',
    approved: false,
    bankAccountLast4: '1123',
  },
]);

export const PURCHASE_ORDERS = Object.freeze([
  // The happy path: one invoice, well inside tolerance.
  {
    id: 'po_nw_0417',
    poNumber: 'PO-2026-0417',
    vendorId: 'ven_northwind',
    currency: 'INR',
    amountMinor: 24_000_000, // 240,000.00
    invoicedMinor: 0,
    status: 'open',
    issuedAt: '2026-03-02',
    allowPartial: true,
    description: 'Steel brackets and mounting plates, Q1 delivery',
  },
  // Edge case 1, the split PO: two instalments are already in, leaving 60,000.00.
  // An invoice for the remaining balance passes; one for more than that does not.
  {
    id: 'po_nw_0388',
    poNumber: 'PO-2026-0388',
    vendorId: 'ven_northwind',
    currency: 'INR',
    amountMinor: 18_000_000, // 180,000.00
    invoicedMinor: 12_000_000, // 120,000.00 already drawn across two invoices
    status: 'open',
    issuedAt: '2026-02-10',
    allowPartial: true,
    description: 'Fabrication work, invoiced in three stages',
  },
  // Edge case 2, the near duplicate: a monthly retainer, so two invoices days apart
  // for the same amount are expected and must not be auto-rejected.
  {
    id: 'po_cn_1102',
    poNumber: 'PO-2026-1102',
    vendorId: 'ven_contoso',
    currency: 'INR',
    amountMinor: 36_000_000, // 360,000.00 over the year
    invoicedMinor: 6_000_000,
    status: 'open',
    issuedAt: '2026-01-05',
    allowPartial: true,
    description: 'Monthly warehousing retainer, 60,000.00 per month',
  },
  // Edge case 3, the currency mismatch: the PO is in USD, so an INR invoice against
  // it cannot be compared without a rate nobody has agreed.
  {
    id: 'po_fb_2201',
    poNumber: 'PO-2026-2201',
    vendorId: 'ven_fabrikam',
    currency: 'USD',
    amountMinor: 1_850_000, // 18,500.00 USD
    invoicedMinor: 0,
    status: 'open',
    issuedAt: '2026-03-18',
    allowPartial: false,
    description: 'Cross-border freight, quoted in USD',
  },
  // A closed PO, so an invoice against it is explained as "already fully invoiced"
  // rather than as "no PO found".
  {
    id: 'po_cn_0901',
    poNumber: 'PO-2026-0901',
    vendorId: 'ven_contoso',
    currency: 'INR',
    amountMinor: 4_500_000,
    invoicedMinor: 4_500_000,
    status: 'closed',
    issuedAt: '2025-12-01',
    allowPartial: false,
    description: 'Packaging materials, completed',
  },
  // Two POs for the same vendor with similar amounts, so an invoice quoting no PO
  // number has no single best match and the matcher must say so.
  {
    id: 'po_fb_2310',
    poNumber: 'PO-2026-2310',
    vendorId: 'ven_fabrikam',
    currency: 'INR',
    amountMinor: 9_500_000,
    invoicedMinor: 0,
    status: 'open',
    issuedAt: '2026-03-20',
    allowPartial: false,
    description: 'Last-mile delivery, March',
  },
  {
    id: 'po_fb_2311',
    poNumber: 'PO-2026-2311',
    vendorId: 'ven_fabrikam',
    currency: 'INR',
    amountMinor: 9_500_000,
    invoicedMinor: 0,
    status: 'open',
    issuedAt: '2026-03-21',
    allowPartial: false,
    description: 'Last-mile delivery, April',
  },
  {
    id: 'po_gx_0501',
    poNumber: 'PO-2026-0501',
    vendorId: 'ven_globex',
    currency: 'INR',
    amountMinor: 7_000_000,
    invoicedMinor: 0,
    status: 'open',
    issuedAt: '2026-02-28',
    allowPartial: false,
    description: 'Tooling, raised before the vendor was deactivated',
  },
]);

/**
 * @param {Db} db
 * @returns {Promise<{ vendors: number, purchaseOrders: number }>}
 */
export async function seedReferenceData(db) {
  for (const v of VENDORS) await insertVendor(db, v);
  for (const po of PURCHASE_ORDERS) await insertPo(db, po);
  return { vendors: VENDORS.length, purchaseOrders: PURCHASE_ORDERS.length };
}
