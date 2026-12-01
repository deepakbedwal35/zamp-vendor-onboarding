// Admin API client: reads and toggles the AI off switch (used by pages/Admin.jsx).
import { api } from './client.js';

/**
 * @typedef {{ aiEnabled: boolean }} Settings
 */

/** @returns {Promise<Settings>} */
export function fetchSettings() {
  return api('/api/admin/settings');
}

/**
 * @param {boolean} aiEnabled
 * @returns {Promise<Settings>}
 */
export function updateSettings(aiEnabled) {
  return api('/api/admin/settings', { method: 'PUT', json: { aiEnabled } });
}
