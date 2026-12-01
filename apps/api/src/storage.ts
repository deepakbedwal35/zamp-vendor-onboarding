import { createHash } from 'node:crypto';
import type { Db } from './db/database';

/**
 * Document storage. PDFs live in Postgres (document_files), keyed by their SHA-256, so every API and worker
 * copy can read them, and a file carried over on resubmission is stored only once.
 * SIMULATED object storage: in production these two functions would call S3/GCS with the same key,
 * and nothing else in the app would change.
 */
export async function putFile(db: Db, content: Buffer): Promise<string> {
  const sha256 = createHash('sha256').update(content).digest('hex');
  await db.query('INSERT INTO document_files (sha256, content, size_bytes) VALUES ($1, $2, $3) ON CONFLICT (sha256) DO NOTHING', [
    sha256, content, content.length,
  ]);
  return sha256;
}

export async function getFile(db: Db, sha256: string): Promise<Buffer | undefined> {
  const row = await db.one<{ content: Uint8Array }>('SELECT content FROM document_files WHERE sha256 = $1', [sha256]);
  return row ? Buffer.from(row.content) : undefined;
}
