// Invoices API client: sending invoices in, replaying one, and a vendor's own list.
import { api } from './client.js';

/**
 * @typedef {import('../utils/types.js').VendorInvoiceSummary} VendorInvoiceSummary
 */

/**
 * Send one or more invoice PDFs. Each becomes its own invoice with its own run, so a
 * batch of twelve is twelve independent decisions rather than one combined verdict.
 * @param {File[]} files
 * @returns {Promise<{ invoices: Array<{ invoiceId: string, runId: string, filename: string }> }>}
 */
export function submitInvoices(files) {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  return api('/api/invoices', { method: 'POST', body: form });
}

/**
 * Re-run an invoice against the rules as they stand now.
 * @param {string} invoiceId
 * @returns {Promise<{ runId: string, runNumber: number }>}
 */
export function replayInvoice(invoiceId) {
  return api(`/api/invoices/${invoiceId}/replay`, { method: 'POST' });
}

/**
 * @param {string} invoiceId
 * @returns {Promise<{ invoiceId: string, invoiceNumber: string | null, runs: Array<{ id: string, runNumber: number, status: string, risk: string | null, rulesVersion: string | null, startedAt: string }> }>}
 */
export function fetchInvoiceRuns(invoiceId) {
  return api(`/api/invoices/${invoiceId}/runs`);
}

/** @returns {Promise<VendorInvoiceSummary[]>} */
export function fetchMyInvoices() {
  return /** @type {Promise<{ invoices: VendorInvoiceSummary[] }>} */ (api('/api/invoices/mine'))
    .then((r) => r.invoices);
}
