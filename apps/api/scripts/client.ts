/** A tiny cookie-keeping HTTP client for the scripts that drive a RUNNING system (smoke.ts, burst.ts). */
export const BASE = process.env.SMOKE_BASE_URL ?? 'http://localhost:4000';

export class Session {
  private cookie = '';
  async call(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(BASE + path, { ...init, headers: { ...(init.headers ?? {}), ...(this.cookie ? { cookie: this.cookie } : {}) } });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0] ?? '';
    return res;
  }
  async json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.call(path, init);
    if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} → ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }
}

export const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export interface SampleListItem { key: string; title: string; expected: { status: string; risk: string; needs_confirmation: boolean } | null; hasFollowup: boolean }
export interface Sample { form: unknown; documents: { docType: string; url: string }[]; followupDocuments: { docType: string; url: string }[] }

/** Upload an application; returns the run id at once (the run is queued, not yet checked). */
export async function send(s: Session, form: unknown, files: { docType: string; pdf: ArrayBuffer }[]): Promise<string> {
  const fd = new FormData();
  fd.append('form', JSON.stringify(form));
  for (const f of files) fd.append(f.docType, new Blob([f.pdf], { type: 'application/pdf' }), `${f.docType}.pdf`);
  return (await s.json<{ runId: string }>('/api/applications', { method: 'POST', body: fd })).runId;
}

export const download = async (s: Session, docs: { docType: string; url: string }[]) =>
  Promise.all(docs.map(async (d) => ({ docType: d.docType, pdf: await (await s.call(d.url)).arrayBuffer() })));

/** Poll until the merchant no longer sees "checking". */
export async function waitForDecision(s: Session, runId: string, timeoutMs = 60_000): Promise<void> {
  for (const started = Date.now(); Date.now() - started < timeoutMs; ) {
    if ((await s.json<{ state: string }>(`/api/runs/${runId}`)).state !== 'checking') return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`run ${runId} was not decided within ${timeoutMs / 1000} s`);
}
