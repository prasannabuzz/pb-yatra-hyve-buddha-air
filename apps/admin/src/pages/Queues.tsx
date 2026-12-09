import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Clock, Download, ExternalLink, Plane, RefreshCw, UserRound } from 'lucide-react';
import type { BookingSummary } from '@eyatra/shared';
import { cx } from '@eyatra/ui';
import { d, dt, get, npr, post } from '../api';
import { useAdmin } from '../context';
import { Btn, DataTable, Drawer, ErrorNote, KV, Loading, PageHeader, Pagination, Panel, SearchBox, Status, Tabs, type Column } from '../ui';
import type { BookingRow } from './Dashboard';
import { paymentOf } from './Bookings';

function useCountdown(iso: string | null | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!iso) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [iso]);
  if (!iso) return null;
  const ms = Date.parse(iso) - now;
  return { ms, label: ms <= 0 ? 'Expired' : `${Math.floor(ms / 60000)}m ${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}s` };
}

function Expiry({ iso }: { iso?: string | null }) {
  const c = useCountdown(iso);
  if (iso === undefined) return <span className="text-ink-faint">See detail</span>;
  if (!c) return <span className="text-ink-faint">—</span>;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold tabular', c.ms <= 0 ? 'bg-mist text-ink-faint' : c.ms < 5 * 60_000 ? 'bg-rhodo-50 text-rhodo-700' : 'bg-marigold-50 text-marigold-700')}>
      <Clock className="h-3 w-3" /> {c.label}
    </span>
  );
}

