// Pipeline stage 4: calls AI extraction on uploaded PDFs and runs document quality checks (used by runPipeline.js).
import { aiUnavailableCheck, runDocumentChecks } from '@onboard/rules';
import { AiUnavailableError } from '../../clients/ai.js';
import { updateDocumentExtraction } from '../../repositories/documents.js';
import { insertAiCall } from '../../repositories/runs.js';

/**
 * @typedef {import('@onboard/rules').Check} Check
 * @typedef {import('@onboard/rules').DocType} DocType
 * @typedef {import('@onboard/rules').DocumentChecks} DocumentChecks
 * @typedef {import('@onboard/rules').Extraction} Extraction
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('../../types.js').AiClient} AiClient
 * @typedef {import('../../types.js').Config} Config
 * @typedef {import('../../types.js').Db} Db
 * @typedef {import('../../types.js').StoredDoc} StoredDoc
 */

/**
 * Checks produced while reading a document (type, hidden text, readability) belong to stage 4.
 * @param {Check} c
 * @returns {boolean}
 */
export const isReadingCheck = (c) =>
  c.id.startsWith('x.doc_type.') || c.id.startsWith('fraud.hidden_text.') || c.id.startsWith('x.extraction_confidence.');

/** @param {Check[]} checks */
const dedupeById = (checks) => [...new Map(checks.map((c) => [c.id, c])).values()];

/**
 * @param {unknown} err
 * @returns {string}
 */
function aiFailure(err) {
  if (err instanceof AiUnavailableError) return err.message;
  throw err;
}

/**
 * @param {{ db: Db, ai: AiClient, config: Config }} deps
 * @param {string} runId
 * @param {MerchantForm} form
 * @param {StoredDoc[]} docs
 * @param {boolean} aiOn
 * @returns {Promise<{ checks: Check[], docResults: DocumentChecks }>}
 */
export async function runDocumentReadingStage({ db, ai, config }, runId, form, docs, aiOn) {
  /** @type {DocumentChecks} */
  let docResults = { checks: [], nameQuestions: [] };
  if (!aiOn) return { checks: [aiUnavailableCheck('document_reading')], docResults };

  /** @type {Partial<Record<DocType, Extraction>>} */
  const extractions = {};
  /** @type {Check[]} */
  const checks = [];

  for (const d of docs) {
    try {
      const { meta, ...extraction } = await ai.extract(d.buffer, d.filename, d.docType);
      await insertAiCall(db, runId, 'extract', meta);
      extractions[d.docType] = extraction;
      await updateDocumentExtraction(db, runId, d.docType, extraction.isScanned, extraction.hiddenText.found, extraction);
    } catch (err) {
      await insertAiCall(db, runId, 'extract', null, aiFailure(err));
      checks.push(aiUnavailableCheck('document_reading'));
    }
  }
  docResults = runDocumentChecks(form, extractions, config.confidenceThreshold);
  return { checks: dedupeById([...checks, ...docResults.checks.filter(isReadingCheck)]), docResults };
}
