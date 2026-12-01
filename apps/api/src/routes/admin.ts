import { existsSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireRole } from '../auth';
import { audit, isAiEnabled } from '../db/database';
import { notFound, parse } from '../http';
import type { AppDeps } from '../app';

interface Scenario {
  key: string;
  title: string;
  expected?: unknown;
  form: Record<string, unknown>;
  documents: Record<string, string>;
  followup: { documents: Record<string, string> } | null;
}

export function adminRoutes({ db }: AppDeps): Router {
  const r = Router();

  // The AI off switch (P1): with AI off, every run falls back to manual review (spec §10.5).
  r.get('/admin/settings', requireRole('admin'), async (_req, res) => {
    res.json({ aiEnabled: await isAiEnabled(db) });
  });

  r.put('/admin/settings', requireRole('admin'), async (req, res) => {
    const { aiEnabled } = parse(z.object({ aiEnabled: z.boolean() }), req.body);
    await db.query("UPDATE settings SET value = $1 WHERE key = 'ai_enabled'", [aiEnabled ? 'true' : 'false']);
    await audit(db, currentUser(res).id, 'toggle_ai', 'settings', 'ai_enabled', { aiEnabled });
    res.json({ aiEnabled });
  });

  return r;
}

/** "Load sample" data for demos (DEMO_MODE only). Files are served only if scenarios.json lists them. */
export function sampleRoutes({ config }: AppDeps): Router {
  const r = Router();
  const root = resolve(config.samplesDir);
  const any = requireRole('merchant', 'reviewer', 'admin');

  const load = (): Scenario[] => {
    const file = resolve(root, 'scenarios.json');
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Scenario[]) : [];
  };
  const find = (key: string) => {
    if (!config.demoMode) throw notFound();
    const s = load().find((x) => x.key === key);
    if (!s) throw notFound();
    return s;
  };
  const sendPdf = (res: import('express').Response, relative: string | undefined) => {
    if (!relative) throw notFound();
    const abs = resolve(root, relative);
    if (!abs.startsWith(root + sep) || !existsSync(abs)) throw notFound(); // no path traversal outside samples/
    res.setHeader('Content-Type', 'application/pdf');
    res.sendFile(abs);
  };

  r.get('/samples', any, (_req, res) => {
    res.json({ scenarios: config.demoMode ? load().map((s) => ({ key: s.key, title: s.title, expected: s.expected ?? null, hasFollowup: Boolean(s.followup) })) : [] });
  });

  r.get('/samples/:key', any, (req, res) => {
    const s = find(String(req.params.key));
    res.json({
      key: s.key,
      title: s.title,
      form: s.form,
      documents: Object.keys(s.documents).map((docType) => ({ docType, url: `/api/samples/${s.key}/documents/${docType}` })),
      followupDocuments: s.followup ? Object.keys(s.followup.documents).map((docType) => ({ docType, url: `/api/samples/${s.key}/followup/documents/${docType}` })) : [],
    });
  });

  r.get('/samples/:key/documents/:docType', any, (req, res) => sendPdf(res, find(String(req.params.key)).documents[String(req.params.docType)]));
  r.get('/samples/:key/followup/documents/:docType', any, (req, res) => sendPdf(res, find(String(req.params.key)).followup?.documents[String(req.params.docType)]));

  return r;
}
