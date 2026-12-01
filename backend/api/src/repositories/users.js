// Users repository: SQL queries for user accounts and staff seeding (used by auth service).
import { newId } from '../db/database.js';

/**
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').Role} Role
 */

/**
 * @param {Db} db
 * @param {string} email
 * @returns {Promise<{ id: string, email: string, role: Role, password_hash: string } | undefined>}
 */
export function findUserByEmail(db, email) {
  return db.one('SELECT id, email, role, password_hash FROM users WHERE email = $1', [email]);
}

/**
 * @param {Db} db
 * @param {string} email
 * @returns {Promise<boolean>}
 */
export async function userExistsByEmail(db, email) {
  return Boolean(await db.one('SELECT 1 FROM users WHERE email = $1', [email]));
}

/**
 * @param {Db} db
 * @param {{ id?: string, email: string, passwordHash: string, role: Role }} user
 * @returns {Promise<boolean>}
 */
export async function insertUserIfAbsent(db, user) {
  const created = await db.one(
    'INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING RETURNING id',
    [user.id ?? newId(), user.email, user.passwordHash, user.role],
  );
  return Boolean(created);
}
