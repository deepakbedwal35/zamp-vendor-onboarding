// Samples API client: lists and downloads demo scenario forms and PDFs (used by pages/Apply.jsx).
import { api, fetchFile } from './client.js';

/**
 * @typedef {import('../utils/types.js').DocType} DocType
 * @typedef {import('../utils/types.js').Sample} Sample
 * @typedef {import('../utils/types.js').SampleDoc} SampleDoc
 * @typedef {import('../utils/types.js').SampleSummary} SampleSummary
 */

/** @returns {Promise<SampleSummary[]>} */
export function fetchSamples() {
  return /** @type {Promise<{ scenarios: SampleSummary[] }>} */ (api('/api/samples')).then((r) => r.scenarios);
}

/**
 * @param {string} key
 * @param {boolean} followup
 * @returns {Promise<{ sample: Sample, followup: boolean, loaded: Partial<Record<DocType, File>> }>}
 */
export async function loadSampleFiles(key, followup) {
  const sample = /** @type {Sample} */ (await api(`/api/samples/${encodeURIComponent(key)}`));
  /** @type {SampleDoc[]} */
  const docs = followup ? sample.followupDocuments : sample.documents;
  const loaded = await Promise.all(docs.map(async (d) => /** @type {const} */ ([d.docType, await fetchFile(d.url, d.docType)])));
  return { sample, followup, loaded: /** @type {Partial<Record<DocType, File>>} */ (Object.fromEntries(loaded)) };
}
