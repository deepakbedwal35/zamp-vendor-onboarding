// Integration tests for static web serving and Express 4xx pass-through (run by Vitest).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './http/app.js';
import { closeTemplate, makeTestApp } from './test/harness.js';

/** @type {import('./test/harness.js').TestApp} */
let t;
beforeEach(async () => {
  t = await makeTestApp();
});
afterEach(() => t.close());
afterAll(closeTemplate);

/** A fake built web app, like the one `vite build` writes to apps/web/dist. */
function fakeDist() {
  const dir = mkdtempSync(join(tmpdir(), 'onboard-web-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(dir, 'assets', 'app-abc123.js'), 'console.log("app")');
  return dir;
}

describe('the API serves the built web app in production (WEB_DIST_DIR)', () => {
  const appWithWeb = () => createApp({ config: { ...t.config, webDistDir: fakeDist() }, db: t.db, ai: t.ai, onQueued: () => {} });

  it('serves index.html at / and for deep links, so React Router handles them', async () => {
    const app = appWithWeb();
    for (const path of ['/', '/review/runs/123', '/applications']) {
      const res = await request(app).get(path).expect(200);
      expect(res.text).toContain('<div id="root">');
      expect(res.headers['cache-control']).toBe('no-cache');
    }
  });

  it('serves hashed assets with a long cache, and a missing asset is a 404, not index.html', async () => {
    const app = appWithWeb();
    const res = await request(app).get('/assets/app-abc123.js').expect(200);
    expect(res.headers['cache-control']).toContain('immutable');
    const missing = await request(app).get('/assets/nope.js');
    expect(missing.status).toBe(404);
    expect(missing.text).not.toContain('<div id="root">');
  });

  it('never answers an /api route with the web app', async () => {
    const app = appWithWeb();
    const res = await request(app).get('/api/nope').expect(404);
    expect(res.body.error.code).toBe('not_found');
    await request(app).get('/api/health').expect(200, { ok: true, service: 'api' });
  });

  it('is off unless WEB_DIST_DIR is set (in development, Vite serves the web app)', async () => {
    await request(t.app).get('/').expect(404);
  });
});

describe('client errors raised by Express keep their status', () => {
  it('a JSON body over the size limit is 413, not 500', async () => {
    const res = await request(t.app).post('/api/auth/login').set('Content-Type', 'application/json').send(JSON.stringify({ email: 'x'.repeat(200_000) }));
    expect(res.status).toBe(413);
  });
});
