import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/**
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').Row} Row
 * @typedef {(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>} QueryFn
 */

/**
 * @param {QueryFn} q
 * @param {(sql: string) => Promise<unknown>} exec
 * @param {Db['tx']} tx
 * @param {() => Promise<void>} close
 * @returns {Db}
 */
export function makeDb(q, exec, tx, close) {
  return {
    query: async (sql, params) => /** @type {any[]} */ ((await q(sql, params)).rows),
    one: async (sql, params) => /** @type {any} */ ((await q(sql, params)).rows[0]),
    exec: async (sql) => {
      await exec(sql);
    },
    tx,
    close,
  };
}

/** @type {Db['tx']} */
export const noNestedTx = () => Promise.reject(new Error('Nested transactions are not supported.'));

/**
 * @param {pg.Pool} pool
 * @returns {Db}
 */
export function postgresDb(pool) {
  return makeDb(
    (sql, params) => pool.query(sql, params),
    (sql) => pool.query(sql),
    async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(makeDb((s, p) => client.query(s, p), (s) => client.query(s), noNestedTx, async () => {}));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    () => pool.end(),
  );
}

/**
 * Connect to Postgres and apply any migrations it hasn't seen yet.
 * @param {string} url
 * @param {number} poolMax
 * @returns {Promise<Db>}
 */
export async function openDatabase(url, poolMax) {
  const pool = new pg.Pool({ connectionString: url, max: poolMax });
  pool.on('error', (err) => console.error('[db] idle connection error', err.message)); // e.g. the server restarted; the pool reconnects
  const db = postgresDb(pool);
  await migrate(db);
  return db;
}

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));
const MIGRATION_LOCK = 724_001; // any fixed number; shared by every API and worker process

/**
 * Plain SQL files, applied in name order, each exactly once. Safe when several copies start at the same time.
 * @param {Db} db
 * @returns {Promise<void>}
 */
export async function migrate(db) {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()) {
    await db.tx(async (t) => {
      // An advisory lock: if two processes start together, the second waits here, then sees the migration as applied.
      await t.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
      if (await t.one('SELECT 1 FROM schema_migrations WHERE name = $1', [file])) return;
      await t.exec(readFileSync(MIGRATIONS_DIR + file, 'utf8'));
      await t.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    });
  }
}

/** @returns {string} */
export const newId = () => randomUUID();

/**
 * @param {Db} db
 * @param {string | null} actorUserId
 * @param {string} action
 * @param {string} entity
 * @param {string | null} entityId
 * @param {Record<string, unknown>} [details]
 * @returns {Promise<void>}
 */
export async function audit(db, actorUserId, action, entity, entityId, details = {}) {
  await db.query('INSERT INTO audit_events (id, actor_user_id, action, entity, entity_id, details) VALUES ($1, $2, $3, $4, $5, $6)', [
    newId(), actorUserId, action, entity, entityId, JSON.stringify(details),
  ]);
}

/**
 * @param {Db} db
 * @returns {Promise<boolean>}
 */
export async function isAiEnabled(db) {
  const row = await db.one("SELECT value FROM settings WHERE key = 'ai_enabled'");
  return row?.value !== 'false';
}
