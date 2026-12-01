// Review, run, document, and message route mappings: URL -> role guard -> controller (used by http/app.js).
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
  const any = requireRole('merchant', 'reviewer', 'admin');

  r.get('/runs/:id', any, c.getRun);
  r.get('/documents/:id/file', any, c.getDocumentFile);
  r.get('/review/runs', staff, c.listQueue);
  r.get('/review/stats', staff, c.getStats);
  r.get('/review/merchants/:id', staff, c.getMerchant);
  r.post('/runs/:id/confirm', staff, c.confirm);
  r.post('/runs/:id/override', staff, c.override);
  r.put('/messages/:id', staff, c.updateMessage);
  r.post('/messages/:id/send', staff, c.sendMessage);

  return r;
}
