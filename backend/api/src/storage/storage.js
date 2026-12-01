// Content-addressed PDF storage backed by Postgres (SIMULATED object storage; S3/GCS in production).
import { createHash } from 'node:crypto';
import { findDocumentFileBySha, insertDocumentFile } from '../repositories/files.js';

/**
 * @typedef {import('../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @param {Buffer} content
 * @returns {Promise<string>}
 */
export async function putFile(db, content) {
  const sha256 = createHash('sha256').update(content).digest('hex');
  await insertDocumentFile(db, sha256, content);
  return sha256;
}

/**
 * @param {Db} db
 * @param {string} sha256
 * @returns {Promise<Buffer | undefined>}
 */
export async function getFile(db, sha256) {
  const content = await findDocumentFileBySha(db, sha256);
  return content ? Buffer.from(content) : undefined;
}
