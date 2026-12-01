// End-to-end smoke test script against a running stack (run via npm run smoke).
/**
 * End-to-end smoke test against a RUNNING system (API + worker + AI service, mock or live Groq).
 * Plays every sample scenario like a real user: sign up, load the sample, upload its PDFs,
 * wait for the decision, then compare what the reviewer sees with scenarios.json `expected`.
 *
 *   SMOKE_BASE_URL=http://localhost:4000 SEED_REVIEWER_PASSWORD=... npm run smoke -w @onboard/api
 */
import { download, post, send, Session, waitForDecision } from './client.js';

/**
 * @typedef {import('./client.js').Sample} Sample
 * @typedef {import('./client.js').SampleListItem} SampleListItem
 */

const REVIEWER = { email: 'reviewer@payvora.example', password: process.env.SEED_REVIEWER_PASSWORD ?? '' };

/**
 * @param {Session} s
 * @param {unknown} form
 * @param {{ docType: string, url: string }[]} docs
 * @returns {Promise<string>}
 */
async function submit(s, form, docs) {
  const runId = await send(s, form, await download(s, docs));
  await waitForDecision(s, runId);
  return runId;
}

async function main() {
  const reviewer = new Session();
  await reviewer.json('/api/auth/login', post(REVIEWER));
  const { scenarios } = /** @type {{ scenarios: SampleListItem[] }} */ (await reviewer.json('/api/samples'));
  if (scenarios.length === 0) throw new Error('No scenarios: is DEMO_MODE on and samples/scenarios.json present?');

  let failures = 0;
  /**
   * @param {string} key
   * @param {string} expected
   * @param {string} actual
   * @param {boolean} ok
   * @param {number} ms
   */
  const line = (key, expected, actual, ok, ms) => {
    if (!ok) failures++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${key.padEnd(12)} expected ${expected.padEnd(32)} got ${actual.padEnd(32)} ${ms} ms`);
  };
  /** @param {{ status: string, risk: string, needsConfirmation: boolean }} r */
  const summary = (r) => `${r.status}/${r.risk}/${r.needsConfirmation ? 'confirm' : 'auto'}`;

  for (const sc of scenarios) {
    const merchant = new Session();
    await merchant.json('/api/auth/signup', post({ email: `smoke-${sc.key.toLowerCase()}-${Date.now()}@example.com`, password: 'smoke-test-pass' }));
    const sample = /** @type {Sample} */ (await merchant.json(`/api/samples/${sc.key}`));
    const started = Date.now();
    const runId = await submit(merchant, sample.form, sample.documents);
    const r = /** @type {{ status: string, risk: string, needsConfirmation: boolean }} */ (await reviewer.json(`/api/runs/${runId}`));
    const want = sc.expected ? `${sc.expected.status}/${sc.expected.risk}/${sc.expected.needs_confirmation ? 'confirm' : 'auto'}` : '(none)';
    line(sc.key, want, summary(r), !sc.expected || summary(r) === want, Date.now() - started);

    if (sample.followupDocuments.length) {
      const t0 = Date.now();
      const run2 = await submit(merchant, sample.form, sample.followupDocuments);
      const r2 = /** @type {{ status: string, risk: string, needsConfirmation: boolean }} */ (await reviewer.json(`/api/runs/${run2}`));
      line(`${sc.key} resubmit`, 'APPROVED/LOW/auto', summary(r2), summary(r2) === 'APPROVED/LOW/auto', Date.now() - t0);
    }
  }
  console.log(failures ? `\n${failures} scenario(s) failed` : '\nAll scenarios behaved as expected');
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
