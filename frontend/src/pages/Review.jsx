import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { api } from '../api.js';
import { formatTime, percent, statusBadge } from '../lib.js';
import { Badge, ErrorNotice, inputClass, Loading, PageTitle, Panel, Tag } from '../ui.jsx';

/**
 * @typedef {import('../types.js').QueueRun} QueueRun
 * @typedef {import('../types.js').Risk} Risk
 * @typedef {import('../types.js').RunStatus} RunStatus
 * @typedef {import('../types.js').Stats} Stats
 */

function StatsRow() {
  const stats = useQuery({
    queryKey: ['stats'],
    queryFn: () => /** @type {Promise<Stats>} */ (api('/api/review/stats')),
    refetchInterval: 5000,
  });
  if (stats.isError) return <ErrorNotice error={stats.error} />;
  const s = stats.data;
  /** @type {Array<[string, string, string?]>} */
  const items = s
    ? [
        ['Approved', String(s.approved), s.runs > 0 ? `${percent(s.firstTimeRight)} first time right` : undefined],
        ['Pending', String(s.pending)],
        ['Rejected', String(s.rejected)],
        ['Straight-through', String(s.straightThrough), `of ${s.runs} runs`],
        ['Awaiting confirmation', String(s.awaitingConfirmation)],
        ['Queue depth', String(s.queue.queued + s.queue.running), `${s.queue.queued} queued · ${s.queue.running} running · ${s.queue.failed} failed`],
      ]
    : [];
  return (
    <section aria-label="Totals" className="mb-6 grid grid-cols-2 divide-rule rounded-md border border-line bg-surface sm:grid-cols-3 lg:grid-cols-6 lg:divide-x">
      {s ? (
        items.map(([label, value, note]) => (
          <div key={label} className="px-4 py-3">
            <p className="text-xs text-ink-2">{label}</p>
            <p className="num mt-0.5 text-2xl font-semibold">{value}</p>
            {note && <p className="num mt-0.5 text-xs text-ink-2">{note}</p>}
          </div>
        ))
      ) : (
        <p className="col-span-full px-4 py-6 text-sm text-ink-2">Loading totals…</p>
      )}
    </section>
  );
}

/** @param {{ run: Pick<QueueRun, 'aiAssisted' | 'awaitingConfirmation' | 'overridden'> }} props */
function Flags({ run }) {
  return (
    <span className="flex flex-wrap gap-1">
      {run.awaitingConfirmation && <Tag tone="warn">Awaiting confirmation</Tag>}
      {run.aiAssisted && <Tag tone="busy">AI-assisted</Tag>}
      {run.overridden && <Tag>Overridden</Tag>}
    </span>
  );
}

/** @param {{ risk: Risk | null }} props */
export function RiskText({ risk }) {
  if (!risk) return <span className="text-ink-2">-</span>;
  const look = { LOW: 'text-ink-2', MEDIUM: 'text-warn', HIGH: 'text-bad font-semibold' }[risk];
  return <span className={look}>{risk.charAt(0) + risk.slice(1).toLowerCase()} risk</span>;
}

