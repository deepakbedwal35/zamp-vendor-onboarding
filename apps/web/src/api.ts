// The one fetch wrapper. The session is an httpOnly cookie, so nothing is stored in the browser.
import type { DocType, MerchantForm } from './types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Turns an error response body into an ApiError; falls back to a plain message. */
export function toApiError(status: number, body: unknown): ApiError {
  const err = (body as { error?: { code?: unknown; message?: unknown; details?: unknown } } | null)?.error;
  if (err && typeof err.code === 'string' && typeof err.message === 'string') {
    return new ApiError(status, err.code, err.message, err.details);
  }
  return new ApiError(status, 'http_error', `Something went wrong (error ${status}). Please try again.`);
}

/** `[{path, message}]` details of a 400 as a map from field name to message. */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiError) || !Array.isArray(err.details)) return {};
  const out: Record<string, string> = {};
  for (const d of err.details as { path?: unknown; message?: unknown }[]) {
    if (typeof d?.path === 'string' && typeof d.message === 'string') {
      out[d.path.split('.').pop() ?? d.path] ??= d.message;
    }
  }
  return out;
}

/** The multipart body for POST /api/applications: `form` as JSON plus any chosen files. */
export function buildApplicationData(form: MerchantForm, files: Partial<Record<DocType, File>>): FormData {
  const data = new FormData();
  const { tradeName, ...rest } = form;
  data.append('form', JSON.stringify(tradeName?.trim() ? { ...rest, tradeName } : rest));
  for (const [docType, file] of Object.entries(files)) {
    if (file) data.append(docType, file);
  }
  return data;
}

const PUBLIC_PATHS = ['/login', '/signup'];

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set('Accept', 'application/json');
  if (json !== undefined) headers.set('Content-Type', 'application/json');
  const res = await fetch(path, { ...rest, headers, body: json !== undefined ? JSON.stringify(json) : rest.body });

  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return body as T;

  const error = toApiError(res.status, body);
  // An expired session sends the user to log in; the login form itself shows its own 401.
  if (res.status === 401 && !PUBLIC_PATHS.includes(window.location.pathname)) {
    window.location.assign('/login');
  }
  throw error;
}

export async function fetchFile(url: string, docType: DocType): Promise<File> {
  const res = await fetch(url);
  if (!res.ok) throw new ApiError(res.status, 'sample_file', 'The sample document could not be loaded.');
  return new File([await res.blob()], `${docType}.pdf`, { type: 'application/pdf' });
}
