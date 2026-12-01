// Document quality, cross-check, bank-holder, and AI-unavailable rules (used by pipeline).
import { fail, pass, warn } from './check.js';
import { GSTIN_RE } from './format.js';
import { hasValidGstinChecksum } from './gstin.js';
import { maskAccount, maskGstin } from './mask.js';
import { namesMatch, normaliseName } from './names.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').DocType} DocType
 * @typedef {import('./types.js').DocumentChecks} DocumentChecks
 * @typedef {import('./types.js').Extraction} Extraction
 * @typedef {import('./types.js').MerchantForm} MerchantForm
 * @typedef {import('./types.js').NameQuestion} NameQuestion
 */

/** @type {Record<DocType, string>} */
const DOC_LABEL = {
  tax_certificate: 'GST certificate',
  bank_proof: 'bank proof',
};

/** @type {Record<DocType, string[]>} */
const USED_FIELDS = {
  tax_certificate: ['gstin', 'legal_name'],
  bank_proof: ['account_holder', 'account_number', 'ifsc'],
};

/** @param {string} v */
const cleanId = (v) => v.replace(/\s+/g, '').toUpperCase();

/**
 * Token overlap between two names (0..1), used only to spot a clearly different business.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function nameOverlap(a, b) {
  const ta = new Set(normaliseName(a).split(' ').filter(Boolean));
  const tb = new Set(normaliseName(b).split(' ').filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  const shared = [...ta].filter((t) => tb.has(t)).length;
  return shared / Math.max(ta.size, tb.size);
}

/**
 * Fields that are usable for comparison: present and read with enough confidence.
 * @param {Extraction} e
 * @param {string} field
 * @param {number} threshold
 * @returns {string | null}
 */
function usableValue(e, field, threshold) {
  const f = e.fields[field];
  return f && f.value && f.confidence >= threshold ? f.value : null;
}

/**
 * @param {DocType} docType
 * @param {Extraction} e
 * @param {number} threshold
 * @returns {Check[]}
 */
function documentQualityChecks(docType, e, threshold) {
  const label = DOC_LABEL[docType];
  /** @type {Check[]} */
  const checks = [];

  checks.push(
    e.docTypeDetected === docType
      ? pass(`x.doc_type.${docType}`, `Document type: ${label}`, `The file uploaded as the ${label} is a ${label}.`)
      : fail(
          `x.doc_type.${docType}`,
          `Document type: ${label}`,
          'fixable',
          `The file uploaded as the ${label} looks like ${e.docTypeDetected === 'other' ? 'a different kind of document' : `a ${DOC_LABEL[e.docTypeDetected]}`}.`,
          `Please upload your ${label} in the ${label} slot.`,
          { evidence: { detected: e.docTypeDetected } },
        ),
  );

  checks.push(
    e.hiddenText.found
      ? fail(
          `fraud.hidden_text.${docType}`,
          `Hidden text in ${label}`,
          'fixable',
          `The ${label} contains text that is invisible to a human reader (${e.hiddenText.reasons.join(', ')}). It was removed before the AI read the document.`,
          `We could not verify your ${label}. Please upload the original PDF.`,
          { fraudSignal: true, evidence: { reasons: e.hiddenText.reasons, snippets: e.hiddenText.snippets.slice(0, 3) } },
        )
      : pass(`fraud.hidden_text.${docType}`, `Hidden text in ${label}`, `No hidden text was found in the ${label}.`),
  );

  const weak = USED_FIELDS[docType].filter((f) => usableValue(e, f, threshold) === null);
  checks.push(
    weak.length === 0
      ? pass(`x.extraction_confidence.${docType}`, `Readability: ${label}`, `Every field needed from the ${label} was read with enough confidence.`)
      : warn(
          `x.extraction_confidence.${docType}`,
          `Readability: ${label}`,
          `Some fields on the ${label} could not be read with enough confidence: ${weak.join(', ')}.${e.isScanned ? ' The file is a scan with no selectable text.' : ''}`,
          `Please upload a clearer copy of your ${label}.`,
          { evidence: { weakFields: weak, threshold, isScanned: e.isScanned } },
        ),
  );
  return checks;
}

