// Samples API client: the demo invoices and their PDFs.
import { ApiError, api } from './client.js';

/**
 * @typedef {import('../utils/types.js').Scenario} Scenario
 */

/** @returns {Promise<Scenario[]>} */
export function fetchScenarios() {
  return /** @type {Promise<{ scenarios: Scenario[] }>} */ (api('/api/samples')).then((r) => r.scenarios);
}

/**
 * Fetch a sample PDF as a File, so it can be sent through the same upload path a real
 * invoice takes. The demo exercises the real pipeline, not a shortcut through it.
 * @param {Scenario} scenario
 * @returns {Promise<File>}
 */
export async function fetchScenarioFile(scenario) {
  const res = await fetch(scenario.url);
  if (!res.ok) throw new ApiError(res.status, 'sample_file', 'That sample invoice could not be loaded.');
  return new File([await res.blob()], `${scenario.key}.pdf`, { type: 'application/pdf' });
}