const reservationStatus = (s: string) => (['RESERVED', 'PAYMENT_PENDING', 'PAYMENT_FAILED'].includes(s) ? 'HELD' : ['EXPIRED', 'CANCELLED'].includes(s) ? 'RELEASED' : ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING'].includes(s) ? 'PENDING' : s === 'FAILED' ? 'FAILED' : 'CONFIRMED');

/** Opens a printable e-ticket built from the admin booking detail (works for live and demo). */
export function printTicket(b: BookingSummary, demo: boolean) {
  const w = window.open('', '_blank', 'width=820,height=900');
  if (!w) return;
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  w.document.write(`<!doctype html><title>E-ticket ${esc(b.reference)}</title><style>body{font-family:system-ui,sans-serif;color:#121A24;padding:32px}h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border-bottom:1px solid #E2E7ED;padding:8px;text-align:left;font-size:14px}.tag{display:inline-block;background:#fdf4ff;color:#a21caf;border:1px solid #f5d0fe;border-radius:99px;padding:2px 8px;font-size:11px;font-weight:700}</style>
  <h1>eYatra e-ticket</h1>${demo ? '<span class="tag">DEMO SPECIMEN — NOT VALID FOR TRAVEL</span>' : ''}
  <p>Reference <b>${esc(b.reference)}</b> · Airline PNR <b>${esc(b.pnr ?? '—')}</b> · ${esc(b.statusLabel)}</p>
  <table><tr><th>Flight</th><th>From</th><th>To</th><th>Date</th><th>Dep</th><th>Arr</th></tr>${b.segments.map((s) => `<tr><td>${esc(s.airlineName)} ${esc(s.flightNumber)}</td><td>${esc(s.origin)}</td><td>${esc(s.destination)}</td><td>${esc(s.departureDate)}</td><td>${esc(s.departureTime)}</td><td>${esc(s.arrivalTime)}</td></tr>`).join('')}</table>
  <table><tr><th>Passenger</th><th>Type</th><th>Ticket number(s)</th></tr>${b.passengers.map((p) => `<tr><td>${esc(p.title)} ${esc(p.firstName)} ${esc(p.lastName)}</td><td>${esc(p.paxType)}</td><td>${p.tickets.map((t) => esc(t.ticketNumber)).join(', ') || '—'}</td></tr>`).join('')}</table>
  <p style="margin-top:24px;font-size:12px;color:#737F8C">Report at least 1 hour before departure with valid photo ID.</p><script>setTimeout(()=>print(),300)</script>`);
  w.document.close();
}

function BookingDrawer({ reference, onClose, mode }: { reference: string | null; onClose: () => void; mode: 'reservation' | 'ticket' }) {
  const { demo, can } = useAdmin();
  const [detail, setDetail] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = (ref: string) => get(`/bookings/${ref}`).then(setDetail).catch((e) => setErr(e.message));
  useEffect(() => {
    setDetail(null);
    setErr(null);
    if (reference) void load(reference);
  }, [reference]);
  const b: BookingSummary | undefined = detail?.booking;
  const res = detail?.reservations?.[0];
  return (
    <Drawer
      open={!!reference}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          {reference} {b && <Status s={b.status} />}
        </span>
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          {b && mode === 'ticket' && b.status === 'TICKETING_FAILED' && can('OPERATIONS') && (
            <Btn
              variant="secondary"
              loading={busy}
              onClick={async () => {
                if (!confirm('Retry ticket issuance with the airline (transaction lookup first)?')) return;
                setBusy(true);
                try {
                  await post(`/bookings/${b.reference}/retry-ticketing`);
                  await load(b.reference);
                } catch (e) {
                  setErr((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <RefreshCw className="h-4 w-4" /> Retry ticketing
            </Btn>
          )}
          {b && b.passengers.some((p) => p.tickets.some((t) => t.ticketNumber)) && (
            <Btn variant="secondary" onClick={() => printTicket(b, demo)}>
              <Download className="h-4 w-4" /> Ticket
            </Btn>
          )}
          {reference && (
            <Link to={`/bookings/${reference}`}>
              <Btn>
                Full booking <ExternalLink className="h-4 w-4" />
              </Btn>
            </Link>
          )}
        </div>
      }
    >
      <ErrorNote msg={err} />
      {!b ? (
        <Loading />
      ) : (
        <div className="space-y-5">
          <KV
            items={[
              ['Reservation ref', <span className="font-mono">{res?.providerReference ?? '—'}</span>],
              ['PNR', <span className="font-mono font-bold">{b.pnr ?? '—'}</span>],
              ['Reservation', <Status s={res?.status ?? reservationStatus(b.status)} />],
              ['Hold expires', dt(res?.holdExpiresAt ?? b.holdExpiresAt)],
              ['Payment', <Status s={paymentOf({ ...(b as any), segments: [], adults: 0, children: 0, contactName: '' })} />],
              ['Amount', npr(b.totalAmount, (b as { currency?: string }).currency)],
            ]}
          />
          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-faint">Flight</p>
            {b.segments.map((s) => (
              <div key={s.id} className="mb-2 flex items-center gap-3 rounded-lg bg-cloud p-3 text-sm ring-1 ring-line">
                <Plane className="h-4 w-4 text-brand-600" />
                <span className="flex-1">
                  <b>{s.flightNumber}</b> {s.origin} {s.departureTime} → {s.destination} {s.arrivalTime}
                  <span className="block text-xs text-ink-faint">
                    {d(s.departureDate)} · {s.airlineName} · Class {s.fareClass ?? '—'}
                  </span>
                </span>
              </div>
            ))}
          </div>
          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-faint">Passengers</p>
            <ul className="divide-y divide-line rounded-lg ring-1 ring-line">
              {b.passengers.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="flex items-center gap-2">
                    <UserRound className="h-4 w-4 text-ink-faint" /> {p.title} {p.firstName} {p.lastName}
                    <span className="text-xs text-ink-faint">{p.paxType === 'ADULT' ? 'ADT' : 'CHD'}</span>
                  </span>
                  <span className="font-mono text-xs text-ink-soft">{p.tickets.map((t) => t.ticketNumber).filter(Boolean).join(', ') || '—'}</span>
                </li>
              ))}
            </ul>
          </div>
          <KV items={[['Contact', b.contact.name], ['Phone', b.contact.phone], ['Email', b.contact.email], ['Booked', dt(b.createdAt)]]} />
          {detail.internal?.lastError && <ErrorNote msg={`Last error: ${detail.internal.lastError}`} />}
        </div>
      )}
    </Drawer>
  );
}

function Queue({ title, subtitle, tabs, columns, mode }: { title: string; subtitle: string; tabs: { value: string; label: string }[]; columns: Column<BookingRow>[]; mode: 'reservation' | 'ticket' }) {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? tabs[0].value;
  const page = Number(params.get('page') ?? 1);
  const [q, setQ] = useState(params.get('q') ?? '');
  const [data, setData] = useState<{ total: number; bookings: BookingRow[] } | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    tabs.forEach((t) => get(`/bookings?status=${t.value}&pageSize=1`).then((r) => setCounts((c) => ({ ...c, [t.value]: r.total }))).catch(() => undefined));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    setData(null);
    const s = new URLSearchParams({ status: tab, page: String(page), pageSize: '20' });
    if (params.get('q')) s.set('q', params.get('q')!);
    get(`/bookings?${s}`).then(setData).catch((e) => setErr(e.message));
  }, [tab, page, params]);

  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} />
      <Panel flush>
        <div className="px-3 pt-1">
          <Tabs value={tab} onChange={(v) => setParams({ tab: v })} tabs={tabs.map((t) => ({ ...t, count: counts[t.value] }))} />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <SearchBox value={q} onChange={setQ} onSubmit={() => setParams({ tab, ...(q ? { q } : {}) })} placeholder="Reference, PNR, passenger…" />
        </div>
        <ErrorNote msg={err} />
        {!data ? (
          <Loading rows={6} />
        ) : (
          <>
            <DataTable rows={data.bookings} rowKey={(r) => r.reference} columns={columns} onRowClick={(r) => setOpen(r.reference)} cardTitle={(r) => r.reference} />
            <Pagination page={page} pageSize={20} total={data.total} onPage={(p) => setParams({ tab, page: String(p) })} />
          </>
        )}
      </Panel>
      <BookingDrawer reference={open} onClose={() => setOpen(null)} mode={mode} />
    </div>
  );
}

