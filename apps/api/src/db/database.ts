import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export type Row = Record<string, unknown>;

/**
 * The small slice of SQL access the app uses: parameterised queries ($1, $2, …) and transactions.
 * Production uses a node-postgres pool (below); tests use PGlite, a real Postgres in-process (src/test/pglite.ts).
 */
export interface Db {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Row>(sql: string, params?: unknown[]): Promise<T | undefined>;
  /** Several statements, no parameters. Only used for migrations. */
  exec(sql: string): Promise<void>;
  /** Runs `fn` in one transaction: everything commits together or nothing does. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

type QueryFn = (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;

export function makeDb(q: QueryFn, exec: (sql: string) => Promise<unknown>, tx: Db['tx'], close: () => Promise<void>): Db {
  return {
    query: async <T>(sql: string, params?: unknown[]) => (await q(sql, params)).rows as T[],
    one: async <T>(sql: string, params?: unknown[]) => (await q(sql, params)).rows[0] as T | undefined,
    exec: async (sql) => {
      await exec(sql);
    },
    tx,
    close,
  };
}

export const noNestedTx: Db['tx'] = () => Promise.reject(new Error('Nested transactions are not supported.'));

export function postgresDb(pool: pg.Pool): Db {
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

/** Connect to Postgres and apply any migrations it hasn't seen yet. */
export async function openDatabase(url: string, poolMax: number): Promise<Db> {
  const pool = new pg.Pool({ connectionString: url, max: poolMax });
  pool.on('error', (err) => console.error('[db] idle connection error', err.message)); // e.g. the server restarted; the pool reconnects
  const db = postgresDb(pool);
  await migrate(db);
  return db;
}

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));
const MIGRATION_LOCK = 724_001; // any fixed number; shared by every API and worker process

/** Plain SQL files, applied in name order, each exactly once. Safe when several copies start at the same time. */
export async function migrate(db: Db): Promise<void> {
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

export const newId = () => randomUUID();

export async function audit(db: Db, actorUserId: string | null, action: string, entity: string, entityId: string | null, details: Record<string, unknown> = {}): Promise<void> {
  await db.query('INSERT INTO audit_events (id, actor_user_id, action, entity, entity_id, details) VALUES ($1, $2, $3, $4, $5, $6)', [
    newId(), actorUserId, action, entity, entityId, JSON.stringify(details),
  ]);
}

export async function isAiEnabled(db: Db): Promise<boolean> {
  const row = await db.one<{ value: string }>("SELECT value FROM settings WHERE key = 'ai_enabled'");
  return row?.value !== 'false';
}
