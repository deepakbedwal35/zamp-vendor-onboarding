// Review controller: parses review/run/message requests and delegates to services/review.js (used by routes/review.js).
import { z } from 'zod';
import {
  confirmRun,
  editMessageDraft,
  getDocumentFileForUser,
  getMerchantHistory,
  getReviewQueue,
  getReviewStats,
  getRunForUser,
  overrideRun,
  sendMessageDraft,
} from '../../services/review.js';
import { currentUser } from '../middleware/auth.js';
import { parse } from '../middleware/error.js';

/**
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

const queueFilters = z.object({
  status: z.enum(['running', 'APPROVED', 'PENDING', 'REJECTED', 'error']).optional(),
  risk: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  needs_confirmation: z.enum(['true', 'false']).optional(),
});

const overrideBody = z.object({
  status: z.enum(['APPROVED', 'PENDING', 'REJECTED']),
  reason: z.string().trim().min(10, 'Give a reason of at least 10 characters.').max(500),
});

const messageBody = z.object({
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(3000),
});

/** @param {AppDeps} deps */
export function reviewController({ db }) {
  return {
    /**
     * @param {Request} req
     * @param {Response} res
     */
    getRun: async (req, res) => {
      res.json(await getRunForUser(db, String(req.params.id), currentUser(res)));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    getDocumentFile: async (req, res) => {
      const { filename, content } = await getDocumentFileForUser(db, String(req.params.id), currentUser(res));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename.replace(/"/g, '')}"`);
      res.send(content);
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    listQueue: async (req, res) => {
      const filters = parse(queueFilters, req.query);
      res.json({ runs: await getReviewQueue(db, filters) });
    },

    /**
     * @param {Request} _req
     * @param {Response} res
     */
    getStats: async (_req, res) => {
      res.json(await getReviewStats(db));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    getMerchant: async (req, res) => {
      res.json(await getMerchantHistory(db, String(req.params.id)));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    confirm: async (req, res) => {
      res.json(await confirmRun(db, String(req.params.id), currentUser(res).id));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    override: async (req, res) => {
      const { status, reason } = parse(overrideBody, req.body);
      res.json(await overrideRun(db, String(req.params.id), currentUser(res).id, status, reason));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    updateMessage: async (req, res) => {
      const { subject, body } = parse(messageBody, req.body);
      res.json(await editMessageDraft(db, String(req.params.id), subject, body));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    sendMessage: async (req, res) => {
      res.json(await sendMessageDraft(db, String(req.params.id), currentUser(res).id));
    },
  };
}
