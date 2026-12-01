// Applications API client: multipart form builder, submission, and run queries (used by merchant pages and hooks).
import { api } from './client.js';

/**
 * @typedef {import('../utils/types.js').DocType} DocType
 * @typedef {import('../utils/types.js').MerchantForm} MerchantForm
 * @typedef {import('../utils/types.js').MerchantRun} MerchantRun
 * @typedef {import('../utils/types.js').MerchantRunSummary} MerchantRunSummary
 */

/**
 * The multipart body for POST /api/applications: `form` as JSON plus any chosen files.
 * @param {MerchantForm} form
 * @param {Partial<Record<DocType, File>>} files
 * @returns {FormData}
 */
export function buildApplicationData(form, files) {
  const data = new FormData();
  const { tradeName, ...rest } = form;
  data.append('form', JSON.stringify(tradeName?.trim() ? { ...rest, tradeName } : rest));
  for (const [docType, file] of Object.entries(files)) {
    if (file) data.append(docType, file);
  }
  return data;
}

/** @returns {Promise<MerchantRunSummary[]>} */
export function fetchApplications() {
  return /** @type {Promise<{ runs: MerchantRunSummary[] }>} */ (api('/api/applications')).then((r) => r.runs);
}

/**
 * @param {MerchantForm} form
 * @param {Partial<Record<DocType, File>>} files
 * @returns {Promise<{ runId: string }>}
 */
export function submitApplication(form, files) {
  return api('/api/applications', { method: 'POST', body: buildApplicationData(form, files) });
}

/**
 * @param {string} runId
 * @returns {Promise<MerchantRun>}
 */
export function fetchMerchantRun(runId) {
  return api(`/api/runs/${runId}`);
}
