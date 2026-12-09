import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Filter, X } from 'lucide-react';
import { BOOKING_STATUSES, STATUS_LABELS, type BookingStatus } from '@eyatra/shared';
import { d, dt, get, npr } from '../api';
import { Btn, DataTable, ErrorNote, Loading, PageHeader, Pagination, Panel, SearchBox, SelectSm, Status, type Column } from '../ui';
import type { BookingRow } from './Dashboard';

/** Payment / ticket state implied by a booking status (used when the list endpoint omits them). */
export function paymentOf(r: BookingRow) {
  if (r.paymentStatus) return r.paymentStatus;
  const s = r.status as BookingStatus;
  if (['PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING', 'TICKETED', 'TICKETING_FAILED', 'CANCELLATION_REQUESTED', 'REFUND_PENDING'].includes(s)) return 'SUCCESS';
  if (s === 'REFUNDED') return 'REFUNDED';
  if (s === 'PAYMENT_PENDING') return 'PENDING';
  if (s === 'PAYMENT_FAILED') return 'FAILED';
  return 'NONE';
}
export function ticketOf(r: BookingRow) {
  if (r.ticketStatus) return r.ticketStatus;
  const s = r.status as BookingStatus;
  if (s === 'TICKETED' || s === 'CANCELLATION_REQUESTED') return 'ISSUED';
  if (s === 'TICKETING_FAILED') return 'FAILED';
  if (s === 'PAYMENT_SUCCESS' || s === 'TICKET_ISSUANCE_PENDING') return 'PENDING';
  return 'NONE';
}

export const bookingColumns: Column<BookingRow>[] = [
  {
    key: 'ref',
    label: 'Booking / PNR',
    hideOnCard: true,
    sort: (r) => r.reference,
    render: (r) => (
      <span>
        <Link to={`/bookings/${r.reference}`} onClick={(e) => e.stopPropagation()} className="font-bold text-brand-700 hover:underline">
          {r.reference}
        </Link>
        <span className="block font-mono text-[11px] text-ink-faint">{r.pnr ?? 'no PNR'}</span>
      </span>
    ),
  },
  { key: 'cust', label: 'Customer', sort: (r) => r.contactName, render: (r) => <span className="font-semibold text-ink">{r.contactName}</span> },
  { key: 'pax', label: 'Pax', sort: (r) => r.adults + r.children, className: 'hidden text-center xl:table-cell', render: (r) => <span className="tabular">{r.adults + r.children}</span> },
  { key: 'airline', label: 'Airline', className: 'hidden 2xl:table-cell', render: (r) => r.airline ?? 'Buddha Air' },
  {
    key: 'route',
    label: 'Route',
    sort: (r) => `${r.segments[0]?.origin}${r.segments[0]?.destination}`,
    render: (r) => (r.segments[0] ? <span className="font-semibold">{r.segments[0].origin} {r.segments.length > 1 ? '⇄' : '→'} {r.segments[0].destination}</span> : '—'),
  },
  { key: 'dep', label: 'Departure', sort: (r) => `${r.segments[0]?.departureDate}${r.segments[0]?.departureTime}`, render: (r) => (r.segments[0] ? <span className="tabular">{d(r.segments[0].departureDate)} <span className="text-ink-faint">{r.segments[0].departureTime}</span></span> : '—') },
  { key: 'booked', label: 'Booked', className: 'hidden 2xl:table-cell', sort: (r) => r.createdAt, render: (r) => <span className="text-ink-soft" title={dt(r.createdAt)}>{d(r.createdAt)}</span> },
  { key: 'status', label: 'Booking', sort: (r) => r.status, render: (r) => <Status s={r.status} label={STATUS_LABELS[r.status as BookingStatus]?.split(' — ')[0]} /> },
  { key: 'pay', label: 'Payment', sort: (r) => paymentOf(r), render: (r) => <Status s={paymentOf(r)} /> },
  { key: 'ticket', label: 'Ticket', sort: (r) => ticketOf(r), render: (r) => <Status s={ticketOf(r)} /> },
  { key: 'amt', label: 'Amount', sort: (r) => r.totalAmount, className: 'text-right', render: (r) => <span className="font-semibold tabular">{npr(r.totalAmount, r.currency)}</span> },
];

