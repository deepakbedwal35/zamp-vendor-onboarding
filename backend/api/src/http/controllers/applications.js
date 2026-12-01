// Applications controller: validates multipart uploads/forms and calls services/applications.js (used by routes/applications.js).
import { cleanForm, DOC_TYPES } from '@onboard/rules';
import { basename } from 'node:path';
import multer from 'multer';
import { z } from 'zod';
import { listMerchantApplications, submitApplication } from '../../services/applications.js';
import { currentUser } from '../middleware/auth.js';
import { HttpError, parse } from '../middleware/error.js';

/**
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 * @typedef {import('@onboard/rules').DocType} DocType
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

/** @param {number} max */
const text = (max) => z.string().trim().max(max).default('');
const formSchema = z.object({
  legalName: text(120),
  tradeName: z.string().trim().max(120).optional(),
  entityType: z.enum(['sole_proprietor', 'partnership', 'company']),
  addressLine: text(200),
  city: text(80),
  state: text(80),
  pinCode: text(10),
  contactName: text(120),
  contactEmail: text(200),
  gstin: text(20),
  pan: text(15),
  bankAccountHolder: text(120),
  bankAccountNumber: text(25),
  ifsc: text(15),
});

/** @type {Record<DocType, string>} */
const DOC_LABEL = { tax_certificate: 'GST certificate', bank_proof: 'bank proof' };

export const uploadDocuments = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 2, fields: 4, fieldSize: 20 * 1024 },
}).fields(DOC_TYPES.map((name) => ({ name, maxCount: 1 })));

/** @param {Buffer} b */
const isPdf = (b) => b.subarray(0, 5).toString('latin1') === '%PDF-';

/**
 * The form arrives as a JSON string inside the multipart upload.
 * @param {unknown} value
 * @returns {unknown}
 */
function readFormField(value) {
  if (typeof value !== 'string') return null;
  try {
    return JSON.parse(value);
  } catch {
    throw new HttpError(400, 'invalid_input', 'The application form could not be read.');
  }
}

/** @param {string} name */
const safeFilename = (name) => basename(name).replace(/[^\w.\- ]/g, '_').slice(0, 100) || 'document.pdf';

/** @param {AppDeps} deps */
export function applicationsController({ db, onQueued }) {
  return {
    /**
     * @param {Request} req
     * @param {Response} res
     */
    submit: async (req, res) => {
      const user = currentUser(res);
      /** @type {MerchantForm} */
      const form = cleanForm(parse(formSchema, readFormField(req.body?.form)));

      const files = /** @type {Record<string, Array<{ originalname: string, buffer: Buffer }>> | undefined} */ (req.files);
      /** @type {Array<{ docType: DocType, filename: string, buffer: Buffer }>} */
      const uploaded = [];
      for (const docType of DOC_TYPES) {
        const f = files?.[docType]?.[0];
        if (!f) continue;
        if (!isPdf(f.buffer)) throw new HttpError(422, 'invalid_input', `The ${DOC_LABEL[docType]} must be a PDF file.`);
        uploaded.push({ docType, filename: safeFilename(f.originalname), buffer: f.buffer });
      }

      const runId = await submitApplication(db, onQueued, user.id, form, uploaded);
      res.status(202).json({ runId });
    },

    /**
     * @param {Request} _req
     * @param {Response} res
     */
    listMine: async (_req, res) => {
      res.json({ runs: await listMerchantApplications(db, currentUser(res).id) });
    },
  };
}
