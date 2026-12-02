// Auth controller: validates signup/login requests, calls services/auth.js, and sets/clears session cookies (used by routes/auth.js).
import { z } from 'zod';
import { demoLogin, listDemoAccounts, loginUser, signupVendor } from '../../services/auth.js';
import { clearSession, currentUser, setSession } from '../middleware/auth.js';
import { parse } from '../middleware/error.js';

/**
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8, 'Use at least 8 characters.').max(200),
});

/** @param {AppDeps} deps */
export function authController({ db, config }) {
  return {
    /**
     * @param {Request} req
     * @param {Response} res
     */
    signup: async (req, res) => {
      const { email, password } = parse(credentials, req.body);
      const user = await signupVendor(db, email, password);
      setSession(res, config, user);
      res.status(201).json({ user });
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    login: async (req, res) => {
      const { email, password } = parse(credentials.extend({ password: z.string().min(1).max(200) }), req.body);
      const user = await loginUser(db, email, password);
      setSession(res, config, user);
      res.json({ user });
    },

    /**
     * @param {Request} _req
     * @param {Response} res
     */
    logout: (_req, res) => {
      clearSession(res);
      res.status(204).end();
    },

    /**
     * @param {Request} _req
     * @param {Response} res
     */
    me: (_req, res) => {
      res.json({ user: currentUser(res) ?? null, demoAccounts: listDemoAccounts(config) });
    },

    /**
     * Sign in as a seeded demo account with one click. Refused unless DEMO_MODE is on.
     * @param {Request} req
     * @param {Response} res
     */
    demo: async (req, res) => {
      const { role } = parse(z.object({ role: z.enum(['admin', 'reviewer', 'vendor']) }), req.body);
      const user = await demoLogin(db, config, role);
      setSession(res, config, user);
      res.json({ user });
    },
  };
}
