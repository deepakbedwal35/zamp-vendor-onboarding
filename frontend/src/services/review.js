// Review API client: queue, stats, merchant history, run confirmation, overrides, and messaging (used by Review pages).
import { api } from './client.js';

/**
 * @typedef {import('../utils/types.js').QueueRun} QueueRun
 * @typedef {import('../utils/types.js').ReviewRun} ReviewRun
 * @typedef {import('../utils/types.js').Risk} Risk
 * @typedef {import('../utils/types.js').RunStatus} RunStatus
 * @typedef {import('../utils/types.js').Stats} Stats
 * @typedef {import('../utils/types.js').Status} Status
 */

/** @returns {Promise<Stats>} */
export function fetchReviewStats() {
  return api('/api/review/stats');
}

/**
 * @param {string} qs
 * @returns {Promise<QueueRun[]>}
 */
export function fetchReviewRuns(qs) {
  return /** @type {Promise<{ runs: QueueRun[] }>} */ (api(`/api/review/runs${qs ? `?${qs}` : ''}`)).then((r) => r.runs);
}

/**
 * @param {string} id
 * @returns {Promise<{ merchant: { legalName: string, tradeName: string | null, state: string }, runs: Array<{ id: string, runNumber: number, status: RunStatus, risk: Risk | null, startedAt: string }> }>}
 */
export function fetchMerchantHistory(id) {
  return api(`/api/review/merchants/${id}`);
}

/**
 * @param {string} id
 * @returns {Promise<ReviewRun>}
 */
export function fetchReviewRun(id) {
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
