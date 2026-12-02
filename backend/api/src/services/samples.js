// Samples service: the demo scenarios and their PDFs.
//
// Each scenario is one invoice PDF plus a note about what it is meant to exercise,
// so the whole process can be demonstrated without anyone having to find a real
// invoice. Everything in samples/ is synthetic.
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
 * @property {string} what - what this invoice is, in one line
 * @property {string} why - what it is meant to exercise
 * @property {string} expected - the decision the rules should reach
 * @property {boolean} [edgeCase] - one of the designed edge cases, not the happy path
 * @property {string} file - path to the PDF, relative to samples/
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
  if (!config.demoMode) return [];
  return loadScenarios(resolve(config.samplesDir)).map((s) => ({
    key: s.key,
    title: s.title,
    what: s.what,
    why: s.why,
    expected: s.expected,
    edgeCase: Boolean(s.edgeCase),
    url: `/api/samples/${s.key}/file`,
  }));
}

/**
 * @param {Config} config
 * @param {string} key
 */
export function getSample(config, key) {
  if (!config.demoMode) throw notFound();
  const s = loadScenarios(resolve(config.samplesDir)).find((x) => x.key === key);
  if (!s) throw notFound();
  return { ...s, url: `/api/samples/${s.key}/file` };
}

/**
 * Resolve a scenario's PDF to an absolute path.
 *
 * The resolved path is checked to still be inside samples/, so a scenarios.json
 * entry cannot be used to read a file from anywhere else on the host.
 *
 * @param {Config} config
 * @param {string} key
 * @returns {{ path: string, filename: string }}
 */
export function getSamplePdfPath(config, key) {
  if (!config.demoMode) throw notFound();
  const root = resolve(config.samplesDir);
  const s = loadScenarios(root).find((x) => x.key === key);
  if (!s) throw notFound();
  const abs = resolve(root, s.file);
  if (!abs.startsWith(root + sep) || !existsSync(abs)) throw notFound();
  return { path: abs, filename: s.file.split('/').pop() ?? 'invoice.pdf' };
}
