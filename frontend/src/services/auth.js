// Auth API client: login, signup, logout, and current session lookup (used by hooks/useMe.js and AuthPages).
import { api } from './client.js';

/**
 * @typedef {import('../utils/types.js').User} User
 */

/** @returns {Promise<User>} */
export function fetchMe() {
  return /** @type {Promise<{ user: User }>} */ (api('/api/auth/me')).then((r) => r.user);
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

/** @returns {Promise<void>} */
export function logout() {
  return api('/api/auth/logout', { method: 'POST' });
}
