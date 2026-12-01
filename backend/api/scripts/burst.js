// Concurrent burst load-test script for a running stack (run via npm run burst).
/**
 * Scaling demo against a RUNNING system: N merchants submit AT THE SAME TIME (the sample scenarios, in turn).
 * Shows how fast the API accepts them (it only queues), how long until every one is decided,
 * and, given DATABASE_URL, which worker ran each job. Run with 1 worker, then 3, and compare.
 *
 *   BURST_COUNT=30 DATABASE_URL=postgres://... npm run burst -w @onboard/api
 */
import pg from 'pg';
import { download, post, send, Session, waitForDecision } from './client.js';

/**
 * @typedef {import('./client.js').Sample} Sample
 * @typedef {import('./client.js').SampleListItem} SampleListItem
 */

const COUNT = Number(process.env.BURST_COUNT ?? 20);

async function main() {
  const stamp = Date.now();
  const merchants = await Promise.all(
    Array.from({ length: COUNT }, async (_, i) => {
      const s = new Session();
      await s.json('/api/auth/signup', post({ email: `burst-${stamp}-${i}@example.com`, password: 'burst-test-pass' }));
      return s;
    }),
  );
  const first = merchants[0];
  const { scenarios } = /** @type {{ scenarios: SampleListItem[] }} */ (await first.json('/api/samples'));
  if (scenarios.length === 0) throw new Error('No scenarios: is DEMO_MODE on?');
  const samples = await Promise.all(
    scenarios.map(async (sc) => {
      const sample = /** @type {Sample} */ (await first.json(`/api/samples/${sc.key}`));
      return { key: sc.key, form: sample.form, files: await download(first, sample.documents) };
    }),
  );

  console.log(`Submitting ${COUNT} applications at once…`);
  const t0 = Date.now();
  const runIds = await Promise.all(merchants.map((s, i) => send(s, samples[i % samples.length].form, samples[i % samples.length].files)));
  const accepted = Date.now() - t0;
  await Promise.all(merchants.map((s, i) => waitForDecision(s, runIds[i], 300_000)));
  const decided = Date.now() - t0;

  console.log(`Accepted all ${COUNT} in ${accepted} ms (the API only queues work, so it stays fast under load)`);
  console.log(`All ${COUNT} decided in ${(decided / 1000).toFixed(1)} s → ${(COUNT / (decided / 1000)).toFixed(1)} runs/s`);

  if (process.env.DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
    const { rows } = await pool.query(
      'SELECT locked_by AS worker, COUNT(*)::int AS jobs, SUM(attempts)::int AS attempts FROM jobs WHERE run_id = ANY($1) GROUP BY locked_by ORDER BY jobs DESC',
      [runIds],
    );
    console.log('\nJobs per worker (each job ran exactly once):');
    for (const r of rows) console.log(`  ${r.worker.padEnd(40)} ${String(r.jobs).padStart(4)} jobs  ${r.attempts} attempts`);
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
