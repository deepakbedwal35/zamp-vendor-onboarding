// Checks about the vendor: are they approved to be paid, is the name on the invoice
// theirs, and are the bank details the ones we hold on file.
import { fail, pass, warn } from './check.js';
import { namesMatch, normaliseName } from './names.js';
import { nameSimilarity } from './matching.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').Invoice} Invoice
 * @typedef {import('./types.js').NameQuestion} NameQuestion
 * @typedef {import('./types.js').Vendor} Vendor
 */

/**
 * Is this vendor approved for payment?
 * @param {Vendor | null} vendor
 * @param {Invoice} invoice
 * @returns {Check}
 */
export function checkVendorApproved(vendor, invoice) {
  const id = 'vendor.approved';
  const label = 'Approved vendor';
  if (!vendor) {
    return fail(id, label, 'critical',
      `"${invoice.vendorName ?? 'The vendor named on the invoice'}" is not in the approved vendor master.`,
      'We have no record of this vendor. Please complete vendor onboarding before invoicing.',
      { fraudSignal: true, evidence: { invoiceVendorName: invoice.vendorName } });
  }
  if (!vendor.approved) {
    return fail(id, label, 'critical',
      `${vendor.name} is on file but is not currently approved for payment.`,
      'This vendor account is not active. Please contact procurement.',
      { fraudSignal: true, evidence: { vendorId: vendor.id, vendorName: vendor.name } });
  }
  return pass(id, label, `${vendor.name} is an approved vendor.`,
    { evidence: { vendorId: vendor.id, vendorName: vendor.name } });
}

/**
 * Does the name printed on the invoice match the vendor we matched it to?
 *
 * Returns either a settled Check, or a NameQuestion for the AI judge when the
 * names differ in a way normalisation cannot resolve ("Northwind Supplies Pvt Ltd"
 * versus "M/s Northwind Supplies"). The rules, not the AI, decide what the
 * judgment means — see nameJudgmentToCheck in names.js.
 *
 * @param {Invoice} invoice
 * @param {Vendor} vendor
 * @returns {{ check: Check | null, question: NameQuestion | null }}
 */
export function checkVendorName(invoice, vendor) {
  const id = 'vendor.name';
  const label = 'Vendor name on invoice';
  const printed = invoice.vendorName;
  if (!printed) {
    return {
      check: fail(id, label, 'fixable', 'No vendor name could be read from the invoice.',
        'Please resend the invoice with your registered business name clearly printed.',
        { aiAssisted: true }),
      question: null,
    };
  }
  const known = [vendor.name, ...(vendor.alsoKnownAs ?? [])];
  if (namesMatch(printed, known)) {
    return {
      check: pass(id, label, `The invoice is from "${printed}", which matches the vendor on file.`,
        { evidence: { printed, matched: normaliseName(printed) } }),
      question: null,
    };
  }
  return {
    check: null,
    question: {
      id,
      label,
      nameA: printed,
      nameB: vendor.name,
      fraudOnMismatch: true,
      evidence: { printed, onFile: vendor.name, alsoKnownAs: vendor.alsoKnownAs ?? [] },
      alsoTry: vendor.alsoKnownAs,
    },
  };
}

/**
 * Do the bank details on the invoice match the account we are allowed to pay?
 *
 * A changed account number on an invoice is the single most common vendor-impersonation
 * fraud, so a mismatch is always a fraud signal, never a quiet pass.
 *
 * @param {Invoice} invoice
 * @param {Vendor} vendor
 * @returns {Check}
 */
export function checkBankDetails(invoice, vendor) {
  const id = 'vendor.bank';
  const label = 'Bank details';
  const onInvoice = invoice.bankAccountLast4;
  const onFile = vendor.bankAccountLast4;
  if (!onFile) {
    return warn(id, label, 'We hold no bank account on file for this vendor to compare against.',
      'Confirm the payment details with the vendor through a known contact before paying.',
      { evidence: { onInvoiceLast4: onInvoice } });
  }
  if (!onInvoice) {
    return pass(id, label, 'The invoice does not restate bank details; the account on file will be used.',
      { evidence: { onFileLast4: onFile } });
  }
  if (onInvoice === onFile) {
    return pass(id, label, `The account on the invoice (ending ${onInvoice}) matches the account on file.`,
      { evidence: { onFileLast4: onFile, onInvoiceLast4: onInvoice } });
  }
  return fail(id, label, 'critical',
    `The invoice asks for payment to an account ending ${onInvoice}, but the account on file for ${vendor.name} ends ${onFile}. A changed account number on an invoice is the most common form of vendor impersonation.`,
    'Do not pay. Confirm the account change with the vendor by phone, using a number you already hold.',
    { fraudSignal: true, evidence: { onFileLast4: onFile, onInvoiceLast4: onInvoice } });
}

