// The two reference registers the matcher reads: the approved-vendor master and the
// purchase orders. Read-only, and shown because a match cannot be judged without them.
import { useQuery } from '@tanstack/react-query';
import { Badge, Empty, Loading, Panel, Tag } from '../components/ui/ui.jsx';
import { fetchPurchaseOrders, fetchVendors } from '../services/admin.js';
import { formatDate } from '../utils/lib.js';

/** @type {Record<string, { text: string, tone: any }>} */
const PO_STATUS = {
  open: { text: 'Open', tone: 'good' },
  closed: { text: 'Fully invoiced', tone: 'neutral' },
  cancelled: { text: 'Cancelled', tone: 'bad' },
};

function Vendors() {
  const vendors = useQuery({ queryKey: ['vendors'], queryFn: fetchVendors });
  return (
    <Panel title="Approved vendors">
      {vendors.isPending ? (
        <Loading />
      ) : vendors.data?.length === 0 ? (
        <Empty>No vendors on file.</Empty>
      ) : (
        <ul className="divide-y divide-rule">
          {vendors.data?.map((vendor) => (
            <li key={vendor.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{vendor.name}</span>
                {vendor.approved ? <Tag tone="good">approved</Tag> : <Tag tone="bad">not approved</Tag>}
              </div>
              <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-0.5 text-xs text-ink-2">
                {vendor.taxId && (
                  <div>
                    <dt className="inline">Tax id: </dt>
                    <dd className="num inline">{vendor.taxId}</dd>
                  </div>
                )}
                {vendor.bankAccountLast4 && (
                  <div>
                    <dt className="inline">Account ending: </dt>
                    <dd className="num inline">{vendor.bankAccountLast4}</dd>
                  </div>
                )}
                {vendor.alsoKnownAs.length > 0 && (
                  <div>
                    <dt className="inline">Also invoices as: </dt>
                    <dd className="inline">{vendor.alsoKnownAs.join(', ')}</dd>
                  </div>
                )}
              </dl>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-ink-2">
        Only the last four digits of an account are held: enough to compare against an
        invoice, not enough to be worth stealing. The names under "also invoices as" are what
        let a legitimate variant be settled in code rather than costing an AI call.
      </p>
    </Panel>
  );
}

function PurchaseOrders() {
  const pos = useQuery({ queryKey: ['purchase-orders'], queryFn: fetchPurchaseOrders, refetchInterval: 5000 });
  return (
    <Panel title="Purchase orders">
      {pos.isPending ? (
        <Loading />
      ) : pos.data?.length === 0 ? (
        <Empty>No purchase orders on file.</Empty>
      ) : (
        <div className="-m-4 overflow-x-auto">
          <table className="w-full min-w-3xl text-left text-sm">
            <thead className="border-b border-line text-xs tracking-wide text-ink-2 uppercase">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">PO</th>
                <th scope="col" className="px-3 py-2 font-medium">Vendor</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Approved</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Invoiced</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Remaining</th>
                <th scope="col" className="px-3 py-2 font-medium">State</th>
              </tr>
            </thead>
            <tbody>
              {pos.data?.map((po) => (
                <tr key={po.id} className="border-b border-rule last:border-0">
                  <td className="px-3 py-2.5">
                    <span className="font-medium">{po.poNumber}</span>
                    <p className="text-xs text-ink-2">{formatDate(po.issuedAt)}</p>
                  </td>
                  <td className="px-3 py-2.5">{po.vendorName}</td>
                  <td className="num px-3 py-2.5 text-right whitespace-nowrap">{po.amountFormatted}</td>
                  <td className="num px-3 py-2.5 text-right whitespace-nowrap">{po.invoicedFormatted}</td>
                  <td className="num px-3 py-2.5 text-right font-medium whitespace-nowrap">{po.balanceFormatted}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge info={PO_STATUS[po.status]} />
                      {po.allowPartial && <Tag>part invoicing</Tag>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-ink-2">
        An invoice is compared against what remains, not the approved total, which is what
        makes a purchase order invoiced in stages work. Remaining only moves when a decision
        is final — a held invoice never ties up budget.
      </p>
    </Panel>
  );
}

export default function Registers() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Vendors and purchase orders</h1>
        <p className="mt-1 text-sm text-ink-2">
          The procurement side of the match. Every invoice is judged against these.
        </p>
      </div>
      <PurchaseOrders />
      <Vendors />
    </div>
  );
}
