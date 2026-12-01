// Admin service: manages runtime AI toggle settings and audit logging (used by controllers/admin.js).
import { insertAuditEvent } from '../repositories/audit.js';
import { getAiEnabled, setAiEnabled } from '../repositories/settings.js';

/**
 * @typedef {import('../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @returns {Promise<{ aiEnabled: boolean }>}
 */
export async function getSettings(db) {
  return { aiEnabled: await getAiEnabled(db) };
}

/**
 * @param {Db} db
 * @param {string} actorUserId
 * @param {boolean} aiEnabled
 * @returns {Promise<{ aiEnabled: boolean }>}
 */
export async function updateAiSetting(db, actorUserId, aiEnabled) {
  await setAiEnabled(db, aiEnabled);
  await insertAuditEvent(db, actorUserId, 'toggle_ai', 'settings', 'ai_enabled', { aiEnabled });
  return { aiEnabled };
}
