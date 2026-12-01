/**
 * End-to-end smoke test against a RUNNING system (API + worker + AI service, mock or live Groq).
 * Plays every sample scenario like a real user: sign up, load the sample, upload its PDFs,
 * wait for the decision, then compare what the reviewer sees with scenarios.json `expected`.
 *
 *   SMOKE_BASE_URL=http://localhost:4000 SEED_REVIEWER_PASSWORD=... npm run smoke -w @onboard/api
 */
import { download, post, send, Session, waitForDecision, type Sample, type SampleListItem } from './client';

const REVIEWER = { email: 'reviewer@payvora.example', password: process.env.SEED_REVIEWER_PASSWORD ?? '' };

async function submit(s: Session, form: unknown, docs: { docType: string; url: string }[]): Promise<string> {
  const runId = await send(s, form, await download(s, docs));
  await waitForDecision(s, runId);
  return runId;
}

async function main() {
  const reviewer = new Session();
  await reviewer.json('/api/auth/login', post(REVIEWER));
  const { scenarios } = await reviewer.json<{ scenarios: SampleListItem[] }>('/api/samples');
  if (scenarios.length === 0) throw new Error('No scenarios: is DEMO_MODE on and samples/scenarios.json present?');

  let failures = 0;
  const line = (key: string, expected: string, actual: string, ok: boolean, ms: number) => {
    if (!ok) failures++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${key.padEnd(12)} expected ${expected.padEnd(32)} got ${actual.padEnd(32)} ${ms} ms`);
  };
  const summary = (r: { status: string; risk: string; needsConfirmation: boolean }) => `${r.status}/${r.risk}/${r.needsConfirmation ? 'confirm' : 'auto'}`;

  for (const sc of scenarios) {
    const merchant = new Session();
    await merchant.json('/api/auth/signup', post({ email: `smoke-${sc.key.toLowerCase()}-${Date.now()}@example.com`, password: 'smoke-test-pass' }));
    const sample = await merchant.json<Sample>(`/api/samples/${sc.key}`);
    const started = Date.now();
    const runId = await submit(merchant, sample.form, sample.documents);
    const r = await reviewer.json<{ status: string; risk: string; needsConfirmation: boolean }>(`/api/runs/${runId}`);
    const want = sc.expected ? `${sc.expected.status}/${sc.expected.risk}/${sc.expected.needs_confirmation ? 'confirm' : 'auto'}` : '(none)';
    line(sc.key, want, summary(r), !sc.expected || summary(r) === want, Date.now() - started);

    if (sample.followupDocuments.length) {
      const t0 = Date.now();
      const run2 = await submit(merchant, sample.form, sample.followupDocuments);
      const r2 = await reviewer.json<{ status: string; risk: string; needsConfirmation: boolean }>(`/api/runs/${run2}`);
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
