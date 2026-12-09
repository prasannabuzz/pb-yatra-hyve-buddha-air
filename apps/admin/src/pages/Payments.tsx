import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, CreditCard, Undo2, XCircle } from 'lucide-react';
import { dt, get, npr } from '../api';
import { Btn, DataTable, Drawer, ErrorNote, KV, Loading, PageHeader, Pagination, Panel, SearchBox, SelectSm, StatCard, Status, Tabs } from '../ui';

interface PaymentRow {
  payment: { id: string; gateway: string; merchantReference: string; gatewayReference: string | null; status: string; amount: number; currency?: string; verifiedAmount: number | null; failureReason: string | null; createdAt: string; verifiedAt: string | null };
  reference: string;
  customer?: string;
  refund?: { status: string; amount: number } | null;
}

const GW: Record<string, { bg: string; fg: string; name: string }> = {
  esewa: { bg: '#E9F7EC', fg: '#2E8B3A', name: 'eSewa' },
  khalti: { bg: '#F1ECFA', fg: '#5C2D91', name: 'Khalti' },
  connectips: { bg: '#E8F0FB', fg: '#1C4E9A', name: 'ConnectIPS' },
  stripe: { bg: '#F1F0FF', fg: '#635BFF', name: 'Stripe' },
  paypal: { bg: '#EEF4FB', fg: '#003087', name: 'PayPal' },
  bankcard: { bg: '#F1F5F9', fg: '#46525F', name: 'Bank Card' },
  dev: { bg: '#F4F6F8', fg: '#46525F', name: 'Dev gateway' },
};
export function Gateway({ code }: { code: string }) {
  const g = GW[code] ?? { bg: '#F4F6F8', fg: '#46525F', name: code };
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold">
      <span className="flex h-5 w-5 items-center justify-center rounded text-[9px] font-extrabold" style={{ background: g.bg, color: g.fg }}>
        {g.name.slice(0, 2)}
      </span>
      {g.name}
    </span>
  );
}