/**
 * How confident we are about *which* vendor this invoice is from.
 * @typedef {Object} VendorResolution
 * @property {Vendor | null} vendor
 * @property {'tax_id' | 'name_exact' | 'name_similar' | 'none'} basis
 * @property {number} [similarity]
 */

/**
 * Minimum name overlap before a vendor is even offered as a candidate, and how far
 * ahead of the runner-up it must be.
 *
 * Both matter. A generic word like "Industrial" or "Supply" is enough to give two
 * unrelated vendors a middling overlap, so a candidate has to be both a good match
 * and a distinctly better one than anything else on file. Failing either, the
 * invoice is treated as being from a vendor we do not know, which is the safe answer.
 */
const CANDIDATE_FLOOR = 0.6;
const CANDIDATE_MARGIN = 0.15;

/**
 * Work out which vendor an invoice is from.
 *
 * Three ways of being sure, in descending order: the tax id, an exact name match
 * after normalisation, or a close-but-not-equal name. The third is only ever a
 * *candidate*: it is reported as such, and the name comparison that follows is what
 * settles it, with an AI judgment where code cannot. A vendor is never silently
 * assumed from a partial name match.
 *
 * @param {Invoice} invoice
 * @param {Vendor[]} vendors
 * @returns {VendorResolution}
 */
export function resolveVendor(invoice, vendors) {
  if (invoice.vendorTaxId) {
    const byTax = vendors.find((v) => v.taxId && v.taxId.toUpperCase() === invoice.vendorTaxId);
    if (byTax) return { vendor: byTax, basis: 'tax_id' };
  }
  if (!invoice.vendorName) return { vendor: null, basis: 'none' };
  const printed = invoice.vendorName;

  const exact = vendors.find((v) => namesMatch(printed, [v.name, ...(v.alsoKnownAs ?? [])]));
  if (exact) return { vendor: exact, basis: 'name_exact' };

  const scored = vendors
    .map((v) => ({
      vendor: v,
      similarity: Math.max(...[v.name, ...(v.alsoKnownAs ?? [])].map((n) => nameSimilarity(printed, n))),
    }))
    .sort((a, b) => b.similarity - a.similarity);
  const [best, runnerUp] = scored;
  const clearlyAhead = !runnerUp || best.similarity - runnerUp.similarity >= CANDIDATE_MARGIN;
  if (best && best.similarity >= CANDIDATE_FLOOR && clearlyAhead) {
    return { vendor: best.vendor, basis: 'name_similar', similarity: best.similarity };
  }
  return { vendor: null, basis: 'none' };
}

/**
 * Backwards-compatible shorthand: just the vendor, or null.
 * @param {Invoice} invoice
 * @param {Vendor[]} vendors
 * @returns {Vendor | null}
 */
export function findVendor(invoice, vendors) {
  return resolveVendor(invoice, vendors).vendor;
}

/**
 * Record how the vendor was identified, so a match that rested on a similar name is
 * visible rather than implied.
 * @param {Invoice} invoice
 * @param {VendorResolution} resolution
 * @returns {Check}
 */
export function checkVendorIdentified(invoice, resolution) {
  const id = 'vendor.identified';
  const label = 'Vendor identified';
  const { vendor, basis, similarity } = resolution;
  if (!vendor) {
    return fail(id, label, 'critical',
      `No vendor on file resembles "${invoice.vendorName ?? '(no name read)'}" closely enough to be a candidate.`,
      'We have no record of this vendor. Please complete vendor onboarding before invoicing.',
      { evidence: { invoiceVendorName: invoice.vendorName, basis } });
  }
  if (basis === 'tax_id') {
    return pass(id, label, `Identified as ${vendor.name} by the tax id printed on the invoice.`,
      { evidence: { vendorId: vendor.id, basis } });
  }
  if (basis === 'name_exact') {
    return pass(id, label, `Identified as ${vendor.name} by an exact name match after normalisation.`,
      { evidence: { vendorId: vendor.id, basis } });
  }
  return warn(id, label,
    `The invoice names "${invoice.vendorName}", which is not a name we hold for any vendor. ${vendor.name} is the closest (${Math.round((similarity ?? 0) * 100)}% of words in common) and is treated as a candidate only.`,
    'Please invoice under your registered vendor name, or tell us the trading name to add to your record.',
    { evidence: { vendorId: vendor.id, basis, similarity } });
}
