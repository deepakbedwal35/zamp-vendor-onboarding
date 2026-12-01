// Settings repository: SQL queries for runtime feature flags (used by services and pipeline).
/**
 * @typedef {import('../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @returns {Promise<boolean>}
 */
export async function getAiEnabled(db) {
  const row = await db.one("SELECT value FROM settings WHERE key = 'ai_enabled'");
  return row?.value !== 'false';
}

/**
 * @param {Db} db
 * @param {boolean} aiEnabled
 * @returns {Promise<void>}
 */
export async function setAiEnabled(db, aiEnabled) {
  await db.query("UPDATE settings SET value = $1 WHERE key = 'ai_enabled'", [aiEnabled ? 'true' : 'false']);
}
