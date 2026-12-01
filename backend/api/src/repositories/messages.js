// Messages repository: SQL queries for merchant message drafts and sending (used by services, pipeline, views).
import { newId } from '../db/database.js';

/**
 * @typedef {import('../types.js').Db} Db
 * @typedef {import('../views/views.js').MessageRow} MessageRow
 */

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<MessageRow | undefined>}
 */
export function findMessageByRunId(db, runId) {
  return db.one('SELECT * FROM messages WHERE run_id = $1', [runId]);
}

/**
 * @param {Db} db
 * @param {string} id
 * @returns {Promise<{ id: string, run_id: string, status: string, subject_draft: string, body_draft: string } | undefined>}
 */
export function findMessageById(db, id) {
  return db.one('SELECT * FROM messages WHERE id = $1', [id]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @returns {Promise<void>}
 */
export async function deleteDraftMessages(db, runId) {
  await db.query("DELETE FROM messages WHERE run_id = $1 AND status = 'draft'", [runId]);
}

/**
 * @param {Db} db
 * @param {string} runId
 * @param {string} subject
 * @param {string} body
 * @param {'ai' | 'template'} source
 * @param {string[]} notes
 * @returns {Promise<void>}
 */
export async function insertDraftMessage(db, runId, subject, body, source, notes) {
  await db.query(
    "INSERT INTO messages (id, run_id, subject_draft, body_draft, source, verified, verification_notes, status) VALUES ($1, $2, $3, $4, $5, true, $6, 'draft')",
    [newId(), runId, subject, body, source, JSON.stringify(notes)],
  );
}

/**
 * @param {Db} db
 * @param {string} id
 * @param {string} subject
 * @param {string} body
 * @returns {Promise<boolean>}
 */
export async function updateMessageDraft(db, id, subject, body) {
  const updated = await db.one(
    "UPDATE messages SET subject_draft = $1, body_draft = $2 WHERE id = $3 AND status = 'draft' RETURNING id",
    [subject, body, id],
  );
  return Boolean(updated);
}

/**
 * @param {Db} db
 * @param {string} id
 * @param {string} sentBy
 * @param {string} expectedSubject
 * @param {string} expectedBody
 * @returns {Promise<boolean>}
 */
export async function sendMessageIfUnchanged(db, id, sentBy, expectedSubject, expectedBody) {
  const row = await db.one(
    `UPDATE messages SET status = 'sent', subject_sent = subject_draft, body_sent = body_draft, sent_by = $1, sent_at = now()
     WHERE id = $2 AND status = 'draft' AND subject_draft = $3 AND body_draft = $4 RETURNING id`,
    [sentBy, id, expectedSubject, expectedBody],
  );
  return Boolean(row);
}