export function PaymentsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const page = Number(params.get('page') ?? 1);
  const [q, setQ] = useState(params.get('q') ?? '');
  const [data, setData] = useState<{ total: number; payments: PaymentRow[] } | null>(null);
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<PaymentRow | null>(null);

  useEffect(() => {
    ['', 'SUCCESS', 'PENDING', 'FAILED', 'REFUNDED'].forEach((s) => get(`/payments?pageSize=1${s ? `&status=${s}` : ''}`).then((r) => setTotals((t) => ({ ...t, [s || 'ALL']: r.total }))).catch(() => undefined));
  }, []);
  useEffect(() => {
    setData(null);
    const s = new URLSearchParams(params);
    s.set('pageSize', '25');
    get(`/payments?${s}`).then(setData).catch((e) => setErr(e.message));
  }, [params]);

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };

  return (
    <div>
      <PageHeader
        title="Payment management"
        subtitle="Every payment attempt, verified server-side with the gateway before a ticket is issued."
        actions={
          <Link to="/refunds">
            <Btn variant="secondary">
              <Undo2 className="h-4 w-4" /> Refund queue
            </Btn>
          </Link>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Successful" value={(totals.SUCCESS ?? '—').toLocaleString()} icon={<CheckCircle2 className="h-4 w-4" />} tone="success" hint={totals.ALL ? `${Math.round(((totals.SUCCESS ?? 0) / totals.ALL) * 100)}% of attempts` : undefined} />
        <StatCard label="Pending verification" value={totals.PENDING ?? '—'} icon={<Clock className="h-4 w-4" />} tone="warning" hint="auto re-verified" />
        <StatCard label="Failed" value={totals.FAILED ?? '—'} icon={<XCircle className="h-4 w-4" />} tone="danger" hint="no money captured" />
        <StatCard label="Refunded" value={totals.REFUNDED ?? '—'} icon={<Undo2 className="h-4 w-4" />} tone="neutral" />
      </div>
      <Panel flush>
        <div className="px-3 pt-1">
          <Tabs
            value={status}
            onChange={(v) => set('status', v)}
            tabs={[
              { value: '', label: 'All', count: totals.ALL },
              { value: 'SUCCESS', label: 'Success', count: totals.SUCCESS },
              { value: 'PENDING', label: 'Pending', count: totals.PENDING },
              { value: 'FAILED', label: 'Failed', count: totals.FAILED },
              { value: 'REFUNDED', label: 'Refunded', count: totals.REFUNDED },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <SearchBox value={q} onChange={setQ} onSubmit={() => set('q', q.trim())} placeholder="Booking ref, merchant ref, customer…" />
          <SelectSm label="Payment provider" value={params.get('gateway') ?? ''} onChange={(v) => set('gateway', v)}>
            <option value="">All providers</option>
            <option value="esewa">eSewa</option>
            <option value="khalti">Khalti</option>
            <option value="connectips">connectIPS</option>
          </SelectSm>
        </div>
        <ErrorNote msg={err} />
        {!data ? (
          <Loading rows={8} />
        ) : (
          <>
            <DataTable
              rows={data.payments}
              rowKey={(r) => r.payment.id}
              onRowClick={setOpen}
              cardTitle={(r) => <span className="font-mono text-xs">{r.payment.merchantReference}</span>}
              columns={[
                { key: 'txn', label: 'Transaction ID', hideOnCard: true, render: (r) => <span className="font-mono text-xs">{r.payment.merchantReference}</span> },
                { key: 'ref', label: 'Booking', sort: (r) => r.reference, render: (r) => <Link to={`/bookings/${r.reference}`} onClick={(e) => e.stopPropagation()} className="font-bold text-brand-700">{r.reference}</Link> },
                { key: 'cust', label: 'Customer', sort: (r) => r.customer ?? '', render: (r) => r.customer ?? <span className="text-ink-faint">—</span> },
                { key: 'gw', label: 'Provider', sort: (r) => r.payment.gateway, render: (r) => <Gateway code={r.payment.gateway} /> },
                { key: 'amt', label: 'Amount', className: 'text-right', sort: (r) => r.payment.amount, render: (r) => <span className="font-semibold tabular">{npr(r.payment.verifiedAmount ?? r.payment.amount, r.payment.currency)}</span> },
                { key: 'at', label: 'Payment date', sort: (r) => r.payment.createdAt, render: (r) => <span className="text-ink-soft">{dt(r.payment.createdAt)}</span> },
                { key: 'st', label: 'Status', sort: (r) => r.payment.status, render: (r) => <Status s={r.payment.status} /> },
                { key: 'rf', label: 'Refund', render: (r) => (r.refund ? <Status s={r.refund.status} label={`${r.refund.status === 'PROCESSED' ? 'Refunded' : 'Refund pending'} · ${npr(r.refund.amount, r.payment.currency)}`} /> : r.refund === null ? <span className="text-ink-faint">—</span> : <span className="text-ink-faint">See refunds</span>) },
              ]}
            />
            <Pagination page={page} pageSize={25} total={data.total} onPage={(p) => set('page', String(p))} />
          </>
        )}
      </Panel>

      <Drawer open={!!open} onClose={() => setOpen(null)} title={<span className="flex items-center gap-2"><CreditCard className="h-4 w-4 text-brand-600" /> Payment {open?.payment.merchantReference}</span>} footer={open && <div className="flex justify-end"><Btn onClick={() => navigate(`/bookings/${open.reference}`)}>Open booking</Btn></div>}>
        {open && (
          <KV
            cols={2}
            items={[
              ['Status', <Status s={open.payment.status} />],
              ['Provider', <Gateway code={open.payment.gateway} />],
              ['Amount requested', npr(open.payment.amount, open.payment.currency)],
              ['Amount verified', npr(open.payment.verifiedAmount, open.payment.currency)],
              ['Merchant reference', <span className="font-mono text-xs">{open.payment.merchantReference}</span>],
              ['Gateway reference', <span className="font-mono text-xs">{open.payment.gatewayReference ?? '—'}</span>],
              ['Initiated', dt(open.payment.createdAt)],
              ['Verified', dt(open.payment.verifiedAt)],
              ['Booking', open.reference],
              ['Failure reason', open.payment.failureReason ?? '—'],
            ]}
          />
        )}
      </Drawer>
    </div>
  );
}
