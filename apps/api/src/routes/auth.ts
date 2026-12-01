import { Router } from 'express';
import { z } from 'zod';
import { clearSession, currentUser, hashPassword, requireRole, setSession, verifyPassword, type Role } from '../auth';
import { audit, newId } from '../db/database';
import { HttpError, parse } from '../http';
import type { AppDeps } from '../app';

const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8, 'Use at least 8 characters.').max(200),
});

export function authRoutes({ db, config }: AppDeps): Router {
  const r = Router();

  // Only merchants can sign up; reviewer and admin accounts are created by the seed step.
  r.post('/auth/signup', async (req, res) => {
    const { email, password } = parse(credentials, req.body);
    const user = { id: newId(), email, role: 'merchant' as Role };
    // The unique email constraint decides, so two sign-ups with the same email at once can't both succeed.
    const created = await db.one('INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING RETURNING id', [
      user.id, email, await hashPassword(password), user.role,
    ]);
    if (!created) throw new HttpError(409, 'email_taken', 'An account with this email already exists. Please log in.');
    await audit(db, user.id, 'signup', 'user', user.id);
    setSession(res, config, user);
    res.status(201).json({ user });
  });

  r.post('/auth/login', async (req, res) => {
    const { email, password } = parse(credentials.extend({ password: z.string().min(1).max(200) }), req.body);
    const row = await db.one<{ id: string; email: string; role: Role; password_hash: string }>('SELECT id, email, role, password_hash FROM users WHERE email = $1', [email]);
    // Same message for unknown email and wrong password, so the API doesn't reveal which accounts exist.
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      throw new HttpError(401, 'invalid_credentials', 'Invalid email or password.');
    }
    const user = { id: row.id, email: row.email, role: row.role };
    await audit(db, user.id, 'login', 'user', user.id);
    setSession(res, config, user);
    res.json({ user });
  });

  r.post('/auth/logout', (_req, res) => {
    clearSession(res);
    res.status(204).end();
  });

  r.get('/auth/me', requireRole('merchant', 'reviewer', 'admin'), (_req, res) => {
    res.json({ user: currentUser(res) });
  });

  return r;
}
