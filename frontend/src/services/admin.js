// Admin API client: the AI off switch, and the two reference registers the matcher reads.
import { api } from './client.js';

/**
 * @typedef {import('../utils/types.js').PoRecord} PoRecord
 * @typedef {import('../utils/types.js').VendorRecord} VendorRecord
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

/** @returns {Promise<VendorRecord[]>} */
export function fetchVendors() {
  return /** @type {Promise<{ vendors: VendorRecord[] }>} */ (api('/api/admin/vendors')).then((r) => r.vendors);
}

/** @returns {Promise<PoRecord[]>} */
export function fetchPurchaseOrders() {
  return /** @type {Promise<{ purchaseOrders: PoRecord[] }>} */ (api('/api/admin/purchase-orders'))
    .then((r) => r.purchaseOrders);
}
