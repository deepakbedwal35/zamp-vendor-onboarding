import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiError } from '../api.js';
import { canConfirm, canOverride, checkCounts, currentStage, DOC_LABEL, duration, formatTime, resultBadge, STAGES, statusBadge } from '../lib.js';
import { Badge, Button, ErrorNotice, Field, inputClass, Loading, Notice, Panel, Tag, ToneIcon } from '../ui.jsx';
import { RiskText } from './Review.jsx';

/**
 * @typedef {import('react').FormEvent} FormEvent
 * @typedef {import('../types.js').Check} Check
 * @typedef {import('../types.js').ReviewDocument} ReviewDocument
 * @typedef {import('../types.js').ReviewMessage} ReviewMessage
 * @typedef {import('../types.js').ReviewRun} ReviewRun
 * @typedef {import('../types.js').Status} Status
 * @typedef {import('../types.js').Step} Step
 */

const CONFIDENCE_FLOOR = 0.7; // spec §11: extracted fields below this need a clearer copy
const NAME_MATCH_THRESHOLD = 0.8; // spec §11: a name match needs this confidence

/**
 * The current time, ticking every second while `live`, so running stages count up.
 * @param {boolean} live
 * @returns {number}
 */
function useNow(live) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [live]);
  return now;
}

export default function ReviewRunPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const key = ['review-run', id];
  const run = useQuery({
    queryKey: key,
    queryFn: () => /** @type {Promise<ReviewRun>} */ (api(`/api/runs/${id}`)),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 1000 : false),
  });
  /** @param {ReviewRun} data */
  const onUpdated = (data) => {
    qc.setQueryData(key, data);
    qc.invalidateQueries({ queryKey: ['queue'] });
    qc.invalidateQueries({ queryKey: ['stats'] });
  };

  if (run.isPending) return <Loading />;
  if (run.isError) return <ErrorNotice error={run.error} />;
  const r = run.data;

  return (
    <div className="space-y-6">
      <RunHeader run={r} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-6">
          <Stages steps={r.steps} running={r.status === 'running'} />
          <Documents docs={r.documents} />
          {r.message && <MessageEditor key={`${r.message.id}:${r.message.status}`} message={r.message} onUpdated={onUpdated} />}
        </div>
        <div className="space-y-6">
          <Result run={r} />
          <MerchantTodo run={r} />
          <Decision run={r} onUpdated={onUpdated} />
          <History run={r} />
          <AiCalls calls={r.aiCalls} />
        </div>
      </div>
    </div>
  );
}

/** @param {{ run: ReviewRun }} props */
function RunHeader({ run: r }) {
  return (
    <header className="border-b border-line pb-5">
      <p className="mb-3 text-sm">
        <Link to="/review" className="text-ink-2 underline-offset-4 hover:underline">
          Review queue
        </Link>
      </p>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{r.merchant.legalName}</h1>
      <p className="mt-1 text-sm text-ink-2 sm:text-base">
        {[r.merchant.tradeName, r.merchant.state, `Run ${r.runNumber}`, `started ${formatTime(r.startedAt)}`].filter(Boolean).join(', ')}.{' '}
        <Link to={`/review/merchants/${r.merchant.id}`} className="font-medium text-ink underline underline-offset-4">
          Merchant history
        </Link>
      </p>
      {(r.aiAssisted || r.hasFraudSignal || canConfirm(r) || r.confirmedAt) && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {r.hasFraudSignal && <Tag tone="bad">Fraud signal</Tag>}
          {r.aiAssisted && <Tag tone="busy">AI-assisted</Tag>}
          {canConfirm(r) && <Tag tone="warn">Awaiting confirmation</Tag>}
          {r.confirmedAt && <Tag tone="good">Confirmed {formatTime(r.confirmedAt)}</Tag>}
        </div>
      )}
    </header>
  );
}

const RESULT_TEXT = Object.freeze({ good: 'text-good', warn: 'text-warn', bad: 'text-bad', busy: 'text-busy', neutral: 'text-ink-2' });

