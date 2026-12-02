// Auth service: signup, login, password hashing, and the seeded demo accounts.
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { newId } from '../db/database.js';
import { HttpError } from '../http/middleware/error.js';
import { insertAuditEvent } from '../repositories/audit.js';
import { findUserByEmail, insertUserIfAbsent, userExistsByEmail } from '../repositories/users.js';
import { insertVendor } from '../repositories/vendors.js';

/**
 * @typedef {import('../types.js').Config} Config
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../types.js').Role} Role
 * @typedef {import('../types.js').SessionUser} SessionUser
 */

/**
 * The three accounts a demo needs, one per role. Fictional domain, synthetic data.
 * The vendor account is tied to the seeded Northwind vendor so the vendor view has
 * invoices to show.
 */
export const DEMO_ACCOUNTS = Object.freeze({
  admin: { email: 'admin@acme-ap.example', role: /** @type {Role} */ ('admin'), label: 'Admin' },
  reviewer: { email: 'reviewer@acme-ap.example', role: /** @type {Role} */ ('reviewer'), label: 'AP Reviewer' },
  vendor: { email: 'ap@northwind.example', role: /** @type {Role} */ ('vendor'), label: 'Vendor (Northwind Supplies)' },
});

/** The seeded vendor the demo vendor login belongs to. Matches the PO register seed. */
export const DEMO_VENDOR_ID = 'ven_northwind';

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
export async function signupVendor(db, email, password) {
  /** @type {SessionUser} */
  const user = { id: newId(), email, role: 'vendor' };
  const created = await insertUserIfAbsent(db, {
    id: user.id, email, passwordHash: await hashPassword(password), role: user.role,
  });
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
  // The same message for an unknown email and a wrong password, so the API does not
  // reveal which accounts exist.
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    throw new HttpError(401, 'invalid_credentials', 'Invalid email or password.');
  }
  const user = { id: row.id, email: row.email, role: row.role };
  await insertAuditEvent(db, user.id, 'login', 'user', user.id);
  return user;
}

/**
 * Sign in as one of the seeded demo accounts, without a password.
 *
 * DEMO ONLY, and refused outright unless DEMO_MODE is on: this exists so a reviewer
 * opening the live link can see all three roles in one click. The accounts it signs
 * in as hold nothing but synthetic data.
 *
 * @param {Db} db
 * @param {Config} config
 * @param {keyof typeof DEMO_ACCOUNTS} which
 * @returns {Promise<SessionUser>}
 */
export async function demoLogin(db, config, which) {
  if (!config.demoMode) throw new HttpError(404, 'not_found', 'Not found.');
  const account = DEMO_ACCOUNTS[which];
  if (!account) throw new HttpError(422, 'unknown_demo_role', 'That demo role does not exist.');
  const row = await findUserByEmail(db, account.email);
  if (!row) throw new HttpError(503, 'demo_not_seeded', 'The demo accounts have not been seeded yet.');
  const user = { id: row.id, email: row.email, role: row.role };
  await insertAuditEvent(db, user.id, 'demo_login', 'user', user.id, { role: user.role });
  return user;
}

/**
 * Which demo logins the browser may offer. Empty outside demo mode.
 * @param {Config} config
 */
export function listDemoAccounts(config) {
  if (!config.demoMode) return [];
  return Object.entries(DEMO_ACCOUNTS).map(([key, a]) => ({ key, label: a.label, role: a.role, email: a.email }));
}

/**
 * Create the demo accounts if they are missing.
 *
 * A configured password lets that account also log in normally; without one the
 * account gets an unguessable random password, so it can only be reached through
 * the demo button, which is itself gated on DEMO_MODE.
 *
 * @param {Db} db
 * @param {Config} config
 * @returns {Promise<void>}
 */
export async function seedDemoAccounts(db, config) {
  /** @type {Array<[keyof typeof DEMO_ACCOUNTS, string]>} */
  const wanted = [
    ['reviewer', config.seed.reviewerPassword],
    ['admin', config.seed.adminPassword],
    ['vendor', config.seed.vendorPassword],
  ];
  for (const [key, configured] of wanted) {
    const account = DEMO_ACCOUNTS[key];
    if (await userExistsByEmail(db, account.email)) continue;
    const password = configured || randomBytes(32).toString('hex');
    const id = newId();
    await insertUserIfAbsent(db, { id, email: account.email, passwordHash: await hashPassword(password), role: account.role });
    // The vendor login needs a vendor row to own, or its invoice list has nothing to query.
    if (account.role === 'vendor') {
      await db.query('UPDATE vendors SET user_id = $1 WHERE id = $2 AND user_id IS NULL', [id, DEMO_VENDOR_ID]);
    }
  }
}
