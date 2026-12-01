import type { PGliteInterface } from '@electric-sql/pglite';
import { makeDb, noNestedTx, type Db } from '../db/database';

/** Tests run on PGlite: real Postgres compiled to WebAssembly, in-process. No Docker or server needed, in CI either. */
export function pgliteDb(pg: PGliteInterface): Db {
  return makeDb(
    (sql, params) => pg.query(sql, params),
    (sql) => pg.exec(sql),
    (fn) => pg.transaction((tx) => fn(makeDb((s, p) => tx.query(s, p), (s) => tx.exec(s), noNestedTx, async () => {}))),
    () => pg.close(),
  );
}
