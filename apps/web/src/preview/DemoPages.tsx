import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Lock, Plane, Printer, XCircle } from 'lucide-react';
import type { BookingSummary } from '@eyatra/shared';
import { DemoTag, Logo, StatusPill } from '@eyatra/ui';
import { Alert, Button, Card, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { fmtDate, npr } from '../lib/format';
import { isDemo } from '../lib/mode';

/** Simulated wallet checkout. Only reachable in preview; never calls a real gateway. */
export function DemoGatewayPage() {
  const { ref = '' } = useParams();
  const [q] = useSearchParams();
  const navigate = useNavigate();
  const [b, setB] = useState<BookingSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const gateway = q.get('gateway') ?? 'esewa';

  useEffect(() => {
    void api.booking(ref).then((r) => setB(r.booking));
  }, [ref]);

  if (!isDemo()) return <Alert tone="error">This page exists only in the design preview.</Alert>;
  if (!b) return <div className="flex justify-center py-24"><Spinner /></div>;

  const finish = async (outcome: 'success' | 'failed') => {
    setBusy(outcome);
    const { completeDemoPayment } = await import('../demo/customer-mock');
    await completeDemoPayment(ref, outcome);
    navigate(`/booking/${ref}?payment=${outcome}`, { replace: true });
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between bg-ink px-5 py-4 text-white">
          <span className="text-lg font-extrabold capitalize">{gateway}</span>
          <DemoTag>Simulated gateway</DemoTag>
        </div>
        <div className="space-y-4 p-6">
          <p className="text-sm text-ink-soft">Merchant</p>
          <p className="-mt-3 font-bold text-ink">eYatra · Booking {b.reference}</p>
          <div className="rounded-2xl bg-cloud p-4 ring-1 ring-line">
            <p className="text-xs text-ink-faint">Amount</p>
            <p className="text-3xl font-extrabold tabular text-ink">{npr(b.totalAmount)}</p>
          </div>
          <Alert tone="info">This is a stand-in for the wallet’s own page. Choose an outcome to see how eYatra handles it — no money moves.</Alert>
          <Button variant="accent" size="lg" className="w-full" loading={busy === 'success'} disabled={!!busy} onClick={() => finish('success')}>
            <CheckCircle2 className="h-5 w-5" /> Simulate successful payment
          </Button>
          <Button variant="secondary" className="w-full" loading={busy === 'failed'} disabled={!!busy} onClick={() => finish('failed')}>
            <XCircle className="h-4 w-4" /> Simulate failed / cancelled payment
          </Button>
          <p className="flex items-center justify-center gap-1.5 text-xs text-ink-faint">
            <Lock className="h-3.5 w-3.5" /> No card, wallet or bank details are collected here.
          </p>
        </div>
      </Card>
    </div>
  );
}

/** Printable e-ticket view (preview "Download e-ticket"; the live site serves a PDF). */
export function TicketPrintPage() {
  const { ref = '' } = useParams();
  const [b, setB] = useState<BookingSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.booking(ref).then((r) => setB(r.booking)).catch((e) => setErr(e.message));
  }, [ref]);
  if (err) return <div className="mx-auto max-w-xl px-4 py-16"><Alert tone="error">{err}</Alert></div>;
  if (!b) return <div className="flex justify-center py-24"><Spinner /></div>;
  const issued = b.status === 'TICKETED' || b.status === 'CANCELLATION_REQUESTED';

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="no-print mb-4 flex items-center justify-between">
        <Link to={`/booking/${b.reference}`} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
          <ArrowLeft className="h-4 w-4" /> Back to booking
        </Link>
        <Button onClick={() => window.print()}>
          <Printer className="h-4 w-4" /> Print / Save as PDF
        </Button>
      </div>
      <article className="overflow-hidden rounded-3xl border border-line bg-white">
        <header className="flex items-center justify-between border-b border-line p-6">
          <Logo />
          <div className="text-right">
            <p className="text-xs font-bold uppercase tracking-wider text-ink-faint">Electronic ticket</p>
            {isDemo() && <DemoTag className="mt-1">Specimen — not valid for travel</DemoTag>}
          </div>
        </header>
        <div className="grid grid-cols-2 gap-4 border-b border-line p-6 sm:grid-cols-4">
          {[
            ['eYatra reference', b.reference],
            ['Airline PNR', b.pnr ?? '—'],
            ['Issued', issued ? 'Yes' : 'Not yet'],
            ['Total paid', npr(b.payments.find((p) => p.status === 'SUCCESS')?.amount ?? 0)],
          ].map(([k, v]) => (
            <div key={k}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">{k}</p>
              <p className="font-mono text-lg font-extrabold text-ink">{v}</p>
            </div>
          ))}
        </div>
        {b.segments.map((s) => (
          <div key={s.id} className="flex items-center gap-6 border-b border-dashed border-line p-6">
            <div>
              <p className="text-3xl font-extrabold text-ink">{s.origin}</p>
              <p className="font-bold tabular text-ink-soft">{s.departureTime}</p>
            </div>
            <div className="flex flex-1 flex-col items-center text-xs text-ink-faint">
              {s.airlineName} {s.flightNumber}
              <span className="relative my-1 h-px w-full bg-line-strong">
                <Plane className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-white text-brand-600" />
              </span>
              {fmtDate(s.departureDate, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
            </div>
            <div className="text-right">
              <p className="text-3xl font-extrabold text-ink">{s.destination}</p>
              <p className="font-bold tabular text-ink-soft">{s.arrivalTime}</p>
            </div>
          </div>
        ))}
        <table className="w-full text-left text-sm">
          <thead className="bg-cloud text-[11px] uppercase tracking-wider text-ink-faint">
            <tr>
              <th className="px-6 py-2">Passenger</th>
              <th className="px-6 py-2">Type</th>
              <th className="px-6 py-2">Ticket number</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {b.passengers.map((p) => (
              <tr key={p.id}>
                <td className="px-6 py-3 font-semibold uppercase">
                  {p.title} {p.firstName} {p.lastName}
                </td>
                <td className="px-6 py-3">{p.paxType === 'ADULT' ? 'Adult' : 'Child'}</td>
                <td className="px-6 py-3 font-mono">{p.tickets.map((t) => t.ticketNumber).join(', ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-6 text-xs text-ink-faint">
          <span>Report at the airport at least 1 hour before departure with a valid photo ID.</span>
          <StatusPill status={b.status} label={b.statusLabel} />
        </footer>
      </article>
    </div>
  );
}