/** @param {{ status: Step['status'] | 'waiting' }} props */
function ResultWord({ status }) {
  const info = status === 'waiting' ? /** @type {const} */ ({ text: 'Waiting', tone: 'neutral' }) : resultBadge(status);
  return (
    <span className={`inline-flex items-center gap-1 font-medium ${RESULT_TEXT[info.tone]}`}>
      <ToneIcon tone={info.tone} />
      {info.text}
    </span>
  );
}

/** @param {{ steps: Step[], running: boolean }} props */
function Stages({ steps, running }) {
  const now = useNow(running);
  return (
    <section aria-labelledby="stages-h">
      <h2 id="stages-h" className="mb-3 text-lg font-semibold">
        Stages
      </h2>
      <ol aria-live="polite" className="divide-y divide-rule rounded-md border border-line bg-surface">
        {STAGES.map(([stage, label]) => {
          const step = steps.find((s) => s.stage === stage);
          /** @param {boolean} open */
          const row = (open) => (
            <>
              <span aria-hidden="true" className={`w-4 shrink-0 text-ink-2 transition-transform ${open ? 'group-open:rotate-90' : 'invisible'}`}>
                <svg viewBox="0 0 16 16" className="size-4">
                  <path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span className={`min-w-0 flex-1 ${step ? 'font-medium' : 'text-ink-2'}`}>{label}</span>
              {step && step.checks.length > 0 && <span className="hidden text-sm text-ink-2 sm:inline">{checkCounts(step.checks.map((c) => c.result))}</span>}
              <span className="w-24 text-sm">
                <ResultWord status={step?.status ?? 'waiting'} />
              </span>
              <span className="num w-14 text-right text-sm text-ink-2">{step ? duration(step.startedAt, step.finishedAt, now) : ''}</span>
            </>
          );
          return (
            <li key={stage}>
              {step && step.checks.length > 0 ? (
                <details className="group" open={step.status === 'fail' || step.status === 'warn' || undefined}>
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 hover:bg-ground [&::-webkit-details-marker]:hidden">{row(true)}</summary>
                  <ul className="divide-y divide-rule border-t border-rule">
                    {step.checks.map((c) => (
                      <CheckRow key={c.id} check={c} />
                    ))}
                  </ul>
                </details>
              ) : (
                <div className="flex items-center gap-3 px-4 py-3.5">{row(false)}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** @type {Record<string, string>} */
const EVIDENCE_LABEL = {
  legalName: 'Legal name on the form',
  tradeName: 'Trade name on the form',
  holderOnForm: 'Bank account holder on the form',
  holderOnDocument: 'Account holder on the document',
  nameOnForm: 'Name on the form',
  nameOnDocument: 'Name on the document',
  comparedWith: 'Compared with',
};
/** @type {Record<string, string>} */
const VERDICT_TEXT = {
  same_entity: 'The same business',
  different_entity: 'Different businesses',
  individual_person: 'A private individual',
  unsure: 'Unsure',
};
const AI_KEYS = ['aiVerdict', 'aiConfidence', 'aiReasoning'];

/** @param {string} key */
const humanize = (key) => EVIDENCE_LABEL[key] ?? key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace(/ ([A-Z])/g, (_, c) => ` ${c.toLowerCase()}`);
/** @param {unknown} v */
const show = (v) => (v === null || v === undefined || v === '' ? '-' : typeof v === 'string' ? v : Array.isArray(v) ? v.join(', ') : JSON.stringify(v));

/** @param {{ check: Check }} props */
function CheckRow({ check: c }) {
  const evidence = Object.entries(c.evidence ?? {});
  const isAi = typeof c.evidence?.aiVerdict === 'string';
  const facts = evidence.filter(([k]) => !AI_KEYS.includes(k));
  return (
    <li className="grid gap-x-4 gap-y-1 px-4 py-4 text-sm sm:grid-cols-[6rem_minmax(0,1fr)] sm:pl-11">
      <span className="text-sm">
        <ResultWord status={c.result} />
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{c.label}</span>
          {c.fraudSignal && <Tag tone="bad">Fraud signal</Tag>}
          {c.aiAssisted && <Tag tone="busy">AI-assisted</Tag>}
        </div>
        <p className="mt-1 leading-6 whitespace-pre-wrap">{c.reason}</p>

        {isAi ? (
          <div className="mt-3 rounded-md bg-ground p-4">
            <h4 className="mb-2 text-sm font-medium text-ink-2">AI judgment</h4>
            <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
              {facts.map(([k, v]) => (
                <Fact key={k} label={humanize(k)} value={show(v)} />
              ))}
              <Fact label="Verdict" value={VERDICT_TEXT[String(c.evidence?.aiVerdict)] ?? show(c.evidence?.aiVerdict)} strong />
              <dt className="text-ink-2">Confidence</dt>
              <dd>
                <ConfidenceBar value={Number(c.evidence?.aiConfidence ?? 0)} needed={NAME_MATCH_THRESHOLD} />
              </dd>
            </dl>
            {typeof c.evidence?.aiReasoning === 'string' && (
              <>
                <h4 className="mt-4 mb-1 text-sm font-medium text-ink-2">Reasoning</h4>
                <p className="leading-6 whitespace-pre-wrap">{c.evidence.aiReasoning}</p>
              </>
            )}
          </div>
        ) : (
          facts.length > 0 && (
            <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
              {facts.map(([k, v]) => (
                <Fact key={k} label={humanize(k)} value={show(v)} />
              ))}
            </dl>
          )
        )}
      </div>
    </li>
  );
}

/** @param {{ label: string, value: string, strong?: boolean }} props */
function Fact({ label, value, strong }) {
  return (
    <>
      <dt className="text-ink-2">{label}</dt>
      <dd className={`break-words whitespace-pre-wrap ${strong ? 'font-semibold' : ''}`}>{value}</dd>
    </>
  );
}

/** @param {{ value: number, needed: number }} props */
function ConfidenceBar({ value, needed }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <span className="flex items-center gap-3">
      <span className="num w-10 font-semibold">{pct}%</span>
      <span className="relative h-1.5 w-full max-w-52 rounded-sm bg-line" role="img" aria-label={`${pct}% confident, ${Math.round(needed * 100)}% needed`}>
        <span className={`absolute inset-y-0 left-0 rounded-sm ${value >= needed ? 'bg-ink' : 'bg-warn'}`} style={{ width: `${pct}%` }} />
        <span className="absolute -top-1 -bottom-1 w-0.5 bg-ink-2" style={{ left: `${needed * 100}%` }} />
      </span>
      <span className="num text-xs whitespace-nowrap text-ink-2">{Math.round(needed * 100)}% needed</span>
    </span>
  );
}

/** @param {{ run: ReviewRun }} props */
function Result({ run: r }) {
  const problems = r.steps.flatMap((s) => s.checks).filter((c) => c.result !== 'pass');
  const overridden = r.effectiveStatus !== r.status;
  return (
    <section aria-labelledby="result-h" aria-live="polite">
      <h2 id="result-h" className="mb-3 text-lg font-semibold">
        Result
      </h2>
      <div className="rounded-md border border-line bg-surface p-5">
        {r.status === 'running' ? (
          <>
            <Badge info={statusBadge('running')} size="md" />
            <p className="mt-3">
              Checking stage {currentStage(r.steps).index} of {STAGES.length}: {currentStage(r.steps).label}.
            </p>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge info={statusBadge(r.status)} size="md" />
              {overridden && (
                <>
                  <span className="text-sm text-ink-2">overridden to</span>
                  <Badge info={statusBadge(r.effectiveStatus)} size="md" />
                </>
              )}
              <span className="text-sm">
                <RiskText risk={r.risk} />
              </span>
            </div>
            {r.status === 'error' && (
              <div className="mt-3">
                <Notice tone="bad" title="The checks failed three times.">
                  Nothing was decided. Please review this application by hand and override the status.
                </Notice>
              </div>
            )}
            {r.summary && <p className="mt-3 leading-6 whitespace-pre-wrap">{r.summary}</p>}
            {problems.length > 0 && (
              <div className="mt-4 border-t border-rule pt-4">
                <h3 className="mb-2 text-sm font-semibold">What went wrong</h3>
                <ul className="space-y-3">
                  {problems.map((c) => (
                    <li key={c.id} className="text-sm">
                      <span className="flex flex-wrap items-center gap-2">
                        <ResultWord status={c.result} />
                        <span className="font-medium">{c.label}</span>
                        {c.fraudSignal && <Tag tone="bad">Fraud signal</Tag>}
                      </span>
                      <span className="mt-0.5 block leading-6 whitespace-pre-wrap text-ink-2">{c.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/** @param {{ run: ReviewRun }} props */
function MerchantTodo({ run: r }) {
  if (r.actionItems.length === 0) return null;
  const labels = new Map(r.steps.flatMap((s) => s.checks).map((c) => [c.id, c.label]));
  return (
    <section aria-labelledby="todo-h">
      <h2 id="todo-h" className="mb-3 text-lg font-semibold">
        What the merchant must do
      </h2>
      <ol className="list-decimal space-y-3 rounded-md border border-line bg-surface py-4 pr-5 pl-10 text-sm marker:text-ink-2">
        {r.actionItems.map((item) => (
          <li key={item.id} className="pl-1">
            <span className="leading-6 whitespace-pre-wrap">{item.text}</span>
            {labels.get(item.id) && <span className="mt-0.5 block text-xs text-ink-2">Raised by: {labels.get(item.id)}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** @param {{ docs: ReviewDocument[] }} props */
function Documents({ docs }) {
  if (docs.length === 0) return null;
  return (
    <Panel title="Documents">
      <div className="space-y-5">
        {docs.map((d) => {
          const fields = Object.entries(d.extracted?.fields ?? {});
          return (
            <div key={d.id}>
              <p className="text-sm">
                <span className="font-medium">{DOC_LABEL[d.docType]}</span>
                <span className="text-ink-2"> · </span>
                <a href={`/api/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                  {d.filename}
                </a>
                {d.isScanned && <span className="text-ink-2"> · scanned, no text to read</span>}
              </p>
              {d.hiddenTextFound && (
                <div className="mt-2">
                  <Notice tone="bad" title="Hidden text found in this PDF">
                    {(d.extracted?.hiddenText.reasons.length ?? 0) > 0 && <p>Why: {d.extracted?.hiddenText.reasons.join(', ')}</p>}
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">
                      {d.extracted?.hiddenText.snippets.map((s, i) => (
                        <li key={i} className="whitespace-pre-wrap">
                          “{s}”
                        </li>
                      ))}
                    </ul>
                  </Notice>
                </div>
              )}
              {fields.length > 0 && (
                <table className="mt-2 w-full text-sm">
                  <caption className="sr-only">Fields the AI read from the {DOC_LABEL[d.docType]}</caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-ink-2">
                      <th className="py-1.5 pr-3 font-medium">Field (read by AI)</th>
                      <th className="py-1.5 pr-3 font-medium">Value</th>
                      <th className="py-1.5 text-right font-medium">Confidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {fields.map(([name, f]) => (
                      <tr key={name}>
                        <td className="py-1.5 pr-3 text-ink-2">{name}</td>
                        <td className="py-1.5 pr-3 break-all">{f.value ?? <span className="text-ink-2">Not found</span>}</td>
                        <td className={`num py-1.5 text-right ${f.confidence < CONFIDENCE_FLOOR ? 'font-medium text-warn' : ''}`}>
                          {f.confidence.toFixed(2)}
                          {f.confidence < CONFIDENCE_FLOOR && <span className="block text-xs">Low</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/** @param {{ run: ReviewRun, onUpdated: (d: ReviewRun) => void }} props */
function Decision({ run: r, onUpdated }) {
  /** @type {[Status, import('react').Dispatch<import('react').SetStateAction<Status>>]} */
  const [status, setStatus] = useState(/** @type {Status} */ ('APPROVED'));
  const [reason, setReason] = useState('');
  const confirm = useMutation({
    mutationFn: () => /** @type {Promise<ReviewRun>} */ (api(`/api/runs/${r.id}/confirm`, { method: 'POST' })),
    onSuccess: onUpdated,
  });
  const override = useMutation({
    mutationFn: () => /** @type {Promise<ReviewRun>} */ (api(`/api/runs/${r.id}/override`, { method: 'POST', json: { status, reason } })),
    onSuccess: (d) => {
      setReason('');
      onUpdated(d);
    },
  });
  const tooShort = reason.trim().length < 10;

  /** @param {FormEvent} e */
  function onOverride(e) {
    e.preventDefault();
    if (!tooShort && window.confirm(`Override this run to ${statusBadge(status).text}?`)) override.mutate();
  }

  return (
    <Panel title="Decision">
      <div className="space-y-4">
        {canConfirm(r) && (
          <div className="space-y-2">
            <p className="text-sm">
              The rules decided <strong>{statusBadge(r.status).text.toLowerCase()}</strong>. A person must confirm before the merchant sees it.
            </p>
            <ErrorNotice error={confirm.error} />
            <Button onClick={() => confirm.mutate()} disabled={confirm.isPending} className="w-full">
              {confirm.isPending ? 'Confirming…' : `Confirm ${statusBadge(r.status).text.toLowerCase()}`}
            </Button>
          </div>
        )}
        {r.override ? (
          <div className="text-sm">
            <p className="font-medium">Overridden to {statusBadge(r.override.status).text.toLowerCase()}</p>
            <p className="mt-1 text-ink-2 whitespace-pre-wrap">Reason: {r.override.reason}</p>
          </div>
        ) : canOverride(r) ? (
          <form onSubmit={onOverride} className="space-y-3" noValidate>
            <h3 className="text-sm font-semibold">Override</h3>
            <Field id="ov-status" label="New status">
              <select id="ov-status" value={status} onChange={(e) => setStatus(/** @type {Status} */ (e.target.value))} className={inputClass}>
                <option value="APPROVED">Approved</option>
                <option value="PENDING">Pending</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </Field>
            <Field id="ov-reason" label="Reason" hint="At least 10 characters. Kept in the audit log." error={override.error instanceof ApiError && override.error.status === 400 ? override.error.message : undefined}>
              <textarea id="ov-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
            </Field>
            {!(override.error instanceof ApiError && override.error.status === 400) && <ErrorNotice error={override.error} />}
            <Button type="submit" variant="secondary" disabled={tooShort || override.isPending} className="w-full">
              {override.isPending ? 'Saving…' : 'Override status'}
            </Button>
          </form>
        ) : (
          <p className="text-sm text-ink-2">You can override once the checks finish.</p>
        )}
      </div>
    </Panel>
  );
}

/**
 * @param {unknown} p
 * @returns {string}
 */
const problemText = (p) =>
  typeof p === 'string' ? p : typeof /** @type {{ message?: unknown } | null} */ (p)?.message === 'string' ? /** @type {{ message: string }} */ (p).message : JSON.stringify(p);

/** @param {{ message: ReviewMessage, onUpdated: (d: ReviewRun) => void }} props */
function MessageEditor({ message: m, onUpdated }) {
  const [subject, setSubject] = useState(m.subject);
  const [body, setBody] = useState(m.body);
  const dirty = subject !== m.subject || body !== m.body;
  const save = useMutation({
    mutationFn: () => /** @type {Promise<ReviewRun>} */ (api(`/api/messages/${m.id}`, { method: 'PUT', json: { subject, body } })),
    onSuccess: onUpdated,
  });
  const send = useMutation({
    mutationFn: async () => {
      if (dirty) await api(`/api/messages/${m.id}`, { method: 'PUT', json: { subject, body } });
      return /** @type {Promise<ReviewRun>} */ (api(`/api/messages/${m.id}/send`, { method: 'POST' }));
    },
    onSuccess: onUpdated,
  });
  const problems = send.error instanceof ApiError && send.error.status === 422 && Array.isArray(send.error.details) ? send.error.details.map(problemText) : [];
  const source = m.source === 'ai' ? 'Drafted by AI' : 'Standard template';

  if (m.status === 'sent') {
    return (
      <Panel title="Message to merchant" action={<span className="text-xs text-ink-2">Sent {formatTime(m.sentAt)}</span>}>
        <h3 className="mb-2 font-semibold whitespace-pre-wrap">{m.subject}</h3>
        <p className="text-sm leading-6 whitespace-pre-wrap">{m.body}</p>
        <p className="mt-3 text-xs text-ink-2">{source}</p>
      </Panel>
    );
  }

  return (
    <Panel title="Message to merchant" action={<Tag tone={m.source === 'ai' ? 'busy' : 'neutral'}>{source}</Tag>}>
      <div className="space-y-3">
        {m.notes.length > 0 && (
          <Notice tone="neutral" title="Notes">
            <ul className="list-disc pl-5">
              {m.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </Notice>
        )}
        <Field id="msg-subject" label="Subject">
          <input id="msg-subject" value={subject} onChange={(e) => setSubject(e.target.value)} className={inputClass} />
        </Field>
        <Field id="msg-body" label="Body" hint={`${body.trim().length} characters. Checked again when you send.`}>
          <textarea id="msg-body" rows={10} value={body} onChange={(e) => setBody(e.target.value)} className={`${inputClass} leading-6`} />
        </Field>
        {problems.length > 0 ? (
          <Notice tone="bad" title="The message was not sent. Please fix:">
            <ul className="list-disc pl-5">
              {problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </Notice>
        ) : (
          <ErrorNotice error={send.error ?? save.error} />
        )}
        {save.isSuccess && !dirty && <p className="text-sm text-good">Draft saved.</p>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => send.mutate()} disabled={send.isPending || save.isPending}>
            {send.isPending ? 'Sending…' : 'Send to merchant'}
          </Button>
          <Button variant="secondary" onClick={() => save.mutate()} disabled={!dirty || save.isPending || send.isPending}>
            {save.isPending ? 'Saving…' : 'Save draft'}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/** @param {{ run: ReviewRun }} props */
function History({ run: r }) {
  if (r.history.length <= 1) return null;
  return (
    <Panel title="This merchant's runs">
      <ul className="divide-y divide-rule text-sm">
        {r.history.map((h) => (
          <li key={h.id} className="flex items-center gap-3 py-2">
            {h.id === r.id ? (
              <span className="num w-14 font-medium">Run {h.runNumber}</span>
            ) : (
              <Link to={`/review/runs/${h.id}`} className="num w-14 font-medium underline underline-offset-4">
                Run {h.runNumber}
              </Link>
            )}
            <Badge info={statusBadge(h.status)} />
            <span className="num ml-auto text-xs text-ink-2">{formatTime(h.startedAt)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** @param {{ calls: ReviewRun['aiCalls'] }} props */
function AiCalls({ calls }) {
  return (
    <Panel title="AI calls">
      {calls.length === 0 ? (
        <p className="text-sm text-ink-2">No AI calls in this run.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-2">
              <th className="py-1.5 pr-2 font-medium">Task</th>
              <th className="py-1.5 pr-2 font-medium">Model</th>
              <th className="py-1.5 pr-2 text-right font-medium">Time</th>
              <th className="py-1.5 text-right font-medium">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {calls.map((c, i) => (
              <tr key={i}>
                <td className="py-1.5 pr-2">{c.task}</td>
                <td className="py-1.5 pr-2 break-all text-ink-2">{c.model}</td>
                <td className="num py-1.5 pr-2 text-right">{c.latency_ms} ms</td>
                <td className="py-1.5 text-right">
                  <Badge info={c.ok ? { text: 'OK', tone: 'good' } : { text: 'Failed', tone: 'bad' }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
