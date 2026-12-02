// Invoice route mappings: URL -> role guard -> upload -> controller (used by http/app.js).
import { Router } from 'express';
import { invoicesController, uploadInvoices } from '../controllers/invoices.js';
import { requireRole } from '../middleware/auth.js';

/**
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

/**
 * @param {AppDeps} deps
 * @returns {Router}
 */
export function invoiceRoutes(deps) {
  const r = Router();
  const c = invoicesController(deps);
  // A vendor may send their own invoices; AP staff may send anything that arrived by email.
  r.post('/invoices', requireRole('vendor', 'reviewer', 'admin'), uploadInvoices(deps.config.maxUploadBytes), c.submit);
  r.get('/invoices/mine', requireRole('vendor'), c.mine);
  // Replaying re-decides an invoice, so it is staff-only.
  r.post('/invoices/:id/replay', requireRole('reviewer', 'admin'), c.replay);
  r.get('/invoices/:id/runs', requireRole('reviewer', 'admin'), c.history);
  return r;
}
