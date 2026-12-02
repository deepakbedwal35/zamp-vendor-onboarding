// PGlite + FakeAi test app factory and helpers (used by *.test.js).
import { PGlite } from '@electric-sql/pglite';
import request from 'supertest';
import { loadConfig } from '../config/index.js';
import { migrate } from '../db/database.js';
import { createApp } from '../http/app.js';
import { Worker } from '../jobs/worker.js';
import { seedReferenceData } from '../scripts/seed-reference.js';
import { DEMO_ACCOUNTS, seedDemoAccounts } from '../services/auth.js';
import { FakeAi } from './fake-ai.js';
import { pgliteDb } from './pglite.js';
import { pdf, scriptScenarios } from './scenarios.js';

/**
 * @typedef {import('@electric-sql/pglite').PGliteInterface} PGliteInterface
 * @typedef {Awaited<ReturnType<typeof makeTestApp>>} TestApp
 */

export const REVIEWER = { email: DEMO_ACCOUNTS.reviewer.email, password: 'reviewer-test-pass' };
export const ADMIN = { email: DEMO_ACCOUNTS.admin.email, password: 'admin-test-pass' };
export const VENDOR = { email: DEMO_ACCOUNTS.vendor.email, password: 'vendor-test-pass' };

const config = loadConfig({
  NODE_ENV: 'test',
  SEED_REVIEWER_PASSWORD: REVIEWER.password,
  SEED_ADMIN_PASSWORD: ADMIN.password,
  SEED_VENDOR_PASSWORD: VENDOR.password,
});

// Migrating and seeding takes ~1.5 s, so it is done once per test file; each test
// gets a ~0.3 s clone of the template database.
/** @type {PGlite | undefined} */
let template;
/** @returns {Promise<PGliteInterface>} */
async function freshDatabase() {
  if (!template) {
    template = new PGlite();
    const db = pgliteDb(template);
    await migrate(db);
    await seedReferenceData(db);
    await seedDemoAccounts(db, config);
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
 * A fresh app with its own Postgres database and a scripted fake AI. The worker is
 * never started on a timer: tests call `t.worker.drain()` to process the queue.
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
export async function newVendorUser(t) {
  const agent = request.agent(t.app);
  n += 1;
  await agent.post('/api/auth/signup').send({ email: `vendor${n}@example.com`, password: 'vendor-pass-1' }).expect(201);
  return agent;
}

/**
 * Upload a scenario's invoice and let the worker process it.
 * @param {TestApp} t
 * @param {request.Agent} agent
 * @param {string} scenarioKey
 * @param {{ process?: boolean, filename?: string }} [opts]
 * @returns {Promise<{ invoiceId: string, runId: string }>}
 */
export async function submit(t, agent, scenarioKey, { process: processIt = true, filename } = {}) {
  const res = await agent
    .post('/api/invoices')
    .attach('files', pdf(scenarioKey), filename ?? `${scenarioKey}.pdf`)
    .expect(202);
  if (processIt) await t.worker.drain();
  return res.body.invoices[0];
}

/**
 * Upload several invoices in one request.
 * @param {TestApp} t
 * @param {request.Agent} agent
 * @param {string[]} scenarioKeys
 */
export async function submitBatch(t, agent, scenarioKeys) {
  let req = agent.post('/api/invoices');
  for (const key of scenarioKeys) req = req.attach('files', pdf(key), `${key}.pdf`);
  const res = await req.expect(202);
  await t.worker.drain();
  return res.body.invoices;
}

/**
 * The reviewer's full view of a run.
 * @param {request.Agent} agent
 * @param {string} runId
 */
export async function runView(agent, runId) {
  return (await agent.get(`/api/runs/${runId}`).expect(200)).body;
}

/**
 * Every check from every stage of a run, flattened, so a test can assert on one by id.
 * @param {Record<string, any>} view
 * @returns {Array<Record<string, any>>}
 */
export const allChecks = (view) => view.steps.flatMap((/** @type {any} */ s) => s.checks);

/**
 * @param {Record<string, any>} view
 * @param {string} id
 */
export const checkById = (view, id) => allChecks(view).find((c) => c.id === id);
