// Merchants repository: SQL queries for merchant profiles and activation (used by services, pipeline, views).
import { newId } from '../db/database.js';

/**
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').MerchantRow} MerchantRow
 */

/**
 * @param {Db} db
 * @param {string} id
 * @returns {Promise<MerchantRow | undefined>}
 */
export function findMerchantById(db, id) {
  return db.one('SELECT * FROM merchants WHERE id = $1', [id]);
}

/**
 * @param {Db} db
 * @param {string} userId
 * @returns {Promise<{ id: string } | undefined>}
 */
export function findMerchantIdByUserId(db, userId) {
  return db.one('SELECT id FROM merchants WHERE user_id = $1', [userId]);
}

/**
 * @param {Db} db
 * @param {string} merchantId
 * @returns {Promise<{ user_id: string } | undefined>}
 */
export function findMerchantUserId(db, merchantId) {
  return db.one('SELECT user_id FROM merchants WHERE id = $1', [merchantId]);
}

/**
 * @param {Db} db
 * @param {string} userId
 * @param {MerchantForm} form
 * @param {string} panMasked
 * @returns {Promise<{ id: string, latest_run_id: string | null }>}
 */
export async function upsertMerchant(db, userId, form, panMasked) {
  return /** @type {Promise<{ id: string, latest_run_id: string | null }>} */ (db.one(
    `INSERT INTO merchants (id, user_id, legal_name, trade_name, entity_type, state, pan_masked) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id) DO UPDATE SET legal_name = EXCLUDED.legal_name, trade_name = EXCLUDED.trade_name,
       entity_type = EXCLUDED.entity_type, state = EXCLUDED.state, pan_masked = EXCLUDED.pan_masked
     RETURNING id, latest_run_id`,
    [newId(), userId, form.legalName, form.tradeName ?? null, form.entityType, form.state, panMasked],
  ));
}

/**
 * @param {Db} db
 * @param {string} merchantId
 * @param {string} runId
 * @returns {Promise<void>}
 */
export async function setMerchantLatestRun(db, merchantId, runId) {
  await db.query('UPDATE merchants SET latest_run_id = $1 WHERE id = $2', [runId, merchantId]);
}

/**
 * @param {Db} db
 * @param {string} merchantId
 * @param {boolean} active
 * @returns {Promise<void>}
 */
export async function setMerchantActivated(db, merchantId, active) {
  await db.query(`UPDATE merchants SET activated_at = ${active ? 'now()' : 'NULL'} WHERE id = $1`, [merchantId]);
}
