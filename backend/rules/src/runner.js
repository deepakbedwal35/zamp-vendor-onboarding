// Form cleaning and stage-level rule runners for completeness, format, and cross-checks (used by api).
import { fail, pass } from './check.js';
import { checkGstinPanMatch, checkGstinStateMatchesAddress, checkPanEntityType } from './cross.js';
import {
  GSTIN_RE,
  PAN_RE,
  checkBankAccountFormat,
  checkGstinChecksum,
  checkGstinFormat,
  checkGstinStateCode,
  checkIfscFormat,
  checkPanFormat,
  checkPinFormat,
} from './format.js';
import { checkHomoglyphs } from './names.js';
import { DOC_TYPES } from './types.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').DocType} DocType
 * @typedef {import('./types.js').MerchantForm} MerchantForm
 */

/** @type {Array<[keyof MerchantForm, string]>} */
const REQUIRED_FIELDS = [
  ['legalName', 'legal name'],
  ['entityType', 'business type'],
  ['addressLine', 'address'],
  ['city', 'city'],
  ['state', 'state'],
  ['pinCode', 'PIN code'],
  ['contactName', 'contact name'],
  ['contactEmail', 'contact email'],
  ['gstin', 'GSTIN'],
  ['pan', 'PAN'],
  ['bankAccountHolder', 'bank account holder name'],
  ['bankAccountNumber', 'bank account number'],
  ['ifsc', 'IFSC'],
];

/** @type {Record<DocType, string>} */
const DOC_LABELS = {
  tax_certificate: 'GST registration certificate',
  bank_proof: 'bank proof (cancelled cheque or bank letter)',
};

/**
 * Trim everything; upper-case and remove spaces from the identifiers.
 * @param {MerchantForm} form
 * @returns {MerchantForm}
 */
export function cleanForm(form) {
  /** @param {string} v */
  const id = (v) => v.replace(/\s+/g, '').toUpperCase();
  return {
    ...form,
    legalName: form.legalName.trim(),
    tradeName: form.tradeName?.trim() || undefined,
    addressLine: form.addressLine.trim(),
    city: form.city.trim(),
    state: form.state.trim(),
    pinCode: form.pinCode.trim(),
    contactName: form.contactName.trim(),
    contactEmail: form.contactEmail.trim(),
    gstin: id(form.gstin),
    pan: id(form.pan),
    bankAccountHolder: form.bankAccountHolder.trim(),
    bankAccountNumber: form.bankAccountNumber.replace(/\s+/g, ''),
    ifsc: id(form.ifsc),
  };
}

/**
 * Stage 2: every required field and document is present.
 * @param {MerchantForm} form
 * @param {DocType[]} attached
 * @returns {Check[]}
 */
export function runCompletenessChecks(form, attached) {
  const missingFields = REQUIRED_FIELDS.filter(([key]) => !String(form[key] ?? '').trim()).map(
    ([, label]) => label,
  );
  const missingDocs = DOC_TYPES.filter((d) => !attached.includes(d));
  const docList = missingDocs.map((d) => DOC_LABELS[d]);
  return [
    missingFields.length === 0
      ? pass('complete.fields', 'Required fields', 'All required fields are filled in.')
      : fail(
          'complete.fields',
          'Required fields',
          'fixable',
          `Missing: ${missingFields.join(', ')}.`,
          `Please fill in: ${missingFields.join(', ')}.`,
          { evidence: { missingFields } },
        ),
    missingDocs.length === 0
      ? pass('complete.documents', 'Required documents', 'Both required documents are attached.')
      : fail(
          'complete.documents',
          'Required documents',
          'fixable',
          `Missing: ${docList.join(', ')}.`,
          `Please upload your ${docList.join(' and ')}.`,
          { evidence: { missingDocs } },
        ),
  ];
}

/**
 * Stage 3: formats and check digits. Checks that depend on a valid format are skipped when it fails.
 * @param {MerchantForm} form
 * @returns {Check[]}
 */
export function runFormatChecks(form) {
  const checks = [checkGstinFormat(form.gstin)];
  if (GSTIN_RE.test(form.gstin)) {
    checks.push(checkGstinChecksum(form.gstin), checkGstinStateCode(form.gstin));
  }
  checks.push(
    checkPanFormat(form.pan),
    checkIfscFormat(form.ifsc),
    checkBankAccountFormat(form.bankAccountNumber),
    checkPinFormat(form.pinCode),
  );
  return checks;
}

/**
 * Stage 5 (form-only part): fields that must agree with each other, plus look-alike letters.
 * @param {MerchantForm} form
 * @returns {Check[]}
 */
export function runFormCrossChecks(form) {
  /** @type {Check[]} */
  const checks = [];
  const gstinOk = GSTIN_RE.test(form.gstin);
  const panOk = PAN_RE.test(form.pan);
  if (gstinOk && panOk) checks.push(checkGstinPanMatch(form.gstin, form.pan));
  if (gstinOk) checks.push(checkGstinStateMatchesAddress(form.gstin, form.state));
  if (panOk) checks.push(checkPanEntityType(form.pan, form.entityType));
  checks.push(
    checkHomoglyphs('legal name', form.legalName),
    checkHomoglyphs('bank account holder name', form.bankAccountHolder),
  );
  return checks;
}
