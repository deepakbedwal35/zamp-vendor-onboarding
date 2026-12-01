import { verifyMessage } from '@onboard/rules';
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireRole } from '../auth.js';
import { audit } from '../db/database.js';
import { HttpError, notFound, parse } from '../http.js';
import { queueStats } from '../queue.js';
import { getFile } from '../storage.js';
import { effectiveStatus, getRun, merchantRunView, reviewerRunView } from '../views.js';

/**
 * @typedef {import('@onboard/rules').ActionItem} ActionItem
 * @typedef {import('@onboard/rules').Status} Status
 * @typedef {import('../types.js').AppDeps} AppDeps
 * @typedef {import('../types.js').MerchantRow} MerchantRow
 * @typedef {import('../types.js').RunRow} RunRow
 */

/**
 * @param {AppDeps} deps
 * @returns {Router}
 */
export function reviewRoutes(deps) {
  const { db } = deps;
  const r = Router();
  const staff = requireRole('reviewer', 'admin');

  /** @param {string} runId */
  const reviewerView = async (runId) => reviewerRunView(db, /** @type {RunRow} */ (await getRun(db, runId)));

  // One endpoint, two views: merchants get the safe view of their OWN runs; staff get the full timeline.
  r.get('/runs/:id', requireRole('merchant', 'reviewer', 'admin'), async (req, res) => {
    const run = await getRun(db, String(req.params.id));
    if (!run) throw notFound();
    const user = currentUser(res);
    if (user.role === 'merchant') {
      const owner = /** @type {{ user_id: string } | undefined} */ (await db.one('SELECT user_id FROM merchants WHERE id = $1', [run.merchant_id]));
      if (owner?.user_id !== user.id) throw notFound(); // 404, not 403: don't reveal that the run exists
      return res.json(await merchantRunView(db, run));
    }
    res.json(await reviewerRunView(db, run));
  });

  r.get('/documents/:id/file', requireRole('merchant', 'reviewer', 'admin'), async (req, res) => {
    const doc = /** @type {{ filename: string, sha256: string, user_id: string } | undefined} */ (await db.one(
      'SELECT d.filename, d.sha256, m.user_id FROM documents d JOIN runs r ON r.id = d.run_id JOIN merchants m ON m.id = r.merchant_id WHERE d.id = $1',
      [String(req.params.id)],
    ));
    const user = currentUser(res);
    if (!doc || (user.role === 'merchant' && doc.user_id !== user.id)) throw notFound();
    const content = await getFile(db, doc.sha256);
    if (!content) throw notFound();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${doc.filename.replace(/"/g, '')}"`);
    res.send(content);
  });

  const queueFilters = z.object({
    status: z.enum(['running', 'APPROVED', 'PENDING', 'REJECTED', 'error']).optional(),
    risk: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
    needs_confirmation: z.enum(['true', 'false']).optional(),
  });

  r.get('/review/runs', staff, async (req, res) => {
    const f = parse(queueFilters, req.query);
    /** @type {string[]} */
    const where = [];
    /** @type {string[]} */
    const args = [];
    if (f.status) {
      args.push(f.status);
      where.push(`COALESCE(r.override_status, r.status) = $${args.length}`);
    }
    if (f.risk) {
      args.push(f.risk);
      where.push(`r.risk = $${args.length}`);
    }
    if (f.needs_confirmation === 'true') where.push('r.needs_confirmation AND r.confirmed_at IS NULL AND r.override_status IS NULL');
    const rows = /** @type {Array<RunRow & { legal_name: string, trade_name: string | null }>} */ (await db.query(
      `SELECT r.*, m.legal_name, m.trade_name FROM runs r JOIN merchants m ON m.id = r.merchant_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY r.started_at DESC LIMIT 200`,
      args,
    ));
    res.json({
      runs: rows.map((run) => ({
        id: run.id,
        merchantId: run.merchant_id,
        merchantName: run.trade_name ? `${run.legal_name} (${run.trade_name})` : run.legal_name,
        runNumber: run.run_number,
        status: effectiveStatus(run),
        risk: run.risk,
        aiAssisted: run.ai_assisted,
        awaitingConfirmation: run.needs_confirmation && !run.confirmed_at && !run.override_status,
        overridden: Boolean(run.override_status),
        startedAt: run.started_at,
      })),
    });
  });

  // Counted in the database, so the dashboard stays fast however many runs there are.
  r.get('/review/stats', staff, async (_req, res) => {
    const s = /** @type {Record<string, number>} */ (await db.one(
      `SELECT
         COUNT(*)::int AS runs,
         COUNT(*) FILTER (WHERE COALESCE(override_status, status) = 'APPROVED')::int AS approved,
         COUNT(*) FILTER (WHERE COALESCE(override_status, status) = 'PENDING')::int  AS pending,
         COUNT(*) FILTER (WHERE COALESCE(override_status, status) = 'REJECTED')::int AS rejected,
         COUNT(*) FILTER (WHERE status = 'APPROVED' AND NOT needs_confirmation)::int AS "straightThrough",
         COUNT(*) FILTER (WHERE needs_confirmation AND confirmed_at IS NULL AND override_status IS NULL)::int AS "awaitingConfirmation",
         COUNT(*) FILTER (WHERE run_number = 1 AND status = 'APPROVED')::int AS "firstRunApproved",
         (SELECT COUNT(*)::int FROM merchants) AS merchants
       FROM runs WHERE status <> 'running'`,
    ));
    const { firstRunApproved, merchants, ...counts } = s;
    // Queue depth tells operators when to add workers.
    res.json({ ...counts, firstTimeRight: merchants ? firstRunApproved / merchants : 0, queue: await queueStats(db) });
  });

  r.get('/review/merchants/:id', staff, async (req, res) => {
    const m = /** @type {MerchantRow | undefined} */ (await db.one('SELECT * FROM merchants WHERE id = $1', [String(req.params.id)]));
    if (!m) throw notFound();
    const runs = /** @type {RunRow[]} */ (await db.query('SELECT * FROM runs WHERE merchant_id = $1 ORDER BY run_number', [m.id]));
    res.json({
      merchant: { id: m.id, legalName: m.legal_name, tradeName: m.trade_name, entityType: m.entity_type, state: m.state, activatedAt: m.activated_at },
      runs: runs.map((run) => ({ id: run.id, runNumber: run.run_number, status: effectiveStatus(run), risk: run.risk, startedAt: run.started_at })),
    });
  });

  // The confirmation gate: AI-assisted approvals and every rejection wait for a human (decision D2).
  r.post('/runs/:id/confirm', staff, async (req, res) => {
    const runId = String(req.params.id);
    const user = currentUser(res);
    const confirmed = await db.tx(async (t) => {
      // A conditional update: if two reviewers click at once, exactly one succeeds.
      const run = /** @type {{ status: string, merchant_id: string } | undefined} */ (await t.one(
        `UPDATE runs SET confirmed_by = $1, confirmed_at = now()
         WHERE id = $2 AND needs_confirmation AND confirmed_at IS NULL AND override_status IS NULL AND status IN ('APPROVED', 'REJECTED')
         RETURNING status, merchant_id`,
        [user.id, runId],
      ));
      if (!run) return false;
      if (run.status === 'APPROVED') await t.query('UPDATE merchants SET activated_at = now() WHERE id = $1', [run.merchant_id]);
      await audit(t, user.id, 'confirm', 'run', runId, { status: run.status });
      return true;
    });
    if (!confirmed) {
      if (!(await getRun(db, runId))) throw notFound();
      throw new HttpError(409, 'not_awaiting_confirmation', 'This run is not waiting for confirmation.');
    }
    res.json(await reviewerView(runId));
  });

  const overrideBody = z.object({
    status: z.enum(['APPROVED', 'PENDING', 'REJECTED']),
    reason: z.string().trim().min(10, 'Give a reason of at least 10 characters.').max(500),
  });

  r.post('/runs/:id/override', staff, async (req, res) => {
    const run = await getRun(db, String(req.params.id));
    if (!run) throw notFound();
    if (run.status === 'running') throw new HttpError(409, 'still_running', 'Wait for the checks to finish.');
    const { status, reason } = parse(overrideBody, req.body);
    const user = currentUser(res);
    await db.tx(async (t) => {
      await t.query('UPDATE runs SET override_status = $1, override_reason = $2, overridden_by = $3 WHERE id = $4', [status, reason, user.id, run.id]);
      await t.query(`UPDATE merchants SET activated_at = ${status === 'APPROVED' ? 'now()' : 'NULL'} WHERE id = $1`, [run.merchant_id]);
      // The rules' original status stays on the run; the override is recorded separately and audited.
      await audit(t, user.id, 'override', 'run', run.id, { from: run.status, to: status, reason });
    });
    res.json(await reviewerView(run.id));
  });

  const messageBody = z.object({ subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(3000) });

  /** @param {string} id */
  const getMessage = (id) =>
    db.one('SELECT * FROM messages WHERE id = $1', [id]);

  r.put('/messages/:id', staff, async (req, res) => {
    const msg = /** @type {{ id: string, run_id: string } | undefined} */ (await getMessage(String(req.params.id)));
    if (!msg) throw notFound();
    const { subject, body } = parse(messageBody, req.body);
    const updated = await db.one("UPDATE messages SET subject_draft = $1, body_draft = $2 WHERE id = $3 AND status = 'draft' RETURNING id", [subject, body, msg.id]);
    if (!updated) throw new HttpError(409, 'already_sent', 'This message has already been sent.');
    res.json(await reviewerView(msg.run_id));
  });

  r.post('/messages/:id/send', staff, async (req, res) => {
    const msg = /** @type {{ id: string, run_id: string, status: string, subject_draft: string, body_draft: string } | undefined} */ (
      await getMessage(String(req.params.id))
    );
    if (!msg) throw notFound();
    if (msg.status !== 'draft') throw new HttpError(409, 'already_sent', 'This message has already been sent.');
    const run = /** @type {RunRow} */ (await getRun(db, msg.run_id));
    /** @type {ActionItem[]} */
    const items = run.action_items;
    // The verifier runs again on the (possibly edited) text. Coverage is the reviewer's call, so only safety rules apply.
    const v = verifyMessage({ subject: msg.subject_draft, body: msg.body_draft, coveredActionIds: items.map((i) => i.id) }, items, /** @type {Status} */ (effectiveStatus(run)));
    const problems = v.problems.filter((p) => !p.startsWith('body is shorter'));
    if (problems.length) throw new HttpError(422, 'message_check_failed', 'The message failed the safety check.', problems);
    const user = currentUser(res);
    const sent = await db.tx(async (t) => {
      // Sends exactly the text that was checked: if someone edited it meanwhile, nothing is sent.
      const row = await t.one(
        `UPDATE messages SET status = 'sent', subject_sent = subject_draft, body_sent = body_draft, sent_by = $1, sent_at = now()
         WHERE id = $2 AND status = 'draft' AND subject_draft = $3 AND body_draft = $4 RETURNING id`,
        [user.id, msg.id, msg.subject_draft, msg.body_draft],
      );
      if (row) await audit(t, user.id, 'send_message', 'message', msg.id, { runId: run.id });
      return Boolean(row);
    });
    if (!sent) throw new HttpError(409, 'message_changed', 'The message was changed or sent by someone else. Reload and try again.');
    res.json(await reviewerView(run.id));
  });

  return r;
}
