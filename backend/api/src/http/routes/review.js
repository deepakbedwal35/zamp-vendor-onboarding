// Review, run, invoice-file, and message route mappings: URL -> role guard -> controller.
import { Router } from 'express';
import { reviewController } from '../controllers/review.js';
import { requireRole } from '../middleware/auth.js';

/**
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

/**
 * @param {AppDeps} deps
 * @returns {Router}
 */
export function reviewRoutes(deps) {
  const r = Router();
  const c = reviewController(deps);
  const staff = requireRole('reviewer', 'admin');
  const any = requireRole('vendor', 'reviewer', 'admin');

  // A vendor may read their own run; the service decides which shape they get and
  // returns 404 for anyone else's, rather than confirming it exists.
  r.get('/runs/:id', any, c.getRun);
  r.get('/invoices/:id/file', any, c.getInvoiceFile);

  r.get('/review/queue', staff, c.listQueue);
  r.get('/review/stats', staff, c.getStats);
  r.post('/runs/:id/confirm', staff, c.confirm);
  r.post('/runs/:id/override', staff, c.override);
  r.put('/messages/:id', staff, c.updateMessage);
  r.post('/messages/:id/send', staff, c.sendMessage);

  return r;
}
