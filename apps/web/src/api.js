// The one fetch wrapper. The session is an httpOnly cookie, so nothing is stored in the browser.

/**
 * @typedef {import('./types.js').DocType} DocType
 * @typedef {import('./types.js').MerchantForm} MerchantForm
 */

export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {unknown} [details]
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Turns an error response body into an ApiError; falls back to a plain message.
 * @param {number} status
 * @param {unknown} body
 * @returns {ApiError}
 */
export function toApiError(status, body) {
  const err = /** @type {{ error?: { code?: unknown, message?: unknown, details?: unknown } } | null} */ (body)?.error;
  if (err && typeof err.code === 'string' && typeof err.message === 'string') {
    return new ApiError(status, err.code, err.message, err.details);
  }
  return new ApiError(status, 'http_error', `Something went wrong (error ${status}). Please try again.`);
}

/**
 * `[{path, message}]` details of a 400 as a map from field name to message.
 * @param {unknown} err
 * @returns {Record<string, string>}
 */
export function fieldErrors(err) {
  if (!(err instanceof ApiError) || !Array.isArray(err.details)) return {};
  /** @type {Record<string, string>} */
  const out = {};
  for (const d of /** @type {Array<{ path?: unknown, message?: unknown }>} */ (err.details)) {
    if (typeof d?.path === 'string' && typeof d.message === 'string') {
      out[d.path.split('.').pop() ?? d.path] ??= d.message;
    }
  }
  return out;
}

/**
 * The multipart body for POST /api/applications: `form` as JSON plus any chosen files.
 * @param {MerchantForm} form
 * @param {Partial<Record<DocType, File>>} files
 * @returns {FormData}
 */
export function buildApplicationData(form, files) {
  const data = new FormData();
  const { tradeName, ...rest } = form;
  data.append('form', JSON.stringify(tradeName?.trim() ? { ...rest, tradeName } : rest));
  for (const [docType, file] of Object.entries(files)) {
    if (file) data.append(docType, file);
  }
  return data;
}

const PUBLIC_PATHS = ['/login', '/signup'];

/**
 * @template T
 * @param {string} path
 * @param {RequestInit & { json?: unknown }} [init]
 * @returns {Promise<T>}
 */
export async function api(path, init = {}) {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set('Accept', 'application/json');
  if (json !== undefined) headers.set('Content-Type', 'application/json');
  const res = await fetch(path, { ...rest, headers, body: json !== undefined ? JSON.stringify(json) : rest.body });

  if (res.status === 204) return /** @type {T} */ (undefined);
  const body = await res.json().catch(() => null);
  if (res.ok) return /** @type {T} */ (body);

  const error = toApiError(res.status, body);
  // An expired session sends the user to log in; the login form itself shows its own 401.
  if (res.status === 401 && !PUBLIC_PATHS.includes(window.location.pathname)) {
    window.location.assign('/login');
  }
  throw error;
}

/**
 * @param {string} url
 * @param {DocType} docType
 * @returns {Promise<File>}
 */
export async function fetchFile(url, docType) {
  const res = await fetch(url);
  if (!res.ok) throw new ApiError(res.status, 'sample_file', 'The sample document could not be loaded.');
  return new File([await res.blob()], `${docType}.pdf`, { type: 'application/pdf' });
}
