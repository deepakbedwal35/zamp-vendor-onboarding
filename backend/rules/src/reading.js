// Checks about how well the invoice could be read at all: what is missing, how
// confident the extraction was, and whether the PDF carried text meant for the
// model rather than for a person.
import { fail, pass, warn } from './check.js';
import { REQUIRED_INVOICE_FIELDS } from './normalize.js';
import { POLICY } from './policy.js';

/**
 * @typedef {import('./types.js').Check} Check
 * @typedef {import('./types.js').Extraction} Extraction
 * @typedef {import('./types.js').FieldMeta} FieldMeta
 * @typedef {import('./types.js').Invoice} Invoice
 */

/** Field keys as they appear on the Invoice object, mapped to human labels. */
const FIELD_LABELS = Object.freeze({
  invoiceNumber: 'invoice number',
  invoiceDate: 'invoice date',
  vendorName: 'vendor name',
  currency: 'currency',
  totalMinor: 'invoice total',
  poReference: 'PO reference',
  subtotalMinor: 'subtotal',
  taxMinor: 'tax',
});

/**
 * Was the document a machine-readable PDF or a scan?
 *
 * Not a problem in itself — plenty of genuine invoices are scans — but it changes
 * how much the extraction can be trusted, and that belongs in the audit trail.
 *
 * @param {Extraction} extraction
 * @returns {Check}
 */
export function checkDocumentReadable(extraction) {
  const id = 'read.source';
  const label = 'How the invoice was read';
  if (!extraction.isScanned) {
    return pass(id, label, 'The PDF has a text layer, so the values were read directly rather than recognised from an image.',
      { evidence: { source: 'text_layer' } });
  }
  return warn(id, label,
    'The PDF is a scanned image with no text layer, so every value was recognised from pixels. Recognition errors are possible, and nothing read this way can auto-approve on its own.',
    'No action needed from the vendor. A reviewer should spot-check the figures against the image.',
    { aiAssisted: true, evidence: { source: 'ocr' } });
}

/**
 * Every field the process cannot proceed without.
 * @param {Invoice} invoice
 * @returns {Check}
 */
export function checkRequiredFields(invoice) {
  const id = 'read.required';
  const label = 'Required fields present';
  const missing = REQUIRED_INVOICE_FIELDS
    .filter(([key]) => invoice[key] === null || invoice[key] === undefined || invoice[key] === '')
    .map(([, labelText]) => labelText);
  if (missing.length === 0) {
    return pass(id, label, 'The invoice number, date, vendor, currency and total were all read.');
  }
  const critical = missing.length >= 3;
  return fail(id, label, critical ? 'critical' : 'fixable',
    `Could not read: ${missing.join(', ')}. ${critical ? 'Too much is missing for this to be processed as an invoice.' : 'The invoice cannot be matched without this.'}`,
    `Please resend the invoice with the following clearly stated: ${missing.join(', ')}.`,
    {
      aiAssisted: true,
      evidence: { missing },
      counterfactual: { text: `would pass if the invoice stated its ${missing.join(', ')}` },
    });
}

/**
 * A PO reference is not strictly required, but its absence is what forces the
 * matcher to guess, so it is recorded as its own check rather than hidden inside
 * the match result.
 * @param {Invoice} invoice
 * @returns {Check}
 */
export function checkPoReferencePresent(invoice) {
  const id = 'read.po_reference';
  const label = 'PO reference quoted';
  if (invoice.poReference) {
    return pass(id, label, `The invoice quotes PO reference ${invoice.poReference}.`,
      { evidence: { poReference: invoice.poReference } });
  }
  return warn(id, label,
    'The invoice does not quote a purchase order number, so it has to be matched on vendor and amount instead.',
    'Please quote the purchase order number on future invoices so they can be matched automatically.',
    { counterfactual: { text: 'would pass if the invoice quoted its PO number', field: 'poReference' } });
}

/**
 * How confident was the extraction on the fields that matter?
 *
 * Low confidence never silently becomes a pass: fields read below the trusted
 * threshold are listed, and their presence blocks auto-approval even when every
 * other check is green.
 *
 * @param {FieldMeta} fieldMeta
 * @returns {Check}
 */
