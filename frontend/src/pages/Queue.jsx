// The AP work queue, and the numbers above it.
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Badge, Empty, Loading, Panel, Stat, Tag } from '../components/ui/ui.jsx';
import { fetchQueue, fetchReviewStats } from '../services/review.js';
import { formatDate, formatTime, percent, riskBadge, statusBadge } from '../utils/lib.js';

/**
 * @typedef {import('../utils/types.js').QueueInvoice} QueueInvoice
 */

/** @type {Array<[string, string]>} */
const FILTERS = [
  ['', 'All'],
  ['status=HOLD', 'On hold'],
  ['needs_confirmation=true', 'Waiting for me'],
  ['status=REJECTED', 'Rejected'],
  ['status=APPROVED', 'Approved'],
  ['risk=HIGH', 'High risk'],
];

function Numbers() {
  const stats = useQuery({ queryKey: ['stats'], queryFn: fetchReviewStats, refetchInterval: 5000 });
  const s = stats.data;
  if (!s) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Stat label="Decided" value={s.runs} hint={`${s.invoices} invoices received`} />
      <Stat
        label="Straight through"
        value={percent(s.straightThroughRate)}
        hint={`${s.straightThrough} approved with nobody needed`}
      />
      <Stat
        label="Waiting for a person"
        value={s.awaitingConfirmation + s.held}
        hint={`${s.held} on hold, ${s.awaitingConfirmation} to confirm`}
      />
      <Stat
        label="Stopped"
        value={s.rejected}
        hint={`${s.fraudSignals} with a fraud signal, ${s.quarantined} quarantined`}
      />
      {s.queue.queued + s.queue.running > 0 && (
        <div className="sm:col-span-2 lg:col-span-4">
          <Tag tone="busy">
            Queue: {s.queue.queued} waiting, {s.queue.running} being checked
          </Tag>
        </div>
      )}
    </div>
  );
}

/** @param {{ invoice: QueueInvoice }} props */
function QueueRow({ invoice }) {
  const status = statusBadge(invoice.status);
  const risk = riskBadge(invoice.risk);
  return (
    <tr className="border-b border-rule last:border-0 hover:bg-sunk">
      <td className="px-3 py-2.5">
        <Link
          to={invoice.runId ? `/runs/${invoice.runId}` : '#'}
          className="font-medium text-ink underline-offset-4 hover:underline"
        >
          {invoice.invoiceNumber ?? invoice.filename}
        </Link>
        <p className="text-xs text-ink-2">{formatDate(invoice.invoiceDate)}</p>
      </td>
      <td className="px-3 py-2.5 text-sm">{invoice.vendorName ?? <span className="text-ink-2">not identified</span>}</td>
      <td className="num px-3 py-2.5 text-right text-sm font-medium whitespace-nowrap">{invoice.totalFormatted}</td>
      <td className="px-3 py-2.5 text-sm whitespace-nowrap">
        {invoice.poNumber ?? <span className="text-ink-2">—</span>}
      </td>
      <td className="px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge info={status} />
          {invoice.awaitingConfirmation && <Tag tone="warn">confirm</Tag>}
          {invoice.overridden && <Tag>overruled</Tag>}
          {invoice.quarantined && <Tag tone="bad">quarantined</Tag>}
          {invoice.isScanned && <Tag>scan</Tag>}
        </div>
      </td>
      <td className="px-3 py-2.5">{risk && <Badge info={risk} />}</td>
      <td className="px-3 py-2.5 text-xs whitespace-nowrap text-ink-2">{formatTime(invoice.receivedAt)}</td>
    </tr>
  );
}

export default function Queue() {
  const [params, setParams] = useSearchParams();
  const qs = params.toString();
  const queue = useQuery({
    queryKey: ['queue', qs],
    queryFn: () => fetchQueue(qs),
    refetchInterval: 2000,
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Invoice queue</h1>
        <p className="mt-1 text-sm text-ink-2">
          Every invoice received, with the decision the rules reached. Open one to see how.
        </p>
      </div>

      <Numbers />

      <nav aria-label="Filter" className="flex flex-wrap gap-2">
        {FILTERS.map(([value, label]) => {
          const active = qs === value;
          return (
            <button
              key={label}
              type="button"
              onClick={() => setParams(new URLSearchParams(value))}
              aria-pressed={active}
              className={`rounded-sm border px-3 py-1.5 text-sm ${
                active ? 'border-accent bg-accent text-accent-ink' : 'border-control text-ink-2 hover:bg-sunk hover:text-ink'
              }`}
            >
              {label}
            </button>
          );
        })}
      </nav>

      <Panel>
        {queue.isPending ? (
          <Loading what="Loading the queue" />
        ) : queue.data?.length === 0 ? (
          <Empty>
            Nothing here yet. Send an invoice from <Link to="/send" className="underline">Add invoices</Link>.
          </Empty>
        ) : (
          <div className="-m-4 overflow-x-auto">
            <table className="w-full min-w-3xl text-left">
              <thead className="border-b border-line text-xs tracking-wide text-ink-2 uppercase">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Invoice</th>
                  <th scope="col" className="px-3 py-2 font-medium">Vendor</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>
                  <th scope="col" className="px-3 py-2 font-medium">PO</th>
                  <th scope="col" className="px-3 py-2 font-medium">Decision</th>
                  <th scope="col" className="px-3 py-2 font-medium">Risk</th>
                  <th scope="col" className="px-3 py-2 font-medium">Received</th>
                </tr>
              </thead>
              <tbody>
                {queue.data?.map((invoice) => (
                  <QueueRow key={invoice.invoiceId} invoice={invoice} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
