// Samples service: loads demo scenarios and safely resolves sample PDF paths (used by controllers/samples.js).
import { existsSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { notFound } from '../http/middleware/error.js';

/**
 * @typedef {import('../types.js').Config} Config
 */

/**
 * @typedef {Object} Scenario
 * @property {string} key
 * @property {string} title
 * @property {unknown} [expected]
 * @property {Record<string, unknown>} form
 * @property {Record<string, string>} documents
 * @property {{ documents: Record<string, string> } | null} followup
 */

/**
 * @param {string} root
 * @returns {Scenario[]}
 */
function loadScenarios(root) {
  const file = resolve(root, 'scenarios.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
}

/**
 * @param {Config} config
 */
export function listSamples(config) {
  const root = resolve(config.samplesDir);
  return config.demoMode
    ? loadScenarios(root).map((s) => ({ key: s.key, title: s.title, expected: s.expected ?? null, hasFollowup: Boolean(s.followup) }))
    : [];
}

/**
 * @param {Config} config
 * @param {string} key
 */
export function getSample(config, key) {
  if (!config.demoMode) throw notFound();
  const root = resolve(config.samplesDir);
  const s = loadScenarios(root).find((x) => x.key === key);
  if (!s) throw notFound();
  return {
    key: s.key,
    title: s.title,
    form: s.form,
    documents: Object.keys(s.documents).map((docType) => ({ docType, url: `/api/samples/${s.key}/documents/${docType}` })),
    followupDocuments: s.followup ? Object.keys(s.followup.documents).map((docType) => ({ docType, url: `/api/samples/${s.key}/followup/documents/${docType}` })) : [],
  };
}

/**
 * @param {Config} config
 * @param {string} key
 * @param {string} docType
 * @param {boolean} followup
 * @returns {string}
 */
export function getSamplePdfPath(config, key, docType, followup) {
  if (!config.demoMode) throw notFound();
  const root = resolve(config.samplesDir);
  const s = loadScenarios(root).find((x) => x.key === key);
  if (!s) throw notFound();
  const relative = followup ? s.followup?.documents[docType] : s.documents[docType];
  if (!relative) throw notFound();
  const abs = resolve(root, relative);
  if (!abs.startsWith(root + sep) || !existsSync(abs)) throw notFound(); // no path traversal outside samples/
  return abs;
}
