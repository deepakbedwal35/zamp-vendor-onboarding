import { cleanForm, DOC_TYPES, maskPan } from '@onboard/rules';
import { basename } from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { currentUser, requireRole } from '../auth.js';
import { audit, newId } from '../db/database.js';
import { HttpError, parse } from '../http.js';
import { enqueuePipeline } from '../queue.js';
import { putFile } from '../storage.js';
import { merchantRunView } from '../views.js';

/**
 * @typedef {import('@onboard/rules').DocType} DocType
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('../types.js').AppDeps} AppDeps
 * @typedef {import('../types.js').RunRow} RunRow
 */

// Lengths are capped here; formats are checked by the rules, so the merchant gets a plain-English reason.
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

const upload = multer({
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

/**
 * @param {AppDeps} deps
 * @returns {Router}
 */
export function applicationRoutes(deps) {
  const { db } = deps;
  const r = Router();

  r.post('/applications', requireRole('merchant'), upload, async (req, res) => {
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

    // One transaction: the run, its documents and its queue job all exist, or none of them do.
    const runId = await db.tx(async (t) => {
      // The upsert also locks this merchant's row until commit, so two submissions at once can't race.
      const merchant = /** @type {{ id: string, latest_run_id: string | null }} */ (await t.one(
        `INSERT INTO merchants (id, user_id, legal_name, trade_name, entity_type, state, pan_masked) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id) DO UPDATE SET legal_name = EXCLUDED.legal_name, trade_name = EXCLUDED.trade_name,
           entity_type = EXCLUDED.entity_type, state = EXCLUDED.state, pan_masked = EXCLUDED.pan_masked
         RETURNING id, latest_run_id`,
        [newId(), user.id, form.legalName, form.tradeName ?? null, form.entityType, form.state, maskPan(form.pan)],
      ));

      const previous = merchant.latest_run_id
        ? /** @type {{ status: string } | undefined} */ (await t.one('SELECT status FROM runs WHERE id = $1', [merchant.latest_run_id]))
        : undefined;
      if (previous?.status === 'running') throw new HttpError(409, 'still_checking', 'Your previous application is still being checked. Please wait for the result.');

      const { n } = /** @type {{ n: number }} */ (await t.one('SELECT COALESCE(MAX(run_number), 0)::int + 1 AS n FROM runs WHERE merchant_id = $1', [merchant.id]));
      const id = newId();
      await t.query("INSERT INTO runs (id, merchant_id, run_number, status, submission_snapshot) VALUES ($1, $2, $3, 'running', $4)", [
        id, merchant.id, n, JSON.stringify(form),
      ]);

      for (const u of uploaded) {
        const sha256 = await putFile(t, u.buffer);
        await t.query('INSERT INTO documents (id, run_id, doc_type, filename, sha256, size_bytes) VALUES ($1, $2, $3, $4, $5, $6)', [
          newId(), id, u.docType, u.filename, sha256, u.buffer.length,
        ]);
      }
      // On a resubmission, any document not uploaded again is carried over (same stored file, new record).
      /** @type {DocType[]} */
      const reused = [];
      if (merchant.latest_run_id) {
        const carried = /** @type {Array<{ doc_type: DocType }>} */ (await t.query(
          `INSERT INTO documents (id, run_id, doc_type, filename, sha256, size_bytes)
           SELECT gen_random_uuid()::text, $1, doc_type, filename, sha256, size_bytes FROM documents
           WHERE run_id = $2 AND NOT (doc_type = ANY($3::text[]))
           RETURNING doc_type`,
          [id, merchant.latest_run_id, uploaded.map((u) => u.docType)],
        ));
        reused.push(...carried.map((c) => c.doc_type));
      }

      await t.query('UPDATE merchants SET latest_run_id = $1 WHERE id = $2', [id, merchant.id]);
      await audit(t, user.id, n === 1 ? 'submit' : 'resubmit', 'run', id, { runNumber: n, reusedDocuments: reused });
      await enqueuePipeline(t, id);
      return id;
    });

    // A worker picks the job up; the browser polls GET /api/runs/:id.
    deps.onQueued();
    res.status(202).json({ runId });
  });

  r.get('/applications', requireRole('merchant'), async (_req, res) => {
    const merchant = /** @type {{ id: string } | undefined} */ (await db.one('SELECT id FROM merchants WHERE user_id = $1', [currentUser(res).id]));
    if (!merchant) return res.json({ runs: [] });
    const runs = /** @type {RunRow[]} */ (await db.query('SELECT * FROM runs WHERE merchant_id = $1 ORDER BY run_number DESC', [merchant.id]));
    const views = await Promise.all(runs.map((run) => merchantRunView(db, run)));
    res.json({ runs: views.map((v) => ({ id: v.id, runNumber: v.runNumber, state: v.state, headline: v.headline, startedAt: v.startedAt })) });
  });

  return r;
}
