// Documents repository: SQL queries for run document metadata and AI extractions (used by services, pipeline, views).
import { newId } from '../db/database.js';

/**
 * @typedef {import('@onboard/rules').DocType} DocType
 * @typedef {import('../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @param {{ runId: string, docType: DocType, filename: string, sha256: string, sizeBytes: number }} doc
 * @returns {Promise<void>}
 */
export async function insertDocument(db, doc) {
  await db.query('INSERT INTO documents (id, run_id, doc_type, filename, sha256, size_bytes) VALUES ($1, $2, $3, $4, $5, $6)', [
    newId(), doc.runId, doc.docType, doc.filename, doc.sha256, doc.sizeBytes,
  ]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {string} previousRunId
 * @param {DocType[]} uploadedDocTypes
 * @returns {Promise<DocType[]>}
 */
export async function carryOverDocuments(db, runId, previousRunId, uploadedDocTypes) {
  const carried = /** @type {Array<{ doc_type: DocType }>} */ (await db.query(
    `INSERT INTO documents (id, run_id, doc_type, filename, sha256, size_bytes)
     SELECT gen_random_uuid()::text, $1, doc_type, filename, sha256, size_bytes FROM documents
     WHERE run_id = $2 AND NOT (doc_type = ANY($3::text[]))
     RETURNING doc_type`,
    [runId, previousRunId, uploadedDocTypes],
  ));
  return carried.map((c) => c.doc_type);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<Array<{ id: string, doc_type: string, filename: string }>>}
 */
export function listRunDocumentsSummary(db, runId) {
  return db.query('SELECT id, doc_type, filename FROM documents WHERE run_id = $1 ORDER BY doc_type', [runId]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<Array<{ id: string, doc_type: string, filename: string, is_scanned: boolean | null, hidden_text_found: boolean | null, extracted: { fields?: Record<string, { value: string | null, confidence: number }> } | null }>>}
 */
export function listRunDocumentsForReview(db, runId) {
  return db.query('SELECT id, doc_type, filename, is_scanned, hidden_text_found, extracted FROM documents WHERE run_id = $1 ORDER BY doc_type', [runId]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<Array<{ doc_type: DocType, filename: string, sha256: string }>>}
 */
export function listRunDocumentsWithSha(db, runId) {
  return db.query('SELECT doc_type, filename, sha256 FROM documents WHERE run_id = $1 ORDER BY doc_type', [runId]);
}

/**
 * @param {Db} db
 * @param {string} docId
 * @returns {Promise<{ filename: string, sha256: string, user_id: string } | undefined>}
 */
export function findDocumentWithOwner(db, docId) {
  return db.one(
    'SELECT d.filename, d.sha256, m.user_id FROM documents d JOIN runs r ON r.id = d.run_id JOIN merchants m ON m.id = r.merchant_id WHERE d.id = $1',
    [docId],
  );
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {DocType} docType
 * @param {boolean} isScanned
 * @param {boolean} hiddenTextFound
 * @param {unknown} extraction
 * @returns {Promise<void>}
 */
export async function updateDocumentExtraction(db, runId, docType, isScanned, hiddenTextFound, extraction) {
  await db.query('UPDATE documents SET is_scanned = $1, hidden_text_found = $2, extracted = $3 WHERE run_id = $4 AND doc_type = $5', [
    isScanned, hiddenTextFound, JSON.stringify(extraction), runId, docType,
  ]);
}
