// Vendors repository: the approved-vendor master (used by services, pipeline, views).
import { newId } from '../db/database.js';

/**
 * @typedef {import('@ap/rules').Vendor} Vendor
 * @typedef {import('../types.js').Db} Db
 */

/**
 * Shape a database row as the Vendor the rules expect.
 * @param {Record<string, any>} row
 * @returns {Vendor}
 */
export function toVendor(row) {
  return {
    id: row.id,
    name: row.name,
    alsoKnownAs: row.also_known_as ?? [],
    taxId: row.tax_id,
    approved: row.approved,
    bankAccountLast4: row.bank_account_last4,
  };
}

/**
 * @param {Db} db
 * @param {string} id
 * @returns {Promise<Vendor | undefined>}
 */
export async function findVendorById(db, id) {
  const row = await db.one('SELECT * FROM vendors WHERE id = $1', [id]);
  return row ? toVendor(row) : undefined;
}

/**
 * @param {Db} db
 * @param {string} userId
 * @returns {Promise<Vendor | undefined>}
 */
export async function findVendorByUserId(db, userId) {
  const row = await db.one('SELECT * FROM vendors WHERE user_id = $1', [userId]);
  return row ? toVendor(row) : undefined;
}

/**
 * Every vendor, for the matcher to search. The master is small enough to load in
 * full; a real deployment would narrow this by a candidate query first.
 * @param {Db} db
 * @returns {Promise<Vendor[]>}
 */
export async function listVendors(db) {
  const rows = await db.query('SELECT * FROM vendors ORDER BY name');
  return rows.map(toVendor);
}

/**
 * @param {Db} db
 * @param {{ id?: string, userId?: string | null, name: string, alsoKnownAs?: string[], taxId?: string | null, approved?: boolean, bankAccountLast4?: string | null }} v
 * @returns {Promise<string>}
 */
export async function insertVendor(db, v) {
  const id = v.id ?? newId();
  await db.query(
    `INSERT INTO vendors (id, user_id, name, also_known_as, tax_id, approved, bank_account_last4)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`,
    [id, v.userId ?? null, v.name, JSON.stringify(v.alsoKnownAs ?? []), v.taxId ?? null, v.approved ?? true, v.bankAccountLast4 ?? null],
  );
  return id;
}

/**
 * @param {Db} db
 * @param {string} id
 * @param {boolean} approved
 * @returns {Promise<void>}
 */
export async function setVendorApproved(db, id, approved) {
  await db.query('UPDATE vendors SET approved = $1 WHERE id = $2', [approved, id]);
}
