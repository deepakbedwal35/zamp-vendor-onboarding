// Review controller: validates review requests and delegates to services/review.js.
import { z } from 'zod';
import {
  confirmRun,
  editMessageDraft,
  getInvoiceFileForUser,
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
  status: z.enum(['APPROVED', 'HOLD', 'REJECTED']).optional(),
  risk: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  needs_confirmation: z.enum(['true', 'false']).optional(),
});

const overrideBody = z.object({
  status: z.enum(['APPROVED', 'HOLD', 'REJECTED']),
  // A reviewer replacing the system's decision has to say why: the reason is the
  // audit trail for a judgment the rules did not make.
  reason: z.string().trim().min(10, 'Please say why, in at least 10 characters.').max(1000),
});

const messageBody = z.object({
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(5000),
});

const id = z.string().uuid();

/** @param {AppDeps} deps */
export function reviewController({ db }) {
  return {
    /**
     * @param {Request} req
     * @param {Response} res
     */
    getRun: async (req, res) => {
      res.json(await getRunForUser(db, parse(id, req.params.id), currentUser(res)));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    getInvoiceFile: async (req, res) => {
      const { filename, content } = await getInvoiceFileForUser(db, parse(id, req.params.id), currentUser(res));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename.replace(/["\\\r\n]/g, '')}"`);
      res.send(content);
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    listQueue: async (req, res) => {
      res.json({ invoices: await getReviewQueue(db, parse(queueFilters, req.query)) });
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
    confirm: async (req, res) => {
      res.json(await confirmRun(db, parse(id, req.params.id), currentUser(res).id));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    override: async (req, res) => {
      const { status, reason } = parse(overrideBody, req.body);
      res.json(await overrideRun(db, parse(id, req.params.id), currentUser(res).id, status, reason));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    updateMessage: async (req, res) => {
      const { subject, body } = parse(messageBody, req.body);
      res.json(await editMessageDraft(db, parse(id, req.params.id), subject, body));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    sendMessage: async (req, res) => {
      res.json(await sendMessageDraft(db, parse(id, req.params.id), currentUser(res).id));
    },
  };
}
