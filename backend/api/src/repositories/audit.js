// Audit log repository: inserts immutable audit trail events (used by services).
import { newId } from '../db/database.js';

/**
 * @typedef {import('../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @param {string | null} actorUserId
 * @param {string} action
 * @param {string} entity
 * @param {string | null} entityId
 * @param {Record<string, unknown>} [details]
 * @returns {Promise<void>}
 */
export async function insertAuditEvent(db, actorUserId, action, entity, entityId, details = {}) {
  await db.query('INSERT INTO audit_events (id, actor_user_id, action, entity, entity_id, details) VALUES ($1, $2, $3, $4, $5, $6)', [
    newId(), actorUserId, action, entity, entityId, JSON.stringify(details),
  ]);
}
