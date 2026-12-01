// Applications service: handles merchant application submission, document carryover, and run listing (used by controllers/applications.js).
import { maskPan } from '@onboard/rules';
import { HttpError } from '../http/middleware/error.js';
import { enqueuePipeline } from '../jobs/queue.js';
import { insertAuditEvent } from '../repositories/audit.js';
import { carryOverDocuments, insertDocument } from '../repositories/documents.js';
import { findMerchantIdByUserId, setMerchantLatestRun, upsertMerchant } from '../repositories/merchants.js';
import { findRunStatus, insertRun, listRunsByMerchantDesc, nextRunNumber } from '../repositories/runs.js';
import { putFile } from '../storage/storage.js';
import { merchantRunView } from '../views/views.js';

/**
 * @typedef {import('@onboard/rules').DocType} DocType
 * @typedef {import('@onboard/rules').MerchantForm} MerchantForm
 * @typedef {import('../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @param {() => void} onQueued
 * @param {string} userId
 * @param {MerchantForm} form
 * @param {Array<{ docType: DocType, filename: string, buffer: Buffer }>} uploaded
 * @returns {Promise<string>}
 */
export async function submitApplication(db, onQueued, userId, form, uploaded) {
  const runId = await db.tx(async (t) => {
    // The upsert also locks this merchant's row until commit, so two submissions at once can't race.
    const merchant = await upsertMerchant(t, userId, form, maskPan(form.pan));
    const previous = merchant.latest_run_id ? await findRunStatus(t, merchant.latest_run_id) : undefined;
    if (previous?.status === 'running') {
      throw new HttpError(409, 'still_checking', 'Your previous application is still being checked. Please wait for the result.');
    }

    const n = await nextRunNumber(t, merchant.id);
    const id = await insertRun(t, merchant.id, n, form);

    for (const u of uploaded) {
      const sha256 = await putFile(t, u.buffer);
      await insertDocument(t, { runId: id, docType: u.docType, filename: u.filename, sha256, sizeBytes: u.buffer.length });
    }

    // On a resubmission, any document not uploaded again is carried over (same stored file, new record).
    const reused = merchant.latest_run_id
      ? await carryOverDocuments(t, id, merchant.latest_run_id, uploaded.map((u) => u.docType))
      : [];

    await setMerchantLatestRun(t, merchant.id, id);
    await insertAuditEvent(t, userId, n === 1 ? 'submit' : 'resubmit', 'run', id, { runNumber: n, reusedDocuments: reused });
    await enqueuePipeline(t, id);
    return id;
  });

  // A worker picks the job up; the browser polls GET /api/runs/:id.
  onQueued();
  return runId;
}

/**
 * @param {Db} db
 * @param {string} userId
 */
export async function listMerchantApplications(db, userId) {
  const merchant = await findMerchantIdByUserId(db, userId);
  if (!merchant) return [];
  const runs = await listRunsByMerchantDesc(db, merchant.id);
  const views = await Promise.all(runs.map((run) => merchantRunView(db, run)));
  return views.map((v) => ({ id: v.id, runNumber: v.runNumber, state: v.state, headline: v.headline, startedAt: v.startedAt }));
}
