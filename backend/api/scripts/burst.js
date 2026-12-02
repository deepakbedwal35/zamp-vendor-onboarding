// Scaling demo against a RUNNING system: send N invoices at once and watch the queue
// drain. Run several workers to see it go faster.
//
//   npm run burst -w backend/api                   # 20 invoices
//   BURST_COUNT=60 npm run burst -w backend/api
//
// To actually see the difference, start the API with RUN_WORKER=false and run
// `npm run worker -w backend/api` in two or three terminals.
import { Session, sendSample, waitForDecision } from './client.js';

/**
 * @typedef {import('./client.js').Scenario} Scenario
 */

const COUNT = Number(process.env.BURST_COUNT ?? 20);

async function main() {
  const staff = await new Session().signIn('reviewer');
  const { scenarios } = /** @type {{ scenarios: Scenario[] }} */ (await staff.json('/api/samples'));
  if (scenarios.length === 0) throw new Error('no samples: is DEMO_MODE on?');

  console.log(`sending ${COUNT} invoices at once…`);
  const started = Date.now();

  // All at the same time, so the queue is genuinely contended rather than fed.
  const sent = await Promise.all(
    Array.from({ length: COUNT }, (_, i) => sendSample(staff, scenarios[i % scenarios.length])),
  );
  const queuedAt = Date.now();

  const depth = /** @type {any} */ (await staff.json('/api/review/stats')).queue;
  console.log(
    `queued in ${queuedAt - started} ms (${depth.queued} waiting, ${depth.running} in progress)`,
  );

  await Promise.all(sent.map(({ runId }) => waitForDecision(staff, runId, 300_000)));
  const total = Date.now() - started;

  console.log(
    `${COUNT} decided in ${(total / 1000).toFixed(1)} s `
    + `(${(total / COUNT).toFixed(0)} ms each, ${(COUNT / (total / 1000)).toFixed(1)}/s)`,
  );
}

await main();
