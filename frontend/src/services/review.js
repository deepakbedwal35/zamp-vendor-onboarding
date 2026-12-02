// Review API client: the AP queue, the dashboard numbers, one run, and the actions a
// reviewer can take on it.
import { api } from './client.js';

/**
 * @typedef {import('../utils/types.js').QueueInvoice} QueueInvoice
 * @typedef {import('../utils/types.js').ReviewRun} ReviewRun
 * @typedef {import('../utils/types.js').Stats} Stats
 * @typedef {import('../utils/types.js').Status} Status
 * @typedef {import('../utils/types.js').VendorRun} VendorRun
 */

/** @returns {Promise<Stats>} */
export function fetchReviewStats() {
  return api('/api/review/stats');
}

/**
 * @param {string} qs
 * @returns {Promise<QueueInvoice[]>}
 */
export function fetchQueue(qs) {
  return /** @type {Promise<{ invoices: QueueInvoice[] }>} */ (api(`/api/review/queue${qs ? `?${qs}` : ''}`))
    .then((r) => r.invoices);
}

/**
 * One run. The server decides which shape comes back: a reviewer gets everything, a
 * vendor gets the narrower view of their own invoice.
 * @param {string} id
 * @returns {Promise<ReviewRun | VendorRun>}
 */
export function fetchRun(id) {
  return api(`/api/runs/${id}`);
}

/**
 * @param {string} id
 * @returns {Promise<ReviewRun>}
 */
export function confirmRun(id) {
  return api(`/api/runs/${id}/confirm`, { method: 'POST' });
}

/**
 * @param {string} id
 * @param {Status} status
 * @param {string} reason
 * @returns {Promise<ReviewRun>}
 */
export function overrideRun(id, status, reason) {
  return api(`/api/runs/${id}/override`, { method: 'POST', json: { status, reason } });
}

/**
 * @param {string} messageId
 * @param {string} subject
 * @param {string} body
 * @returns {Promise<ReviewRun>}
 */
export function saveMessageDraft(messageId, subject, body) {
  return api(`/api/messages/${messageId}`, { method: 'PUT', json: { subject, body } });
}

/**
 * @param {string} messageId
 * @returns {Promise<ReviewRun>}
 */
export function sendMessageDraft(messageId) {
  return api(`/api/messages/${messageId}/send`, { method: 'POST' });
}
