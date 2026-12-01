// Authentication route mappings: URL -> controller (used by http/app.js).
import { Router } from 'express';
import { authController } from '../controllers/auth.js';
import { requireRole } from '../middleware/auth.js';

/**
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

/**
 * @param {AppDeps} deps
 * @returns {Router}
 */
export function authRoutes(deps) {
  const r = Router();
  const c = authController(deps);
  r.post('/auth/signup', c.signup);
  r.post('/auth/login', c.login);
  r.post('/auth/logout', c.logout);
  r.get('/auth/me', requireRole('merchant', 'reviewer', 'admin'), c.me);
  return r;
}
