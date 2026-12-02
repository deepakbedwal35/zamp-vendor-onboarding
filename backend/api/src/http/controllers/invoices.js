// Invoices controller: accepts invoice uploads, queues them, and exposes replay.
import multer from 'multer';
import { z } from 'zod';
import {
  getInvoiceRunHistory,
  listMyInvoices,
  replayInvoice,
  submitInvoice,
  submitInvoiceBatch,
} from '../../services/invoices.js';
import { currentUser } from '../middleware/auth.js';
import { HttpError, parse } from '../middleware/error.js';

/**
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

/** At most 20 files per request, so one upload cannot occupy every worker at once. */
const MAX_FILES = 20;

/**
 * Files are held in memory and written to content-addressed storage inside the
 * submitting transaction, so nothing lands on a worker's local disk.
 * @param {number} maxBytes
 */
export const uploadInvoices = (maxBytes) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: MAX_FILES },
    // The real check that this is a PDF is stage 1, which reads the file's own
    // bytes. This only keeps obviously wrong uploads out of memory.
    fileFilter: (_req, file, cb) => {
      const ok = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
      cb(null, ok);
    },
  }).array('files', MAX_FILES);

/** @param {AppDeps} deps */
export function invoicesController({ db, onQueued }) {
  return {
    /**
     * @param {Request} req
     * @param {Response} res
     */
    submit: async (req, res) => {
      const files = /** @type {Express.Multer.File[]} */ (req.files ?? []);
      if (files.length === 0) {
        throw new HttpError(422, 'no_file', 'Please attach at least one invoice PDF.');
      }
      const uploads = files.map((f) => ({ filename: f.originalname, buffer: f.buffer }));
      const user = currentUser(res);

      if (uploads.length === 1) {
        const r = await submitInvoice(db, onQueued, user.id, uploads[0]);
        res.status(202).json({ invoices: [{ ...r, filename: uploads[0].filename }] });
        return;
      }
      const results = await submitInvoiceBatch(db, onQueued, user.id, uploads);
      res.status(202).json({ invoices: results });
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    replay: async (req, res) => {
      const invoiceId = parse(z.string().uuid(), req.params.id);
      const r = await replayInvoice(db, onQueued, invoiceId, currentUser(res).id);
      res.status(202).json(r);
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    history: async (req, res) => {
      const invoiceId = parse(z.string().uuid(), req.params.id);
      res.json(await getInvoiceRunHistory(db, invoiceId));
    },

    /**
     * @param {Request} _req
     * @param {Response} res
     */
    mine: async (_req, res) => {
      res.json({ invoices: await listMyInvoices(db, currentUser(res).id) });
    },
  };
}
