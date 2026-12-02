// Environment variable loader and Zod config schema (used by server.js, worker.js, test/harness.js).
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/**
 * @typedef {import('../types.js').Config} Config
 */

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  // Local default matches docker-compose.yml (port 5433, local development only). Production must set it explicitly.
  DATABASE_URL: z.string().default(''),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  RUN_WORKER: z.enum(['true', 'false']).default('true'),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
  WORKER_POLL_MS: z.coerce.number().int().positive().default(500),
  JOB_STALE_SECONDS: z.coerce.number().int().positive().default(600),
  JWT_SECRET: z.string().default(''),
  AI_SERVICE_URL: z.string().url().default('http://localhost:8000'),
  AI_INTERNAL_TOKEN: z.string().default(''),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(25_000),
  NAME_MATCH_THRESHOLD: z.coerce.number().min(0).max(1).default(0.8),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  DEMO_MODE: z.enum(['true', 'false']).default('true'),
  SAMPLES_DIR: z.string().default(`${REPO_ROOT}samples`),
  SEED_REVIEWER_PASSWORD: z.string().default(''),
  SEED_ADMIN_PASSWORD: z.string().default(''),
  SEED_VENDOR_PASSWORD: z.string().default(''),
  // Production image only: the folder with the built web app, which the API then serves (one origin, no CORS).
  WEB_DIST_DIR: z.string().default(''),
});

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {Config}
 */
export function loadConfig(env) {
  const e = schema.parse(env);
  let jwtSecret = e.JWT_SECRET;
  if (jwtSecret.length < 32) {
    if (e.NODE_ENV === 'production') throw new Error('JWT_SECRET must be set (at least 32 characters) in production');
    // Development and tests only: a random secret per process, so sessions reset on restart.
    jwtSecret = randomBytes(32).toString('hex');
  }
  let databaseUrl = e.DATABASE_URL;
  if (!databaseUrl) {
    if (e.NODE_ENV === 'production') throw new Error('DATABASE_URL must be set in production');
    databaseUrl = 'postgres://invoicecheck:invoicecheck-local-dev@localhost:5433/invoicecheck';
  }
  return {
    env: e.NODE_ENV,
    port: e.PORT,
    databaseUrl,
    dbPoolMax: e.DB_POOL_MAX,
    worker: { embedded: e.RUN_WORKER === 'true', concurrency: e.WORKER_CONCURRENCY, pollMs: e.WORKER_POLL_MS, staleAfterSeconds: e.JOB_STALE_SECONDS },
    jwtSecret,
    ai: { url: e.AI_SERVICE_URL, token: e.AI_INTERNAL_TOKEN, timeoutMs: e.AI_TIMEOUT_MS },
    nameMatchThreshold: e.NAME_MATCH_THRESHOLD,
    maxUploadBytes: e.MAX_UPLOAD_BYTES,
    demoMode: e.DEMO_MODE === 'true',
    samplesDir: e.SAMPLES_DIR,
    seed: {
      reviewerPassword: e.SEED_REVIEWER_PASSWORD,
      adminPassword: e.SEED_ADMIN_PASSWORD,
      vendorPassword: e.SEED_VENDOR_PASSWORD,
    },
    webDistDir: e.WEB_DIST_DIR || null,
  };
}

/**
 * Load the repo-root .env for local development (never committed).
 * @returns {void}
 */
export function loadEnvFile() {
  const rootEnv = `${REPO_ROOT}.env`;
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
}
