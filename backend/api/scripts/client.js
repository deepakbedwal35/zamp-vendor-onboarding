// A tiny cookie-keeping HTTP client for the scripts that drive a RUNNING system
// (smoke.js, burst.js). Not used by the app or the tests.
export const BASE = process.env.SMOKE_BASE_URL ?? 'http://localhost:4000';

/**
 * @typedef {Object} Scenario
 * @property {string} key
 * @property {string} title
 * @property {'APPROVED' | 'HOLD' | 'REJECTED'} expected
 * @property {boolean} edgeCase
 * @property {string} url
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
    const res = await fetch(BASE + path, {
      ...init,
      headers: { ...(init.headers ?? {}), ...(this.cookie ? { cookie: this.cookie } : {}) },
    });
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
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(`${init.method ?? 'GET'} ${path} -> ${res.status} ${JSON.stringify(body)}`);
    }
    return /** @type {T} */ (body);
  }

  /**
   * Sign in through the demo login, so the scripts need no seeded password.
   * @param {'reviewer' | 'admin' | 'vendor'} role
   */
  async signIn(role) {
    await this.json('/api/auth/demo', post({ role }));
    return this;
  }
}

/**
 * @param {unknown} body
 * @returns {RequestInit}
 */
export const post = (body) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

/**
 * Upload a sample invoice through the same endpoint a real one uses.
 * @param {Session} session
 * @param {Scenario} scenario
 * @returns {Promise<{ invoiceId: string, runId: string }>}
 */
export async function sendSample(session, scenario) {
  // Through the session: the samples route needs a signed-in user, and fetching it
  // without the cookie uploads a 401 body as though it were an invoice.
  const res = await session.call(scenario.url);
  if (!res.ok) throw new Error(`GET ${scenario.url} -> ${res.status}`);
  const pdf = await res.arrayBuffer();
  const form = new FormData();
  form.append('files', new Blob([pdf], { type: 'application/pdf' }), `${scenario.key}.pdf`);
  const created = await session.json('/api/invoices', { method: 'POST', body: form });
  return /** @type {any} */ (created).invoices[0];
}

/**
 * Poll one run until the pipeline has finished with it.
 * @param {Session} session
 * @param {string} runId
 * @param {number} [timeoutMs]
 * @returns {Promise<Record<string, any>>}
 */
export async function waitForDecision(session, runId, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const run = /** @type {any} */ (await session.json(`/api/runs/${runId}`));
    if (run.status !== 'running') return run;
    if (Date.now() > deadline) throw new Error(`run ${runId} still running after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 300));
  }
}