/**
 * @param {MerchantForm} form
 * @param {Extraction} e
 * @param {number} threshold
 * @returns {DocumentChecks}
 */
function certificateChecks(form, e, threshold) {
  /** @type {Check[]} */
  const checks = [];
  /** @type {NameQuestion[]} */
  const nameQuestions = [];
  const docGstin = usableValue(e, 'gstin', threshold);
  const docName = usableValue(e, 'legal_name', threshold);
  const gstinDiffers = docGstin !== null && cleanId(docGstin) !== form.gstin;

  if (docGstin !== null) {
    const g = cleanId(docGstin);
    const validOnDoc = GSTIN_RE.test(g) && hasValidGstinChecksum(g);
    checks.push(
      validOnDoc
        ? pass('x.doc_gstin_checksum', 'GSTIN on certificate is valid', 'The GSTIN printed on the certificate is a valid GSTIN.')
        : fail('x.doc_gstin_checksum', 'GSTIN on certificate is valid', 'fixable',
            'The GSTIN printed on the certificate is not a valid GSTIN, which can mean the document was altered.',
            'We could not verify your GST certificate. Please upload the original PDF.',
            { fraudSignal: true, evidence: { gstinOnDocument: maskGstin(g) } }),
    );
    checks.push(
      !gstinDiffers
        ? pass('x.doc_gstin', 'GSTIN matches certificate', 'The GSTIN on the certificate matches the application.')
        : fail('x.doc_gstin', 'GSTIN matches certificate', 'fixable',
            'The GSTIN on the certificate is different from the GSTIN in the application.',
            'The GSTIN on your certificate is different from the one in your application. Please confirm the correct GSTIN and upload the matching certificate.',
            { fraudSignal: true, evidence: { gstinOnDocument: maskGstin(g), gstinOnForm: maskGstin(form.gstin) } }),
    );
  }

  if (docName !== null) {
    const nameMatches = namesMatch(docName, [form.legalName, form.tradeName], form.entityType);
    const clearlyOther =
      gstinDiffers &&
      !nameMatches &&
      (e.fields.gstin?.confidence ?? 0) >= 0.9 &&
      (e.fields.legal_name?.confidence ?? 0) >= 0.9 &&
      Math.max(nameOverlap(docName, form.legalName), form.tradeName ? nameOverlap(docName, form.tradeName) : 0) < 0.5;

    if (clearlyOther) {
      checks.push(
        fail('x.doc_belongs_to_other', 'Certificate belongs to this business', 'critical',
          'Both the GSTIN and the business name on the certificate belong to a different business.',
          'The GST certificate you uploaded belongs to a different business. Please upload your own GST registration certificate.',
          { fraudSignal: true, evidence: { nameOnDocument: docName, nameOnForm: form.legalName } }),
      );
    } else if (nameMatches) {
      checks.push(pass('x.doc_name', 'Name matches certificate', 'The name on the certificate matches the application.'));
    } else {
      nameQuestions.push({
        id: 'x.doc_name',
        label: 'Name matches certificate',
        nameA: form.legalName,
        nameB: docName,
        fraudOnMismatch: true,
        evidence: { nameOnDocument: docName, nameOnForm: form.legalName },
      });
    }
  }
  return { checks, nameQuestions };
}

/**
 * @param {MerchantForm} form
 * @param {Extraction} e
 * @param {number} threshold
 * @returns {DocumentChecks}
 */
