// Smoke test against a RUNNING system: send every sample invoice and check each one
// reaches the decision its scenario says it should.
//
//   npm run smoke -w backend/api        (needs the API, AI service and database up)
//
// This is the end-to-end check the unit tests cannot be: real HTTP, real Postgres, the
// real AI service, real PDFs.
import { Session, sendSample, waitForDecision } from './client.js';

/**
 * @typedef {import('./client.js').Scenario} Scenario
 */

/** Three samples depend on earlier ones, so order matters. */
const ORDER = [
  'happy',
  'split-po',
  'split-po-final',
  'near-duplicate-first',
  'near-duplicate',
  'currency-mismatch',
  'injection',
];

/** @param {Scenario[]} all */
const inOrder = (all) => [
  ...ORDER.map((key) => all.find((s) => s.key === key)).filter(Boolean),
  ...all.filter((s) => !ORDER.includes(s.key)),
];

async function main() {
  const staff = await new Session().signIn('reviewer');
  const { scenarios } = /** @type {{ scenarios: Scenario[] }} */ (await staff.json('/api/samples'));
  if (scenarios.length === 0) throw new Error('no samples: is DEMO_MODE on?');

  /** @type {string[]} */
  const failures = [];

  for (const scenario of inOrder(scenarios)) {
    const { runId } = await sendSample(staff, scenario);
    const run = await waitForDecision(staff, runId);
    const got = run.effectiveStatus;
    const ok = got === scenario.expected;
    if (!ok) failures.push(`${scenario.key}: expected ${scenario.expected}, got ${got}`);
    const mark = ok ? 'ok  ' : 'FAIL';
    console.log(`${mark} ${scenario.key.padEnd(22)} ${String(got).padEnd(9)} ${run.summary?.slice(0, 80) ?? ''}`);
  }

  const stats = /** @type {any} */ (await staff.json('/api/review/stats'));
  console.log(
    `\n${stats.runs} decided · ${stats.straightThrough} straight through `
    + `(${Math.round(stats.straightThroughRate * 100)}%) · ${stats.held} held · ${stats.rejected} rejected`,
  );

  if (failures.length) {
    console.error(`\n${failures.length} scenario(s) did not reach the expected decision:`);
    for (const f of failures) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log('\nevery scenario reached its expected decision');
}

await main();
