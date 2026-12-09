import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import type { BookingSummary } from '@eyatra/shared';
import { useAdmin } from '../context';
import { dt, get, npr, post } from '../api';
import { Btn, ErrorNote, Json, Loading, PageHeader, Panel, StatCard, Status, Table } from '../ui';
import { paymentOf, ticketOf } from './Bookings';
import { printTicket } from './Queues';

interface Detail {
  booking: BookingSummary;
  internal: { id: string; provider: string; providerTransactionId: string; netFareTotal: number; serviceFeeTotal: number; ticketingAttempts: number; reconcileAttempts: number; lastError: string | null; updatedAt: string };
  history: { id: string; fromStatus: string | null; toStatus: string; actorType: string; actorId: string | null; reason: string | null; createdAt: string }[];
  payments: { id: string; gateway: string; merchantReference: string; gatewayReference: string | null; status: string; amount: number; currency?: string; verifiedAmount: number | null; failureReason: string | null; createdAt: string; verifiedAt: string | null; events: { id: string; type: string; payload: unknown; createdAt: string }[] }[];
  reservations: { id: string; status: string; pnr: string | null; providerReference: string | null; holdExpiresAt: string | null; expirySource: string | null; createdAt: string }[];
  apiCalls: { id: string; provider: string; operation: string; outcome: string; responseStatus: number | null; durationMs: number | null; createdAt: string; requestBody: unknown; responseBody: unknown; errorMessage: string | null }[];
  notifications: { id: string; template: string; status: string; recipient: string; createdAt: string; error: string | null }[];
  cancellations: { id: string; status: string; reason: string | null; resolutionNote: string | null; createdAt: string }[];
  refunds: { id: string; status: string; amount: number; reason: string | null; gatewayReference: string | null; createdAt: string }[];
}

