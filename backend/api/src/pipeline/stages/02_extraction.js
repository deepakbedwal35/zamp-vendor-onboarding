// Stage 2: read the PDF with the AI service, normalise the reading in code, and
// judge how trustworthy that reading is.
//
// The split matters: the model returns strings with confidences and provenance, and
// never a decision. Parsing those strings into amounts, dates and a currency is done
// by the rules, which is why a malformed or hostile value becomes "not read" rather
// than a number nobody checked.
import { aiUnavailableCheck, isQuarantined, normaliseExtraction, resolveVendor, runReadingChecks } from '@ap/rules';
import { saveInvoiceExtraction } from '../../repositories/invoices.js';
import { insertAiCall } from '../../repositories/runs.js';
import { listVendors } from '../../repositories/vendors.js';
import { aiFailure } from './ai-failure.js';

/**
 * @typedef {import('@ap/rules').Check} Check
 * @typedef {import('@ap/rules').Extraction} Extraction
 * @typedef {import('@ap/rules').Vendor} Vendor
 * @typedef {import('../../types.js').AiClient} AiClient
 * @typedef {import('../../types.js').Db} Db
 */

/** Nothing was read, or the document was quarantined, so no vendor was identified. */
const NO_VENDOR = /** @type {import('@ap/rules').VendorResolution} */ ({ vendor: null, basis: 'none' });

/**
 * @param {{ db: Db, ai: AiClient }} deps
 * @param {{ runId: string, invoiceId: string, filename: string, buffer: Buffer }} ctx
 * @param {boolean} aiOn
 * @returns {Promise<{ checks: Check[], extraction: Extraction | null, resolution: import('@ap/rules').VendorResolution, quarantined: boolean }>}
 */
export async function runExtractionStage({ db, ai }, ctx, aiOn) {
  if (!aiOn) {
    return { checks: [aiUnavailableCheck('extraction', 'AI is switched off')], extraction: null, resolution: NO_VENDOR, quarantined: false };
  }

  /** @type {Awaited<ReturnType<AiClient['extract']>>} */
  let raw;
  try {
    raw = await ai.extract(ctx.buffer, ctx.filename);
    await insertAiCall(db, ctx.runId, 'extract', raw.meta);
  } catch (err) {
    await insertAiCall(db, ctx.runId, 'extract', null, aiFailure(err));
    return { checks: [aiUnavailableCheck('extraction')], extraction: null, resolution: NO_VENDOR, quarantined: false };
  }

  const { invoice, fieldMeta } = normaliseExtraction(raw.fields, raw.lineItems);
  /** @type {Extraction} */
  const extraction = { isScanned: raw.isScanned, hiddenText: raw.hiddenText, invoice, fieldMeta };
  const checks = runReadingChecks(extraction);
  const quarantined = isQuarantined(checks);

  // Identify the vendor here so later stages have it, but never on a quarantined
  // document: nothing the model read from a file carrying hidden instructions may
  // be used to look anything up.
  const resolution = quarantined ? NO_VENDOR : resolveVendor(invoice, await listVendors(db));
  const vendor = resolution.vendor;

  await saveInvoiceExtraction(db, ctx.invoiceId, {
    isScanned: raw.isScanned,
    hiddenTextFound: raw.hiddenText.found,
    extracted: extraction,
    invoice,
    vendorId: vendor?.id ?? null,
  });

  return { checks, extraction, resolution, quarantined };
}
