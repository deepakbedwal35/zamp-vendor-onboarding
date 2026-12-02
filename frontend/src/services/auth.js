// Auth API client: session lookup, login, signup, logout, and the demo logins.
import { api } from './client.js';

/**
 * @typedef {import('../utils/types.js').DemoAccount} DemoAccount
 * @typedef {import('../utils/types.js').User} User
 */

/**
 * Who is signed in, and which demo logins this deployment offers.
 * Returns `user: null` for a visitor rather than failing, so the landing page can
 * render without a session.
 * @returns {Promise<{ user: User | null, demoAccounts: DemoAccount[] }>}
 */
export function fetchMe() {
  return api('/api/auth/me');
}

/**
 * @param {'login' | 'signup'} mode
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{ user: User }>}
 */
export function authenticate(mode, email, password) {
  return api(`/api/auth/${mode}`, { method: 'POST', json: { email, password } });
}

/**
 * Sign in as a seeded demo account. The server refuses this unless demo mode is on.
 * @param {string} role
 * @returns {Promise<{ user: User }>}
 */
export function demoLogin(role) {
  return api('/api/auth/demo', { method: 'POST', json: { role } });
}

/** @returns {Promise<void>} */
export function logout() {
  return api('/api/auth/logout', { method: 'POST' });
}
