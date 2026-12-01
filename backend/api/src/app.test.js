// Integration tests for health, 404/JSON error handling, and auth routes (run by Vitest).
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTemplate, login, makeTestApp, newMerchant, REVIEWER } from './test/harness.js';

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
  it('signs up a merchant, keeps the session, and logs out', async () => {
    const agent = await newMerchant(t);
    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body.user.role).toBe('merchant');
    await agent.post('/api/auth/logout').expect(204);
    await agent.get('/api/auth/me').expect(401);
  });

  it('never lets anyone sign up as a reviewer', async () => {
    const res = await request(t.app).post('/api/auth/signup').send({ email: 'x@example.com', password: 'longenough', role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('merchant');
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
    await request(t.app).get('/api/review/runs').expect(401);
    const merchant = await newMerchant(t);
    await merchant.get('/api/review/runs').expect(403);
    await merchant.put('/api/admin/settings').send({ aiEnabled: false }).expect(403);
    const reviewer = await login(t, REVIEWER);
    await reviewer.get('/api/review/runs').expect(200);
    await reviewer.put('/api/admin/settings').send({ aiEnabled: false }).expect(403);
  });
});