export function BookingDetailPage() {
  const { ref = '' } = useParams();
  const { can, demo } = useAdmin();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [openCall, setOpenCall] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [refundAmount, setRefundAmount] = useState('');

  const load = useCallback(() => get<Detail>(`/bookings/${ref}`).then(setD).catch((e) => setErr(e.message)), [ref]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (name: string, path: string, body: unknown = {}) => {
    if (!confirm(`Confirm: ${name}?`)) return;
    setBusy(name);
    setErr(null);
    try {
      await post(path, body);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!d) return err ? <ErrorNote msg={err} /> : <Loading rows={8} />;
  const b = d.booking;
  const paid = d.payments.find((p) => p.status === 'SUCCESS');

  return (
    <div className="space-y-4">
      <PageHeader
        title={b.reference}
        crumbs={[['Bookings', '/bookings'], [b.reference]]}
        subtitle={`${b.segments.map((s) => `${s.origin}→${s.destination}`).join(' · ')} · ${b.passengers.length} passenger${b.passengers.length > 1 ? 's' : ''} · ${b.contact.name}`}
        actions={
          <>
            <Status s={b.status} label={b.statusLabel} />
            {b.pnr && <span className="rounded-lg bg-white px-2.5 py-1 font-mono text-sm font-bold ring-1 ring-line">PNR {b.pnr}</span>}
            {b.passengers.some((p) => p.tickets.some((t) => t.ticketNumber)) && (
              <Btn variant="secondary" onClick={() => printTicket(b, demo)}>
                <Download className="h-4 w-4" /> E-ticket
              </Btn>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Customer total" value={npr(b.totalAmount, b.currency)} />
        <StatCard label="Net fare (airline)" value={npr(d.internal.netFareTotal, b.currency)} tone="info" />
        <StatCard label="Service fee" value={npr(d.internal.serviceFeeTotal, b.currency)} tone="success" />
        <StatCard label="Payment" value={<Status s={paymentOf({ ...(b as any), segments: [], adults: 0, children: 0, contactName: '' })} />} hint={paid ? `${paid.gateway} · ${dt(paid.verifiedAt)}` : 'No verified payment'} />
        <StatCard label="Ticket" value={<Status s={ticketOf({ ...(b as any), segments: [], adults: 0, children: 0, contactName: '' })} />} hint={`${d.internal.ticketingAttempts} issue attempt(s)`} />
      </div>
      <ErrorNote msg={err} />

      <Panel title="Operations">
        <div className="flex flex-wrap gap-2">
          {can('OPERATIONS', 'FINANCE') && (
            <Btn variant="secondary" loading={busy === 'Reconcile'} onClick={() => act('Reconcile', `/bookings/${b.reference}/reconcile`)}>
              Reconcile payment & ticket
            </Btn>
          )}
          {can('OPERATIONS') && b.status === 'TICKETING_FAILED' && (
            <Btn loading={busy === 'Retry ticketing'} onClick={() => act('Retry ticketing', `/bookings/${b.reference}/retry-ticketing`)}>
              Retry ticketing (lookup first)
            </Btn>
          )}
          {can('OPERATIONS', 'FINANCE') && paid && ['TICKETING_FAILED', 'CANCELLED', 'EXPIRED'].includes(b.status) && (
            <Btn variant="danger" loading={busy === 'Start refund'} onClick={() => act('Start refund', `/bookings/${b.reference}/start-refund`, { reason: note || 'Refund approved by operations', amount: refundAmount ? Number(refundAmount) : undefined })}>
              Start refund
            </Btn>
          )}
        </div>
        {b.status === 'CANCELLATION_REQUESTED' && can('OPERATIONS') && (
          <div className="mt-4 space-y-2 rounded-lg border border-marigold-100 bg-marigold-50 p-3">
            <p className="text-sm font-semibold text-marigold-700">Customer requested cancellation — process with Buddha Air (no API), then record the outcome:</p>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Resolution note (airline reference, fare rule applied…)" className="w-full rounded-lg border border-line p-2 text-sm" rows={2} />
            <div className="flex flex-wrap items-center gap-2">
              <input value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} placeholder={`Refund ${b.currency} (optional)`} inputMode="decimal" className="h-9 w-48 rounded-lg border border-line px-2 text-sm" />
              <Btn disabled={note.trim().length < 3} loading={busy === 'Approve cancellation'} onClick={() => act('Approve cancellation', `/bookings/${b.reference}/cancellation`, { approve: true, note, refundAmount: refundAmount ? Number(refundAmount) : undefined })}>
                Approve
              </Btn>
              <Btn variant="secondary" disabled={note.trim().length < 3} loading={busy === 'Reject cancellation'} onClick={() => act('Reject cancellation', `/bookings/${b.reference}/cancellation`, { approve: false, note })}>
                Reject
              </Btn>
            </div>
          </div>
        )}
        {d.internal.lastError && <p className="mt-3 text-sm text-red-700">Last error: {d.internal.lastError}</p>}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Booking">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-ink-soft">Provider</dt>
            <dd>{d.internal.provider}</dd>
            <dt className="text-ink-soft">Airline transaction_id</dt>
            <dd className="font-mono text-xs">{d.internal.providerTransactionId}</dd>
            <dt className="text-ink-soft">Customer total</dt>
            <dd className="tabular">{npr(b.totalAmount, b.currency)}</dd>
            <dt className="text-ink-soft">Net fare (airline)</dt>
            <dd className="tabular">{npr(d.internal.netFareTotal, b.currency)}</dd>
            <dt className="text-ink-soft">Service fee</dt>
            <dd className="tabular">{npr(d.internal.serviceFeeTotal, b.currency)}</dd>
            <dt className="text-ink-soft">Hold expires</dt>
            <dd>{dt(b.holdExpiresAt)}</dd>
            <dt className="text-ink-soft">Issue attempts / lookups</dt>
            <dd>
              {d.internal.ticketingAttempts} / {d.internal.reconcileAttempts}
            </dd>
            <dt className="text-ink-soft">Contact</dt>
            <dd>
              {b.contact.name}
              <br />
              {b.contact.phone}
              <br />
              {b.contact.email}
            </dd>
          </dl>
          <div className="mt-4 space-y-2 text-sm">
            {b.segments.map((s) => (
              <div key={s.id} className="rounded-lg bg-mist px-3 py-2">
                <b>{s.direction}</b> {s.flightNumber} {s.origin}→{s.destination} {s.departureDate} {s.departureTime ?? ''}–{s.arrivalTime ?? ''} {s.fareClass ? `· ${s.fareClass}` : ''}
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Passengers & tickets">
          <Table head={['Name', 'Type', 'Gender', 'Nat.', 'Ticket(s)']}>
            {b.passengers.map((p) => (
              <tr key={p.id}>
                <td className="px-3 py-2 font-semibold">
                  {p.title} {p.firstName} {p.lastName}
                </td>
                <td className="px-3 py-2">{p.paxType}</td>
                <td className="px-3 py-2">{p.gender}</td>
                <td className="px-3 py-2">{p.nationality}</td>
                <td className="px-3 py-2 font-mono text-xs">{p.tickets.map((t) => `${t.ticketNumber ?? '(no number)'} ${t.status}`).join(', ') || '—'}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      </div>

      <Panel title="Lifecycle history">
        <ol className="space-y-2 text-sm">
          {d.history.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-2">
              <span className="w-40 shrink-0 text-xs text-ink-faint">{dt(h.createdAt)}</span>
              {h.fromStatus && (
                <>
                  <Status s={h.fromStatus} /> →
                </>
              )}
              <Status s={h.toStatus} />
              <span className="text-xs text-ink-soft">
                [{h.actorType}] {h.reason}
              </span>
            </li>
          ))}
        </ol>
      </Panel>

      <Panel title="Payments">
        {d.payments.length === 0 && <p className="text-sm text-ink-faint">No payment attempts</p>}
        <div className="space-y-3">
          {d.payments.map((p) => (
            <div key={p.id} className="rounded-lg border border-line p-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <Status s={p.status} />
                <b>{p.gateway}</b>
                <span className="font-mono text-xs">{p.merchantReference}</span>
                <span className="font-mono text-xs text-ink-soft">gw: {p.gatewayReference ?? '—'}</span>
                <span className="tabular">
                  {npr(p.amount, p.currency)} {p.verifiedAmount != null && `(verified ${npr(p.verifiedAmount, p.currency)})`}
                </span>
                <span className="text-xs text-ink-faint">{dt(p.createdAt)}</span>
              </div>
              {p.failureReason && <p className="mt-1 text-xs text-red-700">{p.failureReason}</p>}
              <ul className="mt-2 space-y-0.5 text-xs text-ink-soft">
                {p.events.map((e) => (
                  <li key={e.id}>
                    {dt(e.createdAt)} · <b>{e.type}</b> {e.type !== 'INITIATED' && JSON.stringify(e.payload)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Reservations">
          {d.reservations.map((r) => (
            <p key={r.id} className="text-sm">
              <Status s={r.status} /> {r.pnr ?? ''} · expires {dt(r.holdExpiresAt)} ({r.expirySource})
            </p>
          ))}
        </Panel>
        <Panel title="Notifications">
          {d.notifications.length === 0 && <p className="text-sm text-ink-faint">None</p>}
          {d.notifications.map((n) => (
            <p key={n.id} className="text-sm">
              <Status s={n.status} /> {n.template} · {dt(n.createdAt)} {n.error}
            </p>
          ))}
        </Panel>
        <Panel title="Cancellations & refunds">
          {[...d.cancellations.map((c) => `Cancellation ${c.status}: ${c.reason ?? ''} ${c.resolutionNote ? `— ${c.resolutionNote}` : ''}`), ...d.refunds.map((r) => `Refund ${r.status}: ${npr(r.amount, b.currency)} ${r.gatewayReference ?? ''}`)].map((t) => (
            <p key={t} className="text-sm">
              {t}
            </p>
          ))}
        </Panel>
      </div>

      <Panel title="Airline & gateway API calls (masked)">
        <Table head={['Time', 'Provider', 'Operation', 'Outcome', 'HTTP', 'ms', '']}>
          {d.apiCalls.map((c) => (
            <Fragment key={c.id}>
              <tr>
                <td className="px-3 py-2 text-xs">{dt(c.createdAt)}</td>
                <td className="px-3 py-2">{c.provider}</td>
                <td className="px-3 py-2">{c.operation}</td>
                <td className="px-3 py-2">
                  <Status s={c.outcome} />
                </td>
                <td className="px-3 py-2">{c.responseStatus ?? '—'}</td>
                <td className="px-3 py-2 tabular">{c.durationMs ?? '—'}</td>
                <td className="px-3 py-2">
                  <button className="text-xs font-semibold text-brand-700" onClick={() => setOpenCall(openCall === c.id ? null : c.id)}>
                    {openCall === c.id ? 'Hide' : 'Payloads'}
                  </button>
                </td>
              </tr>
              {openCall === c.id && (
                <tr>
                  <td colSpan={7} className="space-y-2 px-3 pb-3">
                    {c.errorMessage && <p className="text-xs text-red-700">{c.errorMessage}</p>}
                    <div className="grid gap-2 lg:grid-cols-2">
                      <Json value={c.requestBody} />
                      <Json value={c.responseBody} />
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </Table>
      </Panel>
    </div>
  );
}
