import { PGlite, type PGliteInterface } from '@electric-sql/pglite';
import type { MerchantForm } from '@onboard/rules';
import request from 'supertest';
import { createApp } from '../app';
import { seedStaffAccounts } from '../auth';
import { loadConfig } from '../config';
import { migrate } from '../db/database';
import { Worker } from '../worker';
import { FakeAi } from './fake-ai';
import { pgliteDb } from './pglite';
import { pdf, scriptScenarios } from './scenarios';

export const REVIEWER = { email: 'reviewer@payvora.example', password: 'reviewer-test-pass' };
export const ADMIN = { email: 'admin@payvora.example', password: 'admin-test-pass' };

const config = loadConfig({
  NODE_ENV: 'test',
  SEED_REVIEWER_PASSWORD: REVIEWER.password,
  SEED_ADMIN_PASSWORD: ADMIN.password,
});

// Migrating and seeding takes ~1.5 s, so it is done once per test file; each test gets a ~0.3 s clone.
let template: PGlite | undefined;
async function freshDatabase(): Promise<PGliteInterface> {
  if (!template) {
    template = new PGlite();
    const db = pgliteDb(template);
    await migrate(db);
    await seedStaffAccounts(db, config);
  }
  return template.clone();
}

/** Call from afterAll in each test file. */
export async function closeTemplate(): Promise<void> {
  await template?.close();
  template = undefined;
}

/**
 * A fresh app with its own Postgres database and a scripted fake AI.
 * The worker is never started: tests call `t.worker.drain()` (via submit) to process the queue on demand.
 */
export async function makeTestApp() {
  const db = pgliteDb(await freshDatabase());
  const ai = new FakeAi();
  scriptScenarios(ai);
  const worker = new Worker({ db, ai, config }, { concurrency: 1, pollMs: 10, staleAfterSeconds: config.worker.staleAfterSeconds });
  const app = createApp({ config, db, ai, onQueued: () => {} });
  return { app, db, ai, worker, config, close: () => db.close() };
}

export type TestApp = Awaited<ReturnType<typeof makeTestApp>>;

export async function login(t: TestApp, who: { email: string; password: string }) {
  const agent = request.agent(t.app);
  await agent.post('/api/auth/login').send(who).expect(200);
  return agent;
}

let n = 0;
export async function newMerchant(t: TestApp) {
  const agent = request.agent(t.app);
  await agent.post('/api/auth/signup').send({ email: `merchant${++n}@example.com`, password: 'merchant-pass-1' }).expect(201);
  return agent;
}

/** Submit an application (it is queued) and let the worker process the queue. Pass `process: false` to leave it queued. */
export async function submit(
  t: TestApp,
  agent: request.Agent,
  form: MerchantForm,
  docs: { tax_certificate?: string; bank_proof?: string },
  { process = true } = {},
) {
  let req = agent.post('/api/applications').field('form', JSON.stringify(form));
  if (docs.tax_certificate) req = req.attach('tax_certificate', pdf(docs.tax_certificate), 'gst-certificate.pdf');
  if (docs.bank_proof) req = req.attach('bank_proof', pdf(docs.bank_proof), 'bank-proof.pdf');
  const res = await req.expect(202);
  if (process) await t.worker.drain();
  return res.body.runId as string;
}
