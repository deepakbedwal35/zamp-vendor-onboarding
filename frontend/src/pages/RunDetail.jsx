// One invoice, and everything that happened to it.
//
// The page is ordered the way a reviewer needs it: the decision and what to do about
// it first, then what was read and how confidently, then the purchase order it was
// matched to and why, then every stage in order. Nothing is hidden, but the evidence
// that would bury the decision is behind a disclosure.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  Badge,
  Button,
  Disclosure,
  ErrorNotice,
  Loading,
  Notice,
  Panel,
  Quote,
  Row,
  Tag,
  inputClass,
} from '../components/ui/ui.jsx';
import { useNow } from '../hooks/useNow.js';
import { replayInvoice } from '../services/invoices.js';
import {
  confirmRun,
  fetchRun,
  overrideRun,
  saveMessageDraft,
  sendMessageDraft,
} from '../services/review.js';
import {
  canConfirm,
  canOverride,
  checkCounts,
  confidenceBadge,
  currentStage,
  duration,
  fieldValue,
  formatTime,
  INVOICE_FIELD_ORDER,
  MATCH_BASIS,
  percent,
  pollMs,
  resultBadge,
  riskBadge,
  statusBadge,
} from '../utils/lib.js';

/**
 * @typedef {import('../utils/types.js').Check} Check
 * @typedef {import('../utils/types.js').ReviewRun} ReviewRun
 */

/** @param {{ check: Check }} props */
function CheckRow({ check }) {
  const badge = resultBadge(check.result);
  const evidence = check.evidence ?? {};
  const hasEvidence = Object.keys(evidence).length > 0;
  return (
    <li className="border-b border-rule py-3 last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        <Badge info={badge} />
        <span className="font-medium">{check.label}</span>
        {check.severity === 'critical' && check.result === 'fail' && <Tag tone="bad">hard stop</Tag>}
        {check.fraudSignal && <Tag tone="bad">fraud signal</Tag>}
        {check.aiDecided ? <Tag tone="warn">AI verdict</Tag> : check.aiAssisted ? <Tag>AI read</Tag> : null}
        <code className="ml-auto text-xs text-ink-2">{check.id}</code>
      </div>
      <p className="mt-1.5 text-sm text-ink-2">{check.reason}</p>
      {check.counterfactual && (
        <p className="mt-1.5 text-sm">
          <span className="font-medium">Would change if: </span>
          <span className="text-ink-2">{check.counterfactual.text}</span>
        </p>
      )}
      {check.action && (
        <p className="mt-1.5 text-sm">
          <span className="font-medium">Next: </span>
          <span className="text-ink-2">{check.action}</span>
        </p>
      )}
      {hasEvidence && (
        <div className="mt-2">
          <Disclosure summary="Evidence">
            <Quote>{JSON.stringify(evidence, null, 2)}</Quote>
          </Disclosure>
        </div>
      )}
    </li>
  );
}

/** @param {{ run: ReviewRun }} props */
function Decision({ run }) {
  const status = statusBadge(run.effectiveStatus);
  const risk = riskBadge(run.risk);
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-2">
        <Badge info={status} size="md" />
        {risk && <Badge info={risk} />}
        {run.needsConfirmation && !run.confirmedAt && !run.override && <Tag tone="warn">waiting for a person</Tag>}
        {run.confirmedAt && <Tag tone="good">confirmed</Tag>}
        {run.quarantined && <Tag tone="bad">quarantined</Tag>}
        {run.override && <Tag>overruled by a reviewer</Tag>}
        <span className="ml-auto text-xs text-ink-2">
          run {run.runNumber} · rules {run.rulesVersion ?? '—'}
        </span>
      </div>
      <p className="mt-3">{run.summary}</p>

      {run.override && (
        <div className="mt-3">
          <Notice tone="warn" title={`A reviewer set this to ${run.override.status}`}>
            {run.override.reason}
            <p className="mt-1 text-xs">
              The rules had decided {statusBadge(run.status).text.toLowerCase()}. Both are kept.
            </p>
          </Notice>
        </div>
      )}

      {run.counterfactuals.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium">What would change this decision</p>
          <ul className="mt-1.5 space-y-1 text-sm text-ink-2">
            {run.counterfactuals.map((c) => (
              <li key={c.text}>— this {c.text}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-ink-2">
            Worked out by the rules from the same numbers they decided on, so each line is
            arithmetically true rather than a suggestion.
          </p>
        </div>
      )}

      {run.actionItems.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium">What the vendor has to do</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-sm text-ink-2">
            {run.actionItems.map((item) => (
              <li key={item.id}>{item.text}</li>
            ))}
          </ol>
        </div>
      )}
    </Panel>
  );
}

