// Auth service: signup, login, password hashing, and demo staff seeding (used by controllers/auth.js, server.js, and test harness).
import bcrypt from 'bcryptjs';
import { newId } from '../db/database.js';
import { HttpError } from '../http/middleware/error.js';
import { insertAuditEvent } from '../repositories/audit.js';
import { findUserByEmail, insertUserIfAbsent, userExistsByEmail } from '../repositories/users.js';

/**
 * @typedef {import('../types.js').Config} Config
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').Role} Role
 * @typedef {import('../types.js').SessionUser} SessionUser
 */

/**
 * @param {string} password
 * @returns {Promise<string>}
 */
export const hashPassword = (password) => bcrypt.hash(password, 10);

/**
 * @param {string} password
 * @param {string} hash
 * @returns {Promise<boolean>}
 */
export const verifyPassword = (password, hash) => bcrypt.compare(password, hash);

/**
 * @param {Db} db
 * @param {string} email
 * @param {string} password
 * @returns {Promise<SessionUser>}
 */
export async function signupMerchant(db, email, password) {
  /** @type {SessionUser} */
  const user = { id: newId(), email, role: 'merchant' };
  const created = await insertUserIfAbsent(db, { id: user.id, email, passwordHash: await hashPassword(password), role: user.role });
  if (!created) throw new HttpError(409, 'email_taken', 'An account with this email already exists. Please log in.');
  await insertAuditEvent(db, user.id, 'signup', 'user', user.id);
  return user;
}

/**
 * @param {Db} db
 * @param {string} email
 * @param {string} password
 * @returns {Promise<SessionUser>}
 */
export async function loginUser(db, email, password) {
  const row = await findUserByEmail(db, email);
  // Same message for unknown email and wrong password, so the API doesn't reveal which accounts exist.
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    throw new HttpError(401, 'invalid_credentials', 'Invalid email or password.');
  }
  const user = { id: row.id, email: row.email, role: row.role };
  await insertAuditEvent(db, user.id, 'login', 'user', user.id);
  return user;
}

/**
 * Create the demo reviewer and admin accounts if passwords are configured (synthetic accounts only).
 * @param {Db} db
 * @param {Config} config
 * @returns {Promise<void>}
 */
export async function seedStaffAccounts(db, config) {
  /** @type {Array<[string, Role, string]>} */
  const staff = [
    ['reviewer@payvora.example', 'reviewer', config.seed.reviewerPassword],
    ['admin@payvora.example', 'admin', config.seed.adminPassword],
  ];
  for (const [email, role, password] of staff) {
    if (!password) {
      if (config.env !== 'test') console.warn(`[seed] ${role} account not created: set SEED_${role.toUpperCase()}_PASSWORD in .env`);
      continue;
    }
    if (await userExistsByEmail(db, email)) continue;
    await insertUserIfAbsent(db, { email, passwordHash: await hashPassword(password), role });
  }
}
