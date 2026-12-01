import { fail, pass } from './check';
import { checkGstinPanMatch, checkGstinStateMatchesAddress, checkPanEntityType } from './cross';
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
} from './format';
import { checkHomoglyphs } from './names';
import type { Check, DocType, MerchantForm } from './types';
import { DOC_TYPES } from './types';

const REQUIRED_FIELDS: Array<[keyof MerchantForm, string]> = [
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

const DOC_LABELS: Record<DocType, string> = {
  tax_certificate: 'GST registration certificate',
  bank_proof: 'bank proof (cancelled cheque or bank letter)',
};

/** Trim everything; upper-case and remove spaces from the identifiers. */
export function cleanForm(form: MerchantForm): MerchantForm {
  const id = (v: string) => v.replace(/\s+/g, '').toUpperCase();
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

/** Stage 2: every required field and document is present. */
export function runCompletenessChecks(form: MerchantForm, attached: DocType[]): Check[] {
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

/** Stage 3: formats and check digits. Checks that depend on a valid format are skipped when it fails. */
export function runFormatChecks(form: MerchantForm): Check[] {
  const checks: Check[] = [checkGstinFormat(form.gstin)];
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

/** Stage 5 (form-only part): fields that must agree with each other, plus look-alike letters. */
export function runFormCrossChecks(form: MerchantForm): Check[] {
  const checks: Check[] = [];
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
