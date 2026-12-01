// Admin and demo-sample route mappings: URL -> role guard -> controller (used by http/app.js).
import { Router } from 'express';
import { adminController } from '../controllers/admin.js';
import { samplesController } from '../controllers/samples.js';
import { requireRole } from '../middleware/auth.js';

/**
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

/**
 * @param {AppDeps} deps
 * @returns {Router}
 */
export function adminRoutes(deps) {
  const r = Router();
  const c = adminController(deps);
  r.get('/admin/settings', requireRole('admin'), c.getSettings);
  r.put('/admin/settings', requireRole('admin'), c.putSettings);
  return r;
}

/**
 * @param {AppDeps} deps
 * @returns {Router}
 */
export function sampleRoutes(deps) {
  const r = Router();
  const c = samplesController(deps);
  const any = requireRole('merchant', 'reviewer', 'admin');
  r.get('/samples', any, c.list);
  r.get('/samples/:key', any, c.get);
  r.get('/samples/:key/documents/:docType', any, c.getDocument);
  r.get('/samples/:key/followup/documents/:docType', any, c.getFollowupDocument);
  return r;
}