function toCsv(rows: BookingRow[]) {
  const head = ['reference', 'pnr', 'customer', 'pax', 'route', 'departure', 'booked', 'status', 'payment', 'ticket', 'amount'];
  const lines = rows.map((r) => [r.reference, r.pnr ?? '', r.contactName, r.adults + r.children, `${r.segments[0]?.origin}-${r.segments[0]?.destination}`, r.segments[0]?.departureDate, r.createdAt, r.status, paymentOf(r), ticketOf(r), r.totalAmount].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
  const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `eyatra-bookings-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function BookingsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [data, setData] = useState<{ total: number; page: number; pageSize: number; bookings: BookingRow[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const page = Number(params.get('page') ?? 1);
  const pageSize = Number(params.get('pageSize') ?? 25);

  useEffect(() => setQ(params.get('q') ?? ''), [params]);
  useEffect(() => {
    setData(null);
    const s = new URLSearchParams(params);
    s.set('pageSize', String(pageSize));
    get(`/bookings?${s}`)
      .then(setData)
      .catch((e) => setErr(e.message));
  }, [params, pageSize]);

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  const active = ['q', 'status', 'travelDate', 'paymentStatus', 'ticketStatus'].filter((k) => params.get(k));

  return (
    <div>
      <PageHeader
        title="Booking management"
        subtitle="Search, filter and act on every eYatra booking."
        actions={
          <Btn variant="secondary" disabled={!data?.bookings.length} onClick={() => data && toCsv(data.bookings)}>
            <Download className="h-4 w-4" /> Export page (CSV)
          </Btn>
        }
      />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <SearchBox value={q} onChange={setQ} onSubmit={() => set('q', q.trim())} placeholder="Reference, PNR, name, email…" />
          <SelectSm label="Booking status" value={params.get('status') ?? ''} onChange={(v) => set('status', v)}>
            <option value="">All statuses</option>
            {BOOKING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s].split(' — ')[0]}
              </option>
            ))}
          </SelectSm>
          <SelectSm label="Payment status" value={params.get('paymentStatus') ?? ''} onChange={(v) => set('paymentStatus', v)}>
            <option value="">Any payment</option>
            {['SUCCESS', 'PENDING', 'FAILED', 'REFUNDED', 'NONE'].map((s) => (
              <option key={s} value={s}>
                {s === 'NONE' ? 'Not paid' : s.toLowerCase()}
              </option>
            ))}
          </SelectSm>
          <SelectSm label="Ticket status" value={params.get('ticketStatus') ?? ''} onChange={(v) => set('ticketStatus', v)}>
            <option value="">Any ticket</option>
            {['ISSUED', 'PENDING', 'FAILED', 'VOID', 'NONE'].map((s) => (
              <option key={s} value={s}>
                {s === 'NONE' ? 'Not ticketed' : s.toLowerCase()}
              </option>
            ))}
          </SelectSm>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
            Travel date
            <input type="date" value={params.get('travelDate') ?? ''} onChange={(e) => set('travelDate', e.target.value)} className="h-9 rounded-lg border border-line-strong px-2 text-sm text-ink" />
          </label>
          {active.length > 0 && (
            <Btn variant="ghost" size="sm" onClick={() => setParams({})}>
              <X className="h-3.5 w-3.5" /> Clear ({active.length})
            </Btn>
          )}
          <span className="ml-auto hidden items-center gap-1 text-xs text-ink-faint lg:flex">
            <Filter className="h-3.5 w-3.5" /> Click a column to sort this page
          </span>
        </div>
        <ErrorNote msg={err} />
        {!data ? (
          <Loading rows={8} />
        ) : (
          <>
            <DataTable rows={data.bookings} rowKey={(r) => r.reference} columns={bookingColumns} onRowClick={(r) => navigate(`/bookings/${r.reference}`)} cardTitle={(r) => <span className="flex items-center justify-between">{r.reference} <span className="font-mono text-xs font-normal text-ink-faint">{r.pnr}</span></span>} />
            <div className="flex items-center justify-between">
              <label className="hidden items-center gap-2 pl-4 text-xs text-ink-faint sm:flex">
                Rows
                <SelectSm label="Rows per page" value={String(pageSize)} onChange={(v) => set('pageSize', v)}>
                  {[10, 25, 50, 100].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </SelectSm>
              </label>
              <div className="flex-1">
                <Pagination page={page} pageSize={pageSize} total={data.total} onPage={(p) => set('page', String(p))} />
              </div>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
