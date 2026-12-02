// Admin controller: parses settings requests and delegates to services/admin.js (used by routes/admin.js).
import { z } from 'zod';
import { getPoRegister, getSettings, getVendorRegister, updateAiSetting } from '../../services/admin.js';
import { currentUser } from '../middleware/auth.js';
import { parse } from '../middleware/error.js';

/**
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

/** @param {AppDeps} deps */
export function adminController({ db }) {
  return {
    /**
     * @param {Request} _req
     * @param {Response} res
     */
    getSettings: async (_req, res) => {
      res.json(await getSettings(db));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    putSettings: async (req, res) => {
      const { aiEnabled } = parse(z.object({ aiEnabled: z.boolean() }), req.body);
      res.json(await updateAiSetting(db, currentUser(res).id, aiEnabled));
    },

    /**
     * @param {Request} _req
     * @param {Response} res
     */
    getVendors: async (_req, res) => {
      res.json({ vendors: await getVendorRegister(db) });
    },

    /**
     * @param {Request} _req
     * @param {Response} res
     */
    getPurchaseOrders: async (_req, res) => {
      res.json({ purchaseOrders: await getPoRegister(db) });
    },
  };
}
