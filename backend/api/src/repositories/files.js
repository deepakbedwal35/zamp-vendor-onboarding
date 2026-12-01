// Document files repository: stores and retrieves deduplicated PDF blobs by SHA-256 (used by storage).
/**
 * @typedef {import('../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @param {string} sha256
 * @param {Buffer} content
 * @returns {Promise<void>}
 */
export async function insertDocumentFile(db, sha256, content) {
  await db.query(
    'INSERT INTO document_files (sha256, content, size_bytes) VALUES ($1, $2, $3) ON CONFLICT (sha256) DO NOTHING',
    [sha256, content, content.length],
  );
}

/**
 * @param {Db} db
 * @param {string} sha256
 * @returns {Promise<Uint8Array | undefined>}
 */
export async function findDocumentFileBySha(db, sha256) {
  const row = await db.one('SELECT content FROM document_files WHERE sha256 = $1', [sha256]);
  return row ? /** @type {Uint8Array} */ (row.content) : undefined;
}
