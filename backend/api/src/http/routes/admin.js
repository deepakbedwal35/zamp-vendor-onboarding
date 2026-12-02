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
  const staff = requireRole('reviewer', 'admin');
  r.get('/admin/settings', requireRole('admin'), c.getSettings);
  r.put('/admin/settings', requireRole('admin'), c.putSettings);
  // The two reference registers the matcher reads. A reviewer needs to see them to
  // understand a match, so they are staff-readable but admin-writable only.
  r.get('/admin/vendors', staff, c.getVendors);
  r.get('/admin/purchase-orders', staff, c.getPurchaseOrders);
  return r;
}

/**
 * @param {AppDeps} deps
 * @returns {Router}
 */
export function sampleRoutes(deps) {
  const r = Router();
  const c = samplesController(deps);
  const any = requireRole('vendor', 'reviewer', 'admin');
  r.get('/samples', any, c.list);
  r.get('/samples/:key', any, c.get);
  r.get('/samples/:key/file', any, c.getFile);
  return r;
}
