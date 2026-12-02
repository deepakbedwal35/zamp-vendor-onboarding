// Stage 1: what arrived, and is it the kind of file we can process at all?
import { fail, pass } from '@ap/rules';

/**
 * @typedef {import('@ap/rules').Check} Check
 */

/** Every PDF begins with these bytes. A file that does not is not a PDF, whatever it is named. */
const PDF_MAGIC = '%PDF-';

/**
 * @param {{ filename: string, buffer: Buffer, sha256: string }} doc
 * @param {number} maxBytes
 * @returns {Check[]}
 */
export function runIntakeStage(doc, maxBytes) {
  /** @type {Check[]} */
  const checks = [];
  const looksLikePdf = doc.buffer.subarray(0, 5).toString('latin1') === PDF_MAGIC;

  checks.push(
    looksLikePdf
      ? pass('intake.received', 'Invoice received',
          `Received ${doc.filename}, ${(doc.buffer.length / 1024).toFixed(0)} KB, fingerprint ${doc.sha256.slice(0, 12)}.`,
          { evidence: { filename: doc.filename, sizeBytes: doc.buffer.length, sha256: doc.sha256 } })
      : fail('intake.received', 'Invoice received', 'critical',
          `${doc.filename} is not a PDF: the file does not start with the PDF marker, whatever its name says.`,
          'Please resend the invoice as a PDF.',
          { evidence: { filename: doc.filename, sizeBytes: doc.buffer.length } }),
  );

  if (doc.buffer.length > maxBytes) {
    checks.push(fail('intake.size', 'File size', 'critical',
      `The file is ${(doc.buffer.length / 1_048_576).toFixed(1)} MB, over the ${(maxBytes / 1_048_576).toFixed(0)} MB limit.`,
      'Please resend the invoice as a smaller PDF.'));
  }
  return checks;
}
