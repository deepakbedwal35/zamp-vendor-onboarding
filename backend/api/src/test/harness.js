// PGlite + FakeAi test app factory and auth/submission helpers (used by *.test.js).
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { loadConfig } from '../config/index.js';
import { migrate } from '../db/database.js';
import { createApp } from '../http/app.js';
import { Worker } from '../jobs/worker.js';
import { seedStaffAccounts } from '../services/auth.js';
import { FakeAi } from './fake-ai.js';
import { pgliteDb } from './pglite.js';
import { pdf, scriptScenarios } from './scenarios.js';

/**
 * @typedef {import('@electric-sql/pglite').PGliteInterface} PGliteInterface
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {Awaited<ReturnType<typeof makeTestApp>>} TestApp
 */

export const REVIEWER = { email: 'reviewer@payvora.example', password: 'reviewer-test-pass' };
export const ADMIN = { email: 'admin@payvora.example', password: 'admin-test-pass' };

const config = loadConfig({
  NODE_ENV: 'test',
  SEED_REVIEWER_PASSWORD: REVIEWER.password,
  SEED_ADMIN_PASSWORD: ADMIN.password,
});

// Migrating and seeding takes ~1.5 s, so it is done once per test file; each test gets a ~0.3 s clone.
/** @type {PGlite | undefined} */
let template;
/** @returns {Promise<PGliteInterface>} */
async function freshDatabase() {
  if (!template) {
    template = new PGlite();
    const db = pgliteDb(template);
    await migrate(db);
    await seedStaffAccounts(db, config);
  }
  return template.clone();
}

/**
 * Call from afterAll in each test file.
 * @returns {Promise<void>}
 */
export async function closeTemplate() {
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

/**
 * @param {TestApp} t
 * @param {{ email: string, password: string }} who
 */
export async function login(t, who) {
  const agent = request.agent(t.app);
  await agent.post('/api/auth/login').send(who).expect(200);
  return agent;
}

let n = 0;
/** @param {TestApp} t */
export async function newMerchant(t) {
  const agent = request.agent(t.app);
  await agent.post('/api/auth/signup').send({ email: `merchant${++n}@example.com`, password: 'merchant-pass-1' }).expect(201);
  return agent;
}

/**
 * Submit an application (it is queued) and let the worker process the queue. Pass `process: false` to leave it queued.
 * @param {TestApp} t
 * @param {request.Agent} agent
 * @param {MerchantForm} form
 * @param {{ tax_certificate?: string, bank_proof?: string }} docs
 * @param {{ process?: boolean }} [opts]
 * @returns {Promise<string>}
 */
export async function submit(t, agent, form, docs, { process = true } = {}) {
  let req = agent.post('/api/applications').field('form', JSON.stringify(form));
  if (docs.tax_certificate) req = req.attach('tax_certificate', pdf(docs.tax_certificate), 'gst-certificate.pdf');
  if (docs.bank_proof) req = req.attach('bank_proof', pdf(docs.bank_proof), 'bank-proof.pdf');
  const res = await req.expect(202);
  if (process) await t.worker.drain();
  return res.body.runId;
}