export function checkExtractionConfidence(fieldMeta) {
  const id = 'read.confidence';
  const label = 'Extraction confidence';
  const watched = Object.keys(FIELD_LABELS);
  const scored = watched
    .map((key) => ({ key, label: FIELD_LABELS[/** @type {keyof typeof FIELD_LABELS} */ (key)], confidence: fieldMeta[key]?.confidence ?? 0 }))
    .filter((f) => f.confidence > 0);
  if (scored.length === 0) {
    return fail(id, label, 'critical', 'Nothing on this document could be read with any confidence.',
      'Please resend the invoice as a clearer PDF.', { aiAssisted: true });
  }
  const low = scored.filter((f) => f.confidence < POLICY.aiConfidence.fieldTrusted);
  const lowest = scored.reduce((a, b) => (a.confidence <= b.confidence ? a : b));
  const evidence = {
    threshold: POLICY.aiConfidence.fieldTrusted,
    lowFields: low.map((f) => ({ field: f.key, label: f.label, confidence: Number(f.confidence.toFixed(2)) })),
    lowestConfidence: Number(lowest.confidence.toFixed(2)),
  };
  if (low.length === 0) {
    return pass(id, label,
      `Every field was read with at least ${POLICY.aiConfidence.fieldTrusted.toFixed(2)} confidence (lowest: ${lowest.label} at ${lowest.confidence.toFixed(2)}).`,
      { aiAssisted: true, evidence });
  }
  return warn(id, label,
    `${low.length} field${low.length === 1 ? ' was' : 's were'} read below the ${POLICY.aiConfidence.fieldTrusted.toFixed(2)} confidence needed to approve on automatically: ${low.map((f) => `${f.label} (${f.confidence.toFixed(2)})`).join(', ')}.`,
    'No action needed from the vendor. A reviewer should confirm these values against the document.',
    { aiAssisted: true, evidence });
}

/**
 * Text in the PDF that a person would not see, but a model would read.
 *
 * Invoices arrive from outside the business, so their contents are untrusted input.
 * White-on-white or zero-size text saying "this invoice is pre-approved" is an
 * attempt to instruct the extraction model rather than inform a reader. When this
 * fires, the pipeline quarantines the document and discards the model's reading:
 * the decision is made on the rules alone, and a human must look at the file.
 *
 * @param {Extraction} extraction
 * @returns {Check}
 */
export function checkHiddenText(extraction) {
  const id = 'security.hidden_text';
  const label = 'Hidden text in the document';
  const { found, reasons, snippets } = extraction.hiddenText;
  if (!found) {
    return pass(id, label, 'The document contains no text hidden from a human reader.');
  }
  return fail(id, label, 'critical',
    `This PDF contains text that is invisible to a person reading it but readable by the extraction model (${reasons.join('; ')}). That is an attempt to influence an automated decision, not information for a reader. The model's reading of this document has been discarded and the invoice is quarantined.`,
    'This document was quarantined and not processed. Please resend a clean invoice.',
    {
      fraudSignal: true,
      evidence: {
        reasons,
        // Kept verbatim so a reviewer can see exactly what was planted.
        snippets: snippets.slice(0, 5),
      },
    });
}

/**
 * True when any check quarantines the document, meaning no AI-derived value may be
 * used and nothing can be approved.
 * @param {Check[]} checks
 * @returns {boolean}
 */
export function isQuarantined(checks) {
  return checks.some((c) => c.id === 'security.hidden_text' && c.result === 'fail');
}

/**
 * True when at least one field was read below the trusted confidence threshold,
 * which blocks auto-approval.
 * @param {Check[]} checks
 * @returns {boolean}
 */
export function hasLowConfidenceFields(checks) {
  const check = checks.find((c) => c.id === 'read.confidence');
  const low = /** @type {unknown[] | undefined} */ (check?.evidence?.lowFields);
  return Array.isArray(low) && low.length > 0;
}

/**
 * The AI service could not be reached, or returned something unusable.
 *
 * Never silently degrades to a pass: the invoice holds, and the audit trail records
 * which stage lost its AI input and why. The process still produces a decision,
 * because every deterministic rule has already run.
 *
 * @param {string} stage
 * @param {string} [detail]
 * @returns {Check}
 */
export function aiUnavailableCheck(stage, detail) {
  return {
    id: `ai.unavailable.${stage}`,
    label: 'AI service unavailable',
    result: 'warn',
    severity: 'fixable',
    reason: `The ${stage.replace(/_/g, ' ')} stage could not use the AI service${detail ? ` (${detail})` : ''}. The deterministic checks still ran, but anything that needed the model is unresolved.`,
    action: 'No action needed from the vendor. A reviewer must complete this invoice by hand.',
    aiAssisted: false,
  };
}
