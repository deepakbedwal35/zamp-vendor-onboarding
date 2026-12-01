import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Config } from './config';
import { newId, type Db } from './db/database';

export type Role = 'merchant' | 'reviewer' | 'admin';
export interface SessionUser {
  id: string;
  email: string;
  role: Role;
}

export const SESSION_COOKIE = 'onboardcheck_session';

export const hashPassword = (password: string) => bcrypt.hash(password, 10);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

export function setSession(res: Response, config: Config, user: SessionUser): void {
  const token = jwt.sign({ sub: user.id, role: user.role, email: user.email }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '8h' });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.env === 'production',
    maxAge: 8 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSession(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Reads the session cookie (if any) into res.locals.user. Never fails: routes decide what they need. */
export function readSession(config: Config) {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (token) {
      try {
        const p = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
        res.locals.user = { id: String(p.sub), email: String(p.email), role: p.role as Role } satisfies SessionUser;
      } catch {
        clearSession(res);
      }
    }
    next();
  };
}

/** Roles are checked on the server for every protected route; hiding a button is never the only protection. */
export function requireRole(...roles: Role[]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const user = res.locals.user as SessionUser | undefined;
    if (!user) return res.status(401).json({ error: { code: 'unauthenticated', message: 'Please log in.' } });
    if (!roles.includes(user.role)) return res.status(403).json({ error: { code: 'forbidden', message: 'You do not have access to this.' } });
    next();
  };
}

export const currentUser = (res: Response) => res.locals.user as SessionUser;

/** Create the demo reviewer and admin accounts if passwords are configured (synthetic accounts only). */
export async function seedStaffAccounts(db: Db, config: Config): Promise<void> {
  const staff: Array<[string, Role, string]> = [
    ['reviewer@payvora.example', 'reviewer', config.seed.reviewerPassword],
    ['admin@payvora.example', 'admin', config.seed.adminPassword],
  ];
  for (const [email, role, password] of staff) {
    if (!password) {
      if (config.env !== 'test') console.warn(`[seed] ${role} account not created: set SEED_${role.toUpperCase()}_PASSWORD in .env`);
      continue;
    }
    if (await db.one('SELECT 1 FROM users WHERE email = $1', [email])) continue;
    // ON CONFLICT: several API/worker copies may start at the same moment; only one insert wins, the rest do nothing.
    await db.query('INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING', [
      newId(), email, await hashPassword(password), role,
    ]);
  }
}
