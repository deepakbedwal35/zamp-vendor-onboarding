import { join, resolve } from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import type { AiClient } from './ai/client';
import { readSession } from './auth';
import type { Config } from './config';
import type { Db } from './db/database';
import { errorHandler } from './http';
import { adminRoutes, sampleRoutes } from './routes/admin';
import { applicationRoutes } from './routes/applications';
import { authRoutes } from './routes/auth';
import { reviewRoutes } from './routes/review';

export interface AppDeps {
  config: Config;
  db: Db;
  ai: AiClient;
  /** Called after a job is queued. With a worker in this process, it wakes the worker at once. */
  onQueued: () => void;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  if (deps.config.env === 'production') app.set('trust proxy', 1); // behind the host's HTTPS proxy
  // upgrade-insecure-requests only in production: locally the site is plain http://localhost.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: deps.config.env === 'production' ? [] : null } } }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(readSession(deps.config));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'api' });
  });

  const api = express.Router();
  api.use(authRoutes(deps));
  api.use(applicationRoutes(deps));
  api.use(reviewRoutes(deps));
  api.use(adminRoutes(deps));
  api.use(sampleRoutes(deps));
  app.use('/api', api);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } });
  });

  // Production: serve the built web app from the same origin, so the session cookie needs no CORS.
  // Hashed assets are cached for a year; any other GET gets index.html, so deep links work in React Router.
  if (deps.config.webDistDir) {
    const dist = resolve(deps.config.webDistDir);
    app.use('/assets', express.static(join(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(dist, { index: false }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(join(dist, 'index.html'));
    });
  }
  app.use(errorHandler);
  return app;
}