const flightCol: Column<BookingRow> = {
  key: 'flight',
  label: 'Flight',
  sort: (r) => `${r.segments[0]?.departureDate}${r.segments[0]?.departureTime}`,
  render: (r) =>
    r.segments[0] ? (
      <span>
        <b>{r.segments[0].flightNumber}</b> {r.segments[0].origin}→{r.segments[0].destination}
        <span className="block text-xs text-ink-faint">
          {d(r.segments[0].departureDate)} {r.segments[0].departureTime}
        </span>
      </span>
    ) : (
      '—'
    ),
};
const paxCol: Column<BookingRow> = {
  key: 'pax',
  label: 'Passengers',
  sort: (r) => r.adults + r.children,
  render: (r) => (
    <span>
      {r.contactName}
      <span className="block text-xs text-ink-faint">
        {r.adults + r.children} pax · {r.adults} ADT{r.children ? ` · ${r.children} CHD` : ''}
      </span>
    </span>
  ),
};

export function ReservationsPage() {
  return (
    <Queue
      mode="reservation"
      title="Reservation management"
      subtitle="Seats held with the airline (PNRs). A reservation is not a ticket until payment is verified and the airline issues it."
      tabs={[
        { value: 'RESERVED', label: 'Held · awaiting payment' },
        { value: 'PAYMENT_PENDING', label: 'Payment in progress' },
        { value: 'PAYMENT_FAILED', label: 'Payment failed' },
        { value: 'RESERVATION_PENDING', label: 'Reserving' },
        { value: 'EXPIRED', label: 'Expired' },
      ]}
      columns={[
        { key: 'ref', label: 'Reservation', hideOnCard: true, sort: (r) => r.reference, render: (r) => <span className="font-bold text-brand-700">{r.reference}</span> },
        { key: 'pnr', label: 'PNR', sort: (r) => r.pnr ?? '', render: (r) => <span className="font-mono font-bold">{r.pnr ?? '—'}</span> },
        { key: 'rs', label: 'Reservation', render: (r) => <Status s={reservationStatus(r.status)} /> },
        { key: 'exp', label: 'Expires in', sort: (r) => r.holdExpiresAt ?? '', render: (r) => <Expiry iso={r.holdExpiresAt} /> },
        paxCol,
        flightCol,
        { key: 'pay', label: 'Payment', render: (r) => <Status s={paymentOf(r)} /> },
        { key: 'amt', label: 'Amount', className: 'text-right', sort: (r) => r.totalAmount, render: (r) => <span className="tabular">{npr(r.totalAmount, r.currency)}</span> },
      ]}
    />
  );
}

export function TicketsPage() {
  return (
    <Queue
      mode="ticket"
      title="Ticket management"
      subtitle="Issued e-tickets and the issuance queue. Paid bookings that failed issuance need action first."
      tabs={[
        { value: 'TICKETED', label: 'Ticketed' },
        { value: 'TICKET_ISSUANCE_PENDING', label: 'Pending issuance' },
        { value: 'TICKETING_FAILED', label: 'Failed issuance' },
        { value: 'CANCELLATION_REQUESTED', label: 'Cancellation requested' },
      ]}
      columns={[
        { key: 'tkt', label: 'Ticket number(s)', hideOnCard: false, render: (r) => (r.ticketNumbers ? <span className="font-mono text-xs">{r.ticketNumbers.slice(0, 2).join(', ')}{r.ticketNumbers.length > 2 ? ` +${r.ticketNumbers.length - 2}` : ''}{!r.ticketNumbers.length && '—'}</span> : <span className="text-ink-faint">Open to view</span>) },
        { key: 'ref', label: 'Booking', sort: (r) => r.reference, render: (r) => <span className="font-bold text-brand-700">{r.reference}</span> },
        { key: 'pnr', label: 'PNR', render: (r) => <span className="font-mono font-bold">{r.pnr ?? '—'}</span> },
        paxCol,
        flightCol,
        { key: 'st', label: 'Status', render: (r) => <Status s={r.status} /> },
        { key: 'dl', label: '', render: () => <span className="inline-flex items-center gap-1 text-xs font-bold text-brand-700"><Download className="h-3.5 w-3.5" /> View</span> },
      ]}
    />
  );
}