export function ReviewQueuePage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const risk = params.get('risk') ?? '';
  const awaiting = params.get('needs_confirmation') === 'true';

  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (risk) query.set('risk', risk);
  if (awaiting) query.set('needs_confirmation', 'true');
  const qs = query.toString();

  const runs = useQuery({
    queryKey: ['queue', qs],
    queryFn: () => /** @type {Promise<{ runs: QueueRun[] }>} */ (api(`/api/review/runs${qs ? `?${qs}` : ''}`)).then((r) => r.runs),
    refetchInterval: 5000,
  });

  /**
   * @param {string} key
   * @param {string} value
   */
  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  return (
    <div>
      <PageTitle sub="Rules decide the status. You confirm, override and send the merchant's message.">Review queue</PageTitle>
      <StatsRow />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:flex sm:items-end">
        <div>
          <label htmlFor="f-status" className="mb-1 block text-sm font-medium">
            Status
          </label>
          <select id="f-status" value={status} onChange={(e) => setFilter('status', e.target.value)} className={inputClass}>
            <option value="">Any</option>
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="running">Running</option>
            <option value="error">Error</option>
          </select>
        </div>
        <div>
          <label htmlFor="f-risk" className="mb-1 block text-sm font-medium">
            Risk
          </label>
          <select id="f-risk" value={risk} onChange={(e) => setFilter('risk', e.target.value)} className={inputClass}>
            <option value="">Any</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
        </div>
        <label className="col-span-2 flex min-h-10 items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={awaiting} onChange={(e) => setFilter('needs_confirmation', e.target.checked ? 'true' : '')} className="size-4 accent-accent" />
          Awaiting confirmation only
        </label>
      </div>

      {runs.isPending ? (
        <Loading />
      ) : runs.isError ? (
        <ErrorNotice error={runs.error} />
      ) : runs.data.length === 0 ? (
        <Panel>
          <p className="text-sm text-ink-2">No runs match these filters.</p>
        </Panel>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {runs.data.map((r) => (
              <li key={r.id}>
                <Link to={`/review/runs/${r.id}`} className="block rounded-md border border-line bg-surface p-3 hover:bg-ground">
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-medium">{r.merchantName}</span>
                    <Badge info={statusBadge(r.status)} />
                  </span>
                  <span className="num mt-1 flex flex-wrap gap-x-3 text-sm text-ink-2">
                    <span>Run {r.runNumber}</span>
                    <RiskText risk={r.risk} />
                    <span>{formatTime(r.startedAt)}</span>
                  </span>
                  <span className="mt-2 block">
                    <Flags run={r} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-hidden rounded-md border border-line bg-surface md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-2">
                  <th className="px-4 py-2.5 font-medium">Merchant</th>
                  <th className="px-4 py-2.5 text-right font-medium">Run</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Risk</th>
                  <th className="px-4 py-2.5 font-medium">Flags</th>
                  <th className="px-4 py-2.5 text-right font-medium">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {runs.data.map((r) => (
                  <tr key={r.id} className="hover:bg-ground">
                    <td className="px-4 py-2.5">
                      <Link to={`/review/runs/${r.id}`} className="font-medium underline-offset-4 hover:underline">
                        {r.merchantName}
                      </Link>
                    </td>
                    <td className="num px-4 py-2.5 text-right">{r.runNumber}</td>
                    <td className="px-4 py-2.5">
                      <Badge info={statusBadge(r.status)} />
                    </td>
                    <td className="px-4 py-2.5">
                      <RiskText risk={r.risk} />
                    </td>
                    <td className="px-4 py-2.5">
                      <Flags run={r} />
                    </td>
                    <td className="num px-4 py-2.5 text-right text-ink-2">{formatTime(r.startedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export function MerchantHistoryPage() {
  const { id } = useParams();
  const data = useQuery({
    queryKey: ['merchant', id],
    queryFn: () =>
      /** @type {Promise<{ merchant: { legalName: string, tradeName: string | null, state: string }, runs: Array<{ id: string, runNumber: number, status: RunStatus, risk: Risk | null, startedAt: string }> }>} */ (
        api(`/api/review/merchants/${id}`)
      ),
  });
  if (data.isPending) return <Loading />;
  if (data.isError) return <ErrorNotice error={data.error} />;
  const { merchant, runs } = data.data;
  return (
    <div className="max-w-3xl">
      <PageTitle sub={[merchant.tradeName, merchant.state].filter(Boolean).join(' · ')}>{merchant.legalName}</PageTitle>
      <Panel title="Run history">
        <ul className="divide-y divide-rule">
          {runs.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
              <Link to={`/review/runs/${r.id}`} className="num w-16 font-medium underline underline-offset-4">
                Run {r.runNumber}
              </Link>
              <Badge info={statusBadge(r.status)} />
              <RiskText risk={r.risk} />
              <span className="num ml-auto text-xs text-ink-2">{formatTime(r.startedAt)}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
