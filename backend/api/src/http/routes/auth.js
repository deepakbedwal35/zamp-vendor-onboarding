// Authentication route mappings: URL -> controller (used by http/app.js).
import { Router } from 'express';
import { authController } from '../controllers/auth.js';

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
  // DEMO ONLY: the service refuses this unless DEMO_MODE is on.
  r.post('/auth/demo', c.demo);
  // Deliberately unguarded: the browser calls this on load to learn whether anyone
  // is signed in, and which demo logins to offer. It returns null for a visitor.
  r.get('/auth/me', c.me);
  return r;
}