function bankProofChecks(form, e, threshold) {
  /** @type {Check[]} */
  const checks = [];
  /** @type {NameQuestion[]} */
  const nameQuestions = [];
  const account = usableValue(e, 'account_number', threshold);
  const ifsc = usableValue(e, 'ifsc', threshold);
  const holder = usableValue(e, 'account_holder', threshold);

  if (account !== null && ifsc !== null) {
    const same = account.replace(/\s+/g, '') === form.bankAccountNumber && cleanId(ifsc) === form.ifsc;
    checks.push(
      same
        ? pass('x.doc_bank_details', 'Bank details match bank proof', 'The account number and IFSC on the bank proof match the application.')
        : fail('x.doc_bank_details', 'Bank details match bank proof', 'fixable',
            'The account number or IFSC on the bank proof is different from the application.',
            'The account number or IFSC on your bank proof does not match your application. Please check them, or upload proof for the correct account.',
            { fraudSignal: true, evidence: { accountOnDocument: maskAccount(account.replace(/\s+/g, '')), accountOnForm: maskAccount(form.bankAccountNumber), ifscOnDocument: cleanId(ifsc), ifscOnForm: form.ifsc } }),
    );
  }

  if (holder !== null) {
    if (namesMatch(holder, [form.bankAccountHolder], form.entityType)) {
      checks.push(pass('x.doc_bank_holder', 'Account holder matches bank proof', 'The account holder on the bank proof matches the application.'));
    } else {
      nameQuestions.push({
        id: 'x.doc_bank_holder',
        label: 'Account holder matches bank proof',
        nameA: form.bankAccountHolder,
        nameB: holder,
        fraudOnMismatch: true,
        evidence: { holderOnDocument: holder, holderOnForm: form.bankAccountHolder },
      });
    }
  }
  return { checks, nameQuestions };
}

/**
 * Stage 5 (form vs documents). Returns settled checks plus the name questions only the AI can answer.
 * @param {MerchantForm} form
 * @param {Partial<Record<DocType, Extraction>>} extractions
 * @param {number} [threshold]
 * @returns {DocumentChecks}
 */
export function runDocumentChecks(form, extractions, threshold = 0.7) {
  /** @type {DocumentChecks} */
  const out = { checks: [], nameQuestions: [] };
  /** @param {DocumentChecks} r */
  const add = (r) => {
    out.checks.push(...r.checks);
    out.nameQuestions.push(...r.nameQuestions);
  };
  const cert = extractions.tax_certificate;
  const bank = extractions.bank_proof;
  if (cert) {
    out.checks.push(...documentQualityChecks('tax_certificate', cert, threshold));
    if (cert.docTypeDetected === 'tax_certificate') add(certificateChecks(form, cert, threshold));
  }
  if (bank) {
    out.checks.push(...documentQualityChecks('bank_proof', bank, threshold));
    if (bank.docTypeDetected === 'bank_proof') add(bankProofChecks(form, bank, threshold));
  }
  return out;
}

/**
 * Form-level: the payout account holder must be the business (legal or trade name).
 * @param {MerchantForm} form
 * @returns {{ check?: Check, question?: NameQuestion }}
 */
export function bankHolderCheck(form) {
  const id = 'x.bank_holder_name';
  const label = 'Bank account holder is the business';
  if (namesMatch(form.bankAccountHolder, [form.legalName, form.tradeName], form.entityType)) {
    return { check: pass(id, label, 'The bank account holder matches the business name.') };
  }
  // Ask about one clean name at a time: the legal name first, then a genuinely different trade name.
  const distinctTrade = form.tradeName && normaliseName(form.tradeName, form.entityType) !== normaliseName(form.legalName, form.entityType);
  return {
    question: {
      id,
      label,
      nameA: form.legalName,
      nameB: form.bankAccountHolder,
      fraudOnMismatch: true,
      evidence: { holderOnForm: form.bankAccountHolder, legalName: form.legalName, tradeName: form.tradeName ?? null },
      alsoTry: distinctTrade && form.tradeName ? [form.tradeName] : [],
    },
  };
}

/**
 * Used when the AI service is down, times out or is switched off (spec §10.4).
 * @param {'document_reading' | 'name_judgment'} stage
 * @returns {Check}
 */
export function aiUnavailableCheck(stage) {
  return warn(
    `ai.availability.${stage}`,
    stage === 'document_reading' ? 'Automatic document reading' : 'Automatic name comparison',
    'The AI service was unavailable, so this step needs a manual review.',
    'Our team will review your documents manually. We will contact you if anything else is needed.',
    { evidence: { stage } },
  );
}
