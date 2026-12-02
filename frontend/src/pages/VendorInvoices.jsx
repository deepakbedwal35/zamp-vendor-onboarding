// The vendor's own view: their invoices, and what they are told about one.
//
// Deliberately narrower than the reviewer's. The server decides what reaches this
// screen — risk levels, fraud signals and candidate PO scores never arrive here at
// all, so there is nothing for the page to leak.
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Badge, Empty, Loading, Notice, Panel, Quote, Tag } from '../components/ui/ui.jsx';
import { fetchMyInvoices } from '../services/invoices.js';
import { fetchRun } from '../services/review.js';
import { formatDate, formatTime, pollMs, resultBadge, stateBadge } from '../utils/lib.js';

/**
 * @typedef {import('../utils/types.js').VendorRun} VendorRun
 */

export function MyInvoicesPage() {
  const invoices = useQuery({
    queryKey: ['my-invoices'],
    queryFn: fetchMyInvoices,
    refetchInterval: 3000,
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My invoices</h1>
        <p className="mt-1 text-sm text-ink-2">Everything you have sent us, and where each one stands.</p>
      </div>

      <Panel>
        {invoices.isPending ? (
          <Loading what="Loading your invoices" />
        ) : invoices.data?.length === 0 ? (
          <Empty>
            Nothing sent yet. <Link to="/send" className="underline">Send an invoice</Link>.
          </Empty>
        ) : (
          <ul className="divide-y divide-rule">
            {invoices.data?.map((invoice) => {
              const badge = stateBadge(invoice.state);
              return (
                <li key={invoice.invoiceId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                  <div className="min-w-48 grow">
                    <Link
                      to={invoice.runId ? `/my-invoices/${invoice.runId}` : '#'}
                      className="font-medium text-ink underline-offset-4 hover:underline"
                    >
                      {invoice.invoiceNumber ?? invoice.filename}
                    </Link>
                    <p className="text-xs text-ink-2">
                      {formatDate(invoice.invoiceDate)} · sent {formatTime(invoice.receivedAt)}
                    </p>
                  </div>
                  <span className="num text-sm font-medium">{invoice.totalFormatted}</span>
                  <Badge info={badge} />
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

export function MyInvoicePage() {
  const { id } = useParams();
  const run = useQuery({
    queryKey: ['run', id],
    queryFn: () => fetchRun(/** @type {string} */ (id)),
    refetchInterval: ({ state }) => pollMs(/** @type {any} */ (state.data)?.state),
  });

  if (run.isPending) return <Loading what="Loading your invoice" />;
  if (run.isError || !run.data) return <Notice tone="bad">That invoice could not be found.</Notice>;

  const data = /** @type {VendorRun} */ (run.data);
  const badge = stateBadge(data.state);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {data.invoice?.invoiceNumber ?? data.document.filename}
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            {formatDate(data.invoice?.invoiceDate)} · {data.invoice?.totalFormatted ?? '—'}
            {data.invoice?.poReference && ` · PO ${data.invoice.poReference}`}
          </p>
        </div>
        <Link to="/my-invoices" className="text-sm text-ink-2 underline-offset-4 hover:text-ink hover:underline">
          All my invoices
        </Link>
      </div>

      <Panel>
        <div className="flex flex-wrap items-center gap-2">
          <Badge info={badge} size="md" />
        </div>
        <p className="mt-3">{data.headline}</p>

        {data.actionItems.length > 0 && (
          <div className="mt-4">
            <p className="text-sm font-medium">What we need from you</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-sm text-ink-2">
              {data.actionItems.map((item) => (
                <li key={item.id}>{item.text}</li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-ink-2">
              Send a corrected invoice from the Send page once these are sorted.
            </p>
          </div>
        )}
      </Panel>

      {data.message && (
        <Panel title="Message from accounts payable" action={<Tag>{formatTime(data.message.sentAt)}</Tag>}>
          <p className="font-medium">{data.message.subject}</p>
          <Quote>{data.message.body}</Quote>
        </Panel>
      )}

      <Panel title="What we checked">
        <p className="mb-3 text-sm text-ink-2">
          Every stage your invoice went through. Anything that needs fixing is listed with the
          reason.
        </p>
        <ol className="space-y-2">
          {data.steps.map((step) => {
            const stepBadge = resultBadge(step.status);
            return (
              <li key={step.stage} className="border-b border-rule pb-2 last:border-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge info={stepBadge} />
                  <span className="text-sm font-medium">{step.label}</span>
                  {step.passed > 0 && (
                    <span className="text-xs text-ink-2">{step.passed} passed</span>
                  )}
                </div>
                {step.problems.map((problem) => (
                  <div key={problem.label} className="mt-1.5 pl-1 text-sm">
                    <p className="font-medium">{problem.label}</p>
                    <p className="text-ink-2">{problem.reason}</p>
                    {problem.action && <p className="mt-0.5 text-ink-2">{problem.action}</p>}
                  </div>
                ))}
              </li>
            );
          })}
        </ol>
      </Panel>
    </div>
  );
}
