// Session cookie and role-guard middleware for Express routes (used by http/app.js and routes).
import jwt from 'jsonwebtoken';

/**
 * @typedef {import('express').NextFunction} NextFunction
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 * @typedef {import('../../types.js').Config} Config
 * @typedef {import('../../types.js').Role} Role
 * @typedef {import('../../types.js').SessionUser} SessionUser
 */

export const SESSION_COOKIE = 'onboardcheck_session';

/**
 * @param {Response} res
 * @param {Config} config
 * @param {SessionUser} user
 * @returns {void}
 */
export function setSession(res, config, user) {
  const token = jwt.sign({ sub: user.id, role: user.role, email: user.email }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '8h' });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.env === 'production',
    maxAge: 8 * 60 * 60 * 1000,
    path: '/',
  });
}

/**
 * @param {Response} res
 * @returns {void}
 */
export function clearSession(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/**
 * Reads the session cookie (if any) into res.locals.user. Never fails: routes decide what they need.
 * @param {Config} config
 * @returns {(req: Request, res: Response, next: NextFunction) => void}
 */
export function readSession(config) {
  return (req, res, next) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) {
      try {
        const p = /** @type {jwt.JwtPayload} */ (jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }));
        res.locals.user = { id: String(p.sub), email: String(p.email), role: /** @type {Role} */ (p.role) };
      } catch {
        clearSession(res);
      }
    }
    next();
  };
}

/**
 * Roles are checked on the server for every protected route; hiding a button is never the only protection.
 * @param {...Role} roles
 * @returns {(req: Request, res: Response, next: NextFunction) => void}
 */
export function requireRole(...roles) {
  return (_req, res, next) => {
    const user = /** @type {SessionUser | undefined} */ (res.locals.user);
    if (!user) return res.status(401).json({ error: { code: 'unauthenticated', message: 'Please log in.' } });
    if (!roles.includes(user.role)) return res.status(403).json({ error: { code: 'forbidden', message: 'You do not have access to this.' } });
    next();
  };
}

/**
 * @param {Response} res
 * @returns {SessionUser}
 */
export const currentUser = (res) => res.locals.user;
