// Integration tests for health, error handling, auth and role enforcement (run by Vitest).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, closeTemplate, login, makeTestApp, newVendorUser, REVIEWER } from './test/harness.js';

/** @type {import('./test/harness.js').TestApp} */
let t;
beforeEach(async () => {
  t = await makeTestApp();
});
afterEach(() => t.close());
afterAll(closeTemplate);

describe('basics', () => {
  it('reports health', async () => {
    const res = await request(t.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, service: 'api' });
  });

  it('returns a JSON 404 for unknown API routes', async () => {
    const res = await request(t.app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });

  it('rejects malformed JSON with a clear error', async () => {
    const res = await request(t.app).post('/api/auth/login').set('Content-Type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
  });
});

describe('login and roles', () => {
  it('signs up a vendor, keeps the session, and logs out', async () => {
    const agent = await newVendorUser(t);
    expect((await agent.get('/api/auth/me').expect(200)).body.user.role).toBe('vendor');
    await agent.post('/api/auth/logout').expect(204);
    expect((await agent.get('/api/auth/me').expect(200)).body.user).toBeNull();
  });

  it('never lets anyone sign themselves up as staff', async () => {
    const res = await request(t.app)
      .post('/api/auth/signup')
      .send({ email: 'x@example.com', password: 'longenough', role: 'admin' });
    expect(res.status).toBe(201);
    // The role in the body is ignored: signup only ever creates a vendor.
    expect(res.body.user.role).toBe('vendor');
  });

  it('refuses a duplicate email', async () => {
    await request(t.app).post('/api/auth/signup').send({ email: 'dup@example.com', password: 'longenough' }).expect(201);
    const res = await request(t.app).post('/api/auth/signup').send({ email: 'dup@example.com', password: 'longenough' });
    expect(res.status).toBe(409);
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    const wrong = await request(t.app).post('/api/auth/login').send({ email: REVIEWER.email, password: 'wrong-password' });
    const unknown = await request(t.app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('checks roles on the server: 401 without login, 403 with the wrong role', async () => {
    await request(t.app).get('/api/review/queue').expect(401);
    const vendor = await newVendorUser(t);
    await vendor.get('/api/review/queue').expect(403);
    await vendor.put('/api/admin/settings').send({ aiEnabled: false }).expect(403);

    const reviewer = await login(t, REVIEWER);
    await reviewer.get('/api/review/queue').expect(200);
    // A reviewer may read the registers but not change the AI setting.
    await reviewer.get('/api/admin/purchase-orders').expect(200);
    await reviewer.put('/api/admin/settings').send({ aiEnabled: false }).expect(403);

    const admin = await login(t, ADMIN);
    await admin.put('/api/admin/settings').send({ aiEnabled: false }).expect(200);
  });
});

describe('the one-click demo login', () => {
  it('signs in as each seeded role without a password', async () => {
    for (const role of ['admin', 'reviewer', 'vendor']) {
      const agent = request.agent(t.app);
      const res = await agent.post('/api/auth/demo').send({ role }).expect(200);
      expect(res.body.user.role).toBe(role);
      expect((await agent.get('/api/auth/me').expect(200)).body.user.role).toBe(role);
    }
  });

  it('refuses a role that does not exist', async () => {
    await request(t.app).post('/api/auth/demo').send({ role: 'superuser' }).expect(400);
  });

  it('tells the browser which demo logins to offer', async () => {
    const res = await request(t.app).get('/api/auth/me').expect(200);
    expect(res.body.demoAccounts.map((/** @type {any} */ a) => a.key).sort()).toEqual(['admin', 'reviewer', 'vendor']);
  });

  it('is unavailable when demo mode is off', async () => {
    const { createApp } = await import('./http/app.js');
    const app = createApp({ config: { ...t.config, demoMode: false }, db: t.db, ai: t.ai, onQueued: () => {} });
    await request(app).post('/api/auth/demo').send({ role: 'admin' }).expect(404);
    expect((await request(app).get('/api/auth/me').expect(200)).body.demoAccounts).toEqual([]);
  });
});
