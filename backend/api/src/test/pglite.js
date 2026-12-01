// PGlite adapter implementing the Db interface for in-process Postgres tests (used by test/harness.js).
import { makeDb, noNestedTx } from '../db/database.js';

/**
 * @typedef {import('@electric-sql/pglite').PGliteInterface} PGliteInterface
 * @typedef {import('../types.js').Db} Db
 */

/**
 * Tests run on PGlite: real Postgres compiled to WebAssembly, in-process. No Docker or server needed, in CI either.
 * @param {PGliteInterface} pg
 * @returns {Db}
 */
export function pgliteDb(pg) {
  return makeDb(
    (sql, params) => pg.query(sql, params),
    (sql) => pg.exec(sql),
    (fn) => pg.transaction((tx) => fn(makeDb((s, p) => tx.query(s, p), (s) => tx.exec(s), noNestedTx, async () => {}))),
    () => pg.close(),
  );
}