/** What was read from the PDF, with the confidence and the source line behind each value. */
function Extracted({ run }) {
  const meta = run.fieldMeta ?? {};
  return (
    <Panel
      title="What was read from the PDF"
      action={
        <a
          href={run.document.url}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-ink-2 underline-offset-4 hover:text-ink hover:underline"
        >
          Open {run.document.filename}
        </a>
      }
    >
      {run.quarantined && (
        <div className="mb-4">
          <Notice tone="bad" title="This reading was discarded">
            The document carried text aimed at the extraction model, so nothing read from it
            was used to match or decide anything. It is shown here only so you can see what
            was attempted.
          </Notice>
        </div>
      )}
      {!run.invoice ? (
        <p className="text-sm text-ink-2">Nothing could be read from this document.</p>
      ) : (
        <dl>
          {INVOICE_FIELD_ORDER.map(([key, label]) => {
            const entry = meta[key];
            const confidence = confidenceBadge(entry?.confidence);
            const provenance = entry?.provenance;
            return (
              <Row
                key={key}
                label={label}
                aside={
                  <span className="flex items-center gap-2">
                    {confidence && <Tag tone={confidence.tone}>{confidence.text}</Tag>}
                    {provenance?.snippet && (
                      <span
                        title={`Page ${provenance.page ?? 1}: ${provenance.snippet}`}
                        className="cursor-help text-xs text-ink-2 underline decoration-dotted"
                      >
                        p{provenance.page ?? 1}
                      </span>
                    )}
                  </span>
                }
              >
                <span className="num">{fieldValue(run.invoice, key)}</span>
              </Row>
            );
          })}
        </dl>
      )}

      {run.invoice && run.invoice.lineItems.length > 0 && (
        <div className="mt-4">
          <Disclosure summary="Line items" count={run.invoice.lineItems.length}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs tracking-wide text-ink-2 uppercase">
                  <tr>
                    <th scope="col" className="py-1 pr-3 font-medium">Description</th>
                    <th scope="col" className="py-1 pr-3 text-right font-medium">Qty</th>
                    <th scope="col" className="py-1 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {run.invoice.lineItems.map((item, i) => (
                    <tr key={`${item.description}-${i}`} className="border-t border-rule">
                      <td className="py-1.5 pr-3">{item.description}</td>
                      <td className="num py-1.5 pr-3 text-right">{item.quantity ?? '—'}</td>
                      <td className="num py-1.5 text-right">
                        {item.amountMinor === null ? '—' : (item.amountMinor / 100).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Disclosure>
        </div>
      )}
    </Panel>
  );
}

/** The purchase order it was matched to, and the candidates that were considered. */
function Matching({ run }) {
  const matchCheck = run.steps
    .flatMap((s) => s.checks)
    .find((c) => c.id === 'match.po');
  const candidates = /** @type {Array<any>} */ (matchCheck?.evidence?.candidates ?? []);
  const po = run.purchaseOrder;

  return (
    <Panel title="Purchase order">
      <dl>
        <Row label="Matched to">
          {po.poNumber ? <span className="font-medium">{po.poNumber}</span> : <span className="text-ink-2">none</span>}
        </Row>
        <Row label="How">{po.basis ? MATCH_BASIS[po.basis] ?? po.basis : '—'}</Row>
        <Row label="Vendor on file">{run.vendor?.name ?? <span className="text-ink-2">not identified</span>}</Row>
        <Row label="Tolerance">
          within {percent(run.policy.autoApprove)} approves · to {percent(run.policy.review)} a person decides
        </Row>
      </dl>

      {po.draws.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium">What this PO has already paid out</p>
          <ul className="mt-1.5 space-y-1 text-sm text-ink-2">
            {po.draws.map((draw) => (
              <li key={draw.invoiceId} className="num">
                {draw.invoiceNumber ?? draw.invoiceId.slice(0, 8)} — {(draw.amountMinor / 100).toLocaleString()}
                <span className="ml-2 text-xs">{formatTime(draw.createdAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {candidates.length > 0 && (
        <div className="mt-4">
          <Disclosure summary="Every purchase order that was considered" count={candidates.length}>
            <ul className="space-y-3">
              {candidates.map((candidate) => (
                <li key={candidate.poNumber}>
                  <p className="text-sm font-medium">
                    {candidate.poNumber}{' '}
                    <span className="num text-ink-2">scored {candidate.score.toFixed(2)}</span>
                  </p>
                  <ul className="mt-1 space-y-0.5 text-sm text-ink-2">
                    {candidate.reasons.map((reason) => (
                      <li key={reason}>— {reason}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-ink-2">
              When no candidate is clearly ahead of the next, the matcher says so instead of
              taking the highest number.
            </p>
          </Disclosure>
        </div>
      )}
    </Panel>
  );
}

/** Every stage, in the order it ran. */
function Stages({ run }) {
  const now = useNow(run.status === 'running');
  return (
    <Panel title="Every check, stage by stage">
      <ol className="space-y-3">
        {run.steps.map((step) => {
          const badge = resultBadge(step.status);
          return (
            <li key={step.seq}>
              <Disclosure
                summary={
                  <span className="flex flex-1 flex-wrap items-center gap-2">
                    <span className="num text-ink-2">{step.seq}</span>
                    <span>{step.label}</span>
                    <Badge info={badge} />
                    <span className="text-xs font-normal text-ink-2">
                      {checkCounts(step.checks.map((c) => c.result))}
                      {step.startedAt && ` · ${duration(step.startedAt, step.finishedAt, now)}`}
                    </span>
                  </span>
                }
              >
                {step.checks.length === 0 ? (
                  <p className="text-sm text-ink-2">
                    This stage produced no checks, because what it depends on was not available.
                  </p>
                ) : (
                  <ul>
                    {step.checks.map((check) => (
                      <CheckRow key={check.id} check={check} />
                    ))}
                  </ul>
                )}
              </Disclosure>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

/** Confirm, overrule, or re-run. */
function Actions({ run, invalidate }) {
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState(/** @type {'APPROVED' | 'HOLD' | 'REJECTED'} */ ('REJECTED'));

  const confirm = useMutation({ mutationFn: () => confirmRun(run.id), onSuccess: invalidate });
  const override = useMutation({
    mutationFn: () => overrideRun(run.id, status, reason),
    onSuccess: () => {
      setReason('');
      invalidate();
    },
  });
  const replay = useMutation({ mutationFn: () => replayInvoice(run.invoiceId), onSuccess: invalidate });

  return (
    <Panel title="Your decision">
      <ErrorNotice error={confirm.error || override.error || replay.error} />

      {canConfirm(run) && (
        <div className="mb-4">
          <p className="mb-2 text-sm text-ink-2">
            This needs a person before it takes effect
            {run.effectiveStatus === 'APPROVED' && ', and approving it will draw the amount down from the purchase order'}.
          </p>
          <Button onClick={() => confirm.mutate()} disabled={confirm.isPending}>
            {confirm.isPending ? 'Confirming…' : `Confirm ${statusBadge(run.effectiveStatus).text.toLowerCase()}`}
          </Button>
        </div>
      )}

      {canOverride(run) && (
        <form
          className="space-y-3 border-t border-rule pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            override.mutate();
          }}
        >
          <p className="text-sm font-medium">Decide it differently</p>
          <div className="flex flex-wrap gap-2">
            {['APPROVED', 'HOLD', 'REJECTED'].map((value) => (
              <label key={value} className="flex items-center gap-1.5 text-sm">
                <input
                  type="radio"
                  name="override"
                  value={value}
                  checked={status === value}
                  onChange={() => setStatus(/** @type {any} */ (value))}
                />
                {statusBadge(/** @type {any} */ (value)).text}
              </label>
            ))}
          </div>
          <label htmlFor="reason" className="block text-sm">
            Why, in your own words
          </label>
          <textarea
            id="reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
            minLength={10}
            required
            className={inputClass}
            placeholder="Procurement raised the PO value to cover this instalment."
          />
          <p className="text-xs text-ink-2">
            The reason is kept with the run. It is the only record of a judgment the rules did
            not make.
          </p>
          <Button type="submit" variant="secondary" disabled={override.isPending || reason.trim().length < 10}>
            {override.isPending ? 'Saving…' : 'Replace the decision'}
          </Button>
        </form>
      )}

      <div className="mt-4 border-t border-rule pt-4">
        <p className="text-sm font-medium">Re-run against the rules as they stand now</p>
        <p className="mt-1 mb-2 text-sm text-ink-2">
          Reads the stored PDF again from scratch and adds a new run beside this one, so the
          two decisions can be compared rather than one replacing the other.
        </p>
        <Button variant="secondary" onClick={() => replay.mutate()} disabled={replay.isPending}>
          {replay.isPending ? 'Queueing…' : 'Re-run this invoice'}
        </Button>
      </div>
    </Panel>
  );
}

/** The message to the vendor: drafted, checked, edited, sent by a person. */
function Message({ run, invalidate }) {
  const message = run.message;
  const [draft, setDraft] = useState(/** @type {{ subject: string, body: string } | null} */ (null));
  const save = useMutation({
    mutationFn: () => saveMessageDraft(message.id, draft.subject, draft.body),
    onSuccess: () => {
      setDraft(null);
      invalidate();
    },
  });
  const send = useMutation({ mutationFn: () => sendMessageDraft(message.id), onSuccess: invalidate });

  if (!message) return null;
  const editing = draft ?? { subject: message.subject, body: message.body };

  return (
    <Panel
      title="Message to the vendor"
      action={
        <span className="flex items-center gap-2">
          <Tag tone={message.source === 'ai' ? 'neutral' : 'warn'}>
            {message.source === 'ai' ? 'drafted by AI' : 'template'}
          </Tag>
          {message.status === 'sent' && <Tag tone="good">sent {formatTime(message.sentAt)}</Tag>}
        </span>
      }
    >
      <ErrorNotice error={save.error || send.error} />

      {message.notes.length > 0 && (
        <div className="mb-3">
          <Notice tone="warn" title="The AI draft was not used">
            <ul className="mt-1 space-y-0.5">
              {message.notes.map((note) => (
                <li key={note}>— {note}</li>
              ))}
            </ul>
            <p className="mt-1 text-xs">
              The code check runs on every draft. A draft that fails it is replaced by the
              deterministic template rather than reworded.
            </p>
          </Notice>
        </div>
      )}

      {message.status === 'sent' ? (
        <>
          <p className="font-medium">{message.subject}</p>
          <Quote>{message.body}</Quote>
        </>
      ) : (
        <div className="space-y-3">
          <input
            aria-label="Subject"
            value={editing.subject}
            onChange={(e) => setDraft({ ...editing, subject: e.currentTarget.value })}
            className={inputClass}
          />
          <textarea
            aria-label="Message"
            rows={10}
            value={editing.body}
            onChange={(e) => setDraft({ ...editing, body: e.currentTarget.value })}
            className={`${inputClass} font-mono text-xs`}
          />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => send.mutate()} disabled={send.isPending || Boolean(draft)}>
              {send.isPending ? 'Sending…' : 'Send to the vendor'}
            </Button>
            {draft && (
              <>
                <Button variant="secondary" onClick={() => save.mutate()} disabled={save.isPending}>
                  Save changes
                </Button>
                <Button variant="quiet" onClick={() => setDraft(null)}>
                  Discard
                </Button>
              </>
            )}
          </div>
          <p className="text-xs text-ink-2">
            Edits are re-checked before sending: a reviewer may reword anything, but cannot
            send a message promising a payment the decision does not support.
          </p>
        </div>
      )}
    </Panel>
  );
}

/** Earlier runs over the same invoice, for comparing one decision against another. */
function History({ run }) {
  if (run.history.length < 2) return null;
  return (
    <Panel title="Every time this invoice has been decided">
      <ul className="space-y-2">
        {run.history.map((h) => {
          const badge = statusBadge(h.status);
          const current = h.id === run.id;
          return (
            <li key={h.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="num w-10 text-ink-2">run {h.runNumber}</span>
              <Badge info={badge} />
              <span className="text-xs text-ink-2">
                rules {h.rulesVersion ?? '—'} · {formatTime(h.startedAt)}
              </span>
              {current ? (
                <Tag>viewing</Tag>
              ) : (
                <Link to={`/runs/${h.id}`} className="text-ink underline-offset-4 hover:underline">
                  open
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-ink-2">
        The rules are deterministic, so two runs differ only when the evidence did — for
        instance when an earlier approval has since consumed the purchase order.
      </p>
    </Panel>
  );
}

/** What the model was asked, and what it cost. */
function AiCalls({ run }) {
  if (run.aiCalls.length === 0) return null;
  const total = run.aiCalls.reduce((sum, c) => sum + c.latency_ms, 0);
  return (
    <Panel title="Calls to the AI service">
      <ul className="space-y-1.5 text-sm">
        {run.aiCalls.map((call, i) => (
          <li key={`${call.task}-${i}`} className="flex flex-wrap items-center gap-2">
            <Tag tone={call.ok ? 'neutral' : 'bad'}>{call.task}</Tag>
            <span className="text-ink-2">{call.model}</span>
            <span className="num text-xs text-ink-2">
              prompt v{call.prompt_version} · {call.latency_ms} ms · {call.input_tokens}/{call.output_tokens} tokens
            </span>
            {call.error && <span className="text-xs text-bad">{call.error}</span>}
          </li>
        ))}
      </ul>
      <p className="num mt-3 text-xs text-ink-2">
        {run.aiCalls.length} call{run.aiCalls.length === 1 ? '' : 's'}, {total} ms in total. No
        document text is stored in this log.
      </p>
    </Panel>
  );
}

export default function RunDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const run = useQuery({
    queryKey: ['run', id],
    queryFn: () => fetchRun(/** @type {string} */ (id)),
    refetchInterval: ({ state }) => pollMs(/** @type {any} */ (state.data)?.status),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['run', id] });
    qc.invalidateQueries({ queryKey: ['queue'] });
    qc.invalidateQueries({ queryKey: ['stats'] });
    qc.invalidateQueries({ queryKey: ['purchase-orders'] });
  };

  if (run.isPending) return <Loading what="Loading the invoice" />;
  if (run.isError || !run.data) return <ErrorNotice error={run.error} />;

  const data = /** @type {ReviewRun} */ (run.data);

  if (data.status === 'running') {
    const stage = currentStage(data.steps);
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Checking {data.document.filename}</h1>
        <Notice tone="busy">
          Stage {stage.index} of {stage.total}: {stage.label}
        </Notice>
        <Stages run={data} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {data.invoice?.invoiceNumber ?? data.document.filename}
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            {data.vendor?.name ?? 'Vendor not identified'} · {data.invoice?.totalFormatted ?? '—'}
            {data.purchaseOrder.poNumber && ` · against ${data.purchaseOrder.poNumber}`}
          </p>
        </div>
        <Link to="/queue" className="text-sm text-ink-2 underline-offset-4 hover:text-ink hover:underline">
          Back to the queue
        </Link>
      </div>

      <Decision run={data} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Extracted run={data} />
        <div className="space-y-5">
          <Matching run={data} />
          <Actions run={data} invalidate={invalidate} />
        </div>
      </div>

      <Stages run={data} />
      <Message run={data} invalidate={invalidate} />
      <History run={data} />
      <AiCalls run={data} />
    </div>
  );
}
