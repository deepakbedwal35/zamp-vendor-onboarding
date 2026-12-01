import type { ErrorRequestHandler } from 'express';
import multer from 'multer';
import type { z } from 'zod';

/** An error with an HTTP status and a stable code; rendered as {error: {code, message, details?}}. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const details = r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw new HttpError(400, 'invalid_input', 'Some fields are missing or invalid.', details);
  }
  return r.data;
}

export const notFound = () => new HttpError(404, 'not_found', 'Not found.');

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } });
  }
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooBig ? 413 : 400).json({
      error: { code: tooBig ? 'file_too_large' : 'invalid_upload', message: tooBig ? 'Each document must be 5 MB or smaller.' : 'Upload a GST certificate and a bank proof (PDF).' },
    });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'invalid_json', message: 'The request body is not valid JSON.' } });
  }
  // Other client errors raised by Express itself (a missing static file, a JSON body over the size limit…)
  // keep their own 4xx status instead of becoming a 500.
  if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: { code: err.status === 404 ? 'not_found' : 'bad_request', message: err.status === 404 ? 'Not found.' : 'The request could not be accepted.' } });
  }
  console.error(err);
  res.status(500).json({ error: { code: 'internal', message: 'Something went wrong.' } });
};
