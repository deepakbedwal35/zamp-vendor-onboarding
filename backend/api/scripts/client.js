// Cookie-keeping HTTP client helpers for live smoke and burst scripts (used by smoke.js, burst.js).
/** A tiny cookie-keeping HTTP client for the scripts that drive a RUNNING system (smoke.js, burst.js). */
export const BASE = process.env.SMOKE_BASE_URL ?? 'http://localhost:4000';

/**
 * @typedef {Object} SampleListItem
 * @property {string} key
 * @property {string} title
 * @property {{ status: string, risk: string, needs_confirmation: boolean } | null} expected
 * @property {boolean} hasFollowup
 */

/**
 * @typedef {Object} Sample
 * @property {unknown} form
 * @property {{ docType: string, url: string }[]} documents
 * @property {{ docType: string, url: string }[]} followupDocuments
 */

export class Session {
  /** @private */
  cookie = '';

  /**
   * @param {string} path
   * @param {RequestInit} [init]
   * @returns {Promise<Response>}
   */
  async call(path, init = {}) {
    const res = await fetch(BASE + path, { ...init, headers: { ...(init.headers ?? {}), ...(this.cookie ? { cookie: this.cookie } : {}) } });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0] ?? '';
    return res;
  }

  /**
   * @template T
   * @param {string} path
   * @param {RequestInit} [init]
   * @returns {Promise<T>}
   */
  async json(path, init = {}) {
    const res = await this.call(path, init);
    if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} → ${res.status} ${await res.text()}`);
    return /** @type {Promise<T>} */ (res.json());
  }
}

/**
 * @param {unknown} body
 * @returns {RequestInit}
 */
export const post = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/**
 * Upload an application; returns the run id at once (the run is queued, not yet checked).
 * @param {Session} s
 * @param {unknown} form
 * @param {{ docType: string, pdf: ArrayBuffer }[]} files
 * @returns {Promise<string>}
 */
export async function send(s, form, files) {
  const fd = new FormData();
  fd.append('form', JSON.stringify(form));
  for (const f of files) fd.append(f.docType, new Blob([f.pdf], { type: 'application/pdf' }), `${f.docType}.pdf`);
  const res = /** @type {{ runId: string }} */ (await s.json('/api/applications', { method: 'POST', body: fd }));
  return res.runId;
}

/**
 * @param {Session} s
 * @param {{ docType: string, url: string }[]} docs
 */
export const download = async (s, docs) =>
  Promise.all(docs.map(async (d) => ({ docType: d.docType, pdf: await (await s.call(d.url)).arrayBuffer() })));

/**
 * Poll until the merchant no longer sees "checking".
 * @param {Session} s
 * @param {string} runId
 * @param {number} [timeoutMs]
 * @returns {Promise<void>}
 */
export async function waitForDecision(s, runId, timeoutMs = 60_000) {
  for (const started = Date.now(); Date.now() - started < timeoutMs; ) {
    const run = /** @type {{ state: string }} */ (await s.json(`/api/runs/${runId}`));
    if (run.state !== 'checking') return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`run ${runId} was not decided within ${timeoutMs / 1000} s`);
}
