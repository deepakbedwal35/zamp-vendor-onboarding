import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { api } from '../api.js';
import { canResubmit, currentStage, DOC_LABEL, formatTime, merchantPollMs, resultBadge, STAGES, stateBadge } from '../lib.js';
import { Badge, ErrorNotice, Loading, PageTitle, Panel, ToneIcon } from '../ui.jsx';

/**
 * @typedef {import('../types.js').MerchantRun} MerchantRun
 * @typedef {import('../types.js').MerchantRunSummary} MerchantRunSummary
 * @typedef {import('../types.js').MerchantState} MerchantState
 */

const TONE_TEXT = Object.freeze({ good: 'text-good', warn: 'text-warn', bad: 'text-bad', busy: 'text-busy', neutral: 'text-ink-2' });

/**
 * Each stage as it runs, then every check that did not pass with its reason.
 * @param {{ run: MerchantRun }} props
 */
function MerchantStages({ run: r }) {
  const steps = r.steps ?? [];
  const problems = steps.flatMap((s) => s.problems);
  return (
    <>
      <Panel title="Checks" action={r.state === 'checking' ? <span className="text-sm text-busy">Stage {currentStage(steps).index} of {STAGES.length}</span> : undefined}>
        <ol className="divide-y divide-rule">
          {STAGES.map(([stage, label]) => {
            const s = steps.find((x) => x.stage === stage);
            const info = s ? resultBadge(s.status) : /** @type {const} */ ({ text: 'Waiting', tone: 'neutral' });
            return (
              <li key={stage} className="flex items-center gap-3 py-2.5 text-sm">
                <span className={`flex-1 ${s ? 'font-medium' : 'text-ink-2'}`}>{label}</span>
                {s && s.status !== 'running' && (
                  <span className="hidden text-ink-2 sm:inline">
                    {s.passed} passed{s.problems.length > 0 ? `, ${s.problems.length} not passed` : ''}
                  </span>
                )}
                <span className={`inline-flex w-24 items-center gap-1 font-medium ${TONE_TEXT[info.tone]}`}>
                  <ToneIcon tone={info.tone} />
                  {info.text}
                </span>
              </li>
            );
          })}
        </ol>
      </Panel>

      {problems.length > 0 && (
        <Panel title="What went wrong">
          <ul className="space-y-4">
            {problems.map((p, i) => (
              <li key={i} className="text-sm">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge info={resultBadge(p.result)} />
                  <span className="font-semibold">{p.label}</span>
                </span>
                <p className="mt-1 leading-6 whitespace-pre-wrap">{p.reason}</p>
                {p.action && <p className="mt-1 leading-6 whitespace-pre-wrap text-ink-2">To fix: {p.action}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

export function ApplicationsPage() {
  const runs = useQuery({
    queryKey: ['applications'],
    queryFn: () => /** @type {Promise<{ runs: MerchantRunSummary[] }>} */ (api('/api/applications')).then((r) => r.runs),
    refetchInterval: (q) => (q.state.data?.some((r) => r.state === 'checking') ? 1000 : false),
  });
  if (runs.isPending) return <Loading />;
  if (runs.isError) return <ErrorNotice error={runs.error} />;

  return (
    <div className="max-w-3xl">
      <PageTitle sub="Each submission is checked on its own. The newest is first.">My applications</PageTitle>
      {runs.data.length === 0 ? (
        <Panel>
          <p className="text-sm">
            You have not applied yet.{' '}
            <Link to="/apply" className="font-medium underline underline-offset-4">
              Start an application
            </Link>
          </p>
        </Panel>
      ) : (
        <ul className="divide-y divide-rule rounded-md border border-line bg-surface">
          {runs.data.map((run) => (
            <li key={run.id}>
              <Link to={`/applications/${run.id}`} className="flex flex-col gap-1.5 px-4 py-3 hover:bg-ground sm:flex-row sm:items-center sm:gap-4">
                <span className="num w-28 shrink-0 text-sm font-medium">Submission {run.runNumber}</span>
                <span className="w-36 shrink-0">
                  <Badge info={stateBadge(run.state)} />
                </span>
                <span className="flex-1 text-sm text-ink-2">{run.headline}</span>
                <span className="num text-xs text-ink-2">{formatTime(run.startedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** @type {Record<MerchantState, string>} */
const CARD = {
  checking: 'border-busy/30',
  approved: 'border-good/40',
  confirming: 'border-line',
  action_needed: 'border-warn/40',
  under_review: 'border-line',
  rejected: 'border-bad/40',
};

export function ApplicationPage() {
  const { runId } = useParams();
  const run = useQuery({
    queryKey: ['run', runId],
    queryFn: () => /** @type {Promise<MerchantRun>} */ (api(`/api/runs/${runId}`)),
    refetchInterval: (q) => merchantPollMs(q.state.data?.state),
  });
  if (run.isPending) return <Loading />;
  if (run.isError) return <ErrorNotice error={run.error} />;
  const r = run.data;

  return (
    <div className="max-w-3xl space-y-5">
      <p className="text-sm">
        <Link to="/applications" className="text-ink-2 underline-offset-4 hover:underline">
          My applications
        </Link>
      </p>
      <section aria-live="polite" className={`rounded-md border-2 bg-surface p-5 ${CARD[r.state]}`}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Badge info={stateBadge(r.state)} size="md" />
          <span className="num text-sm text-ink-2">
            Submission {r.runNumber} · sent {formatTime(r.startedAt)}
          </span>
        </div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{r.headline}</h1>
        {r.state === 'checking' && <p className="mt-2 text-sm text-ink-2">This page updates by itself. You can leave it open.</p>}
        {canResubmit(r) && (
          <Link
            to={`/apply?from=${r.id}`}
            className="mt-4 inline-flex min-h-10 items-center rounded-sm bg-ink px-4 text-sm font-medium text-white hover:bg-[#2c3135]"
          >
            Fix and resubmit
          </Link>
        )}
      </section>

      <MerchantStages run={r} />

      {r.actionItems.length > 0 && (
        <Panel title="What to fix">
          <ul className="space-y-2.5">
            {r.actionItems.map((item) => (
              <li key={item.id} className="flex gap-2.5 text-sm">
                <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-[1px] bg-warn" />
                <span className="whitespace-pre-wrap">{item.text}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {r.message && (
        <Panel title="Message from Payvora" action={<span className="num text-xs text-ink-2">{formatTime(r.message.sentAt)}</span>}>
          <h3 className="mb-2 font-semibold whitespace-pre-wrap">{r.message.subject}</h3>
          <p className="text-sm leading-6 whitespace-pre-wrap">{r.message.body}</p>
        </Panel>
      )}

      {r.documents.length > 0 && (
        <Panel title="Your documents">
          <ul className="space-y-2 text-sm">
            {r.documents.map((d) => (
              <li key={d.id}>
                <span className="text-ink-2">{DOC_LABEL[d.docType]}: </span>
                <a href={`/api/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-4">
                  {d.filename}
                </a>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
