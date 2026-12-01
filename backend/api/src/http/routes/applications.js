// Merchant application route mappings: URL -> role guard -> upload -> controller (used by http/app.js).
import { Router } from 'express';
import { applicationsController, uploadDocuments } from '../controllers/applications.js';
import { requireRole } from '../middleware/auth.js';

/**
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

/**
 * @param {AppDeps} deps
 * @returns {Router}
 */
export function applicationRoutes(deps) {
  const r = Router();
  const c = applicationsController(deps);
  r.post('/applications', requireRole('merchant'), uploadDocuments, c.submit);
  r.get('/applications', requireRole('merchant'), c.listMine);
  return r;
}
