import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Armchair, CheckCircle2, Circle, Clock, Copy, CreditCard, Download, FileText, Loader2, Mail, Phone, Plane, Printer, ShieldCheck, Ticket, UserRound, Wallet, XCircle } from 'lucide-react';
import type { BookingSummary } from '@eyatra/shared';
import { StatusPill, cx } from '@eyatra/ui';
import { AirlineLogo } from '../components/AirlineLogo';
import { FareTable } from '../components/FlightCard';
import { PaymentLogo, networkLabel } from '../components/PaymentLogos';
import { Alert, Button, ButtonLink, Card, Spinner, Stepper } from '../components/ui';
import { useApp } from '../lib/app-context';
import { api, ApiError, eticketUrl, goToGateway, invoiceUrl } from '../lib/api';
import { fmtDate, money } from '../lib/format';

const POLL_STATUSES = new Set(['PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING', 'RESERVATION_PENDING']);

/** Customer-facing copy per payment method. Which methods appear is decided by the admin configuration (via /meta). */
const METHOD_INFO: Record<string, { name: string; sub: string; group: 'nepal' | 'international' }> = {
  esewa: { name: 'eSewa', sub: 'Pay with your eSewa wallet', group: 'nepal' },
  khalti: { name: 'Khalti', sub: 'Khalti wallet, e-banking or card', group: 'nepal' },
  connectips: { name: 'ConnectIPS', sub: 'Direct from your Nepali bank account', group: 'nepal' },
  stripe: { name: 'Stripe', sub: 'Cards and wallets, secure Stripe checkout', group: 'international' },
  paypal: { name: 'PayPal', sub: 'Pay with your PayPal balance or linked card', group: 'international' },
  bankcard: { name: 'Bank card', sub: 'Debit or credit card', group: 'international' },
  dev: { name: 'Test payment', sub: 'Simulated gateway (development only)', group: 'international' },
};
const methodName = (code: string) => METHOD_INFO[code]?.name ?? code;


function useCountdown(iso: string | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!iso) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [iso]);
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return { expired: true, label: '00:00', urgent: true };
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return { expired: false, label: `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`, urgent: ms < 3 * 60_000 };
}

type StepState = 'done' | 'active' | 'pending' | 'failed';

/** Reservation, payment and ticket issuance are separate confirmations — show each explicitly. */
function ConfirmationTrack({ b }: { b: BookingSummary }) {
  const s = b.status;
  const paid = b.payments.find((p) => p.status === 'SUCCESS');
  const tickets = b.passengers.flatMap((p) => p.tickets).filter((t) => t.ticketNumber);
  const reservation: StepState = b.pnr && !['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'FAILED'].includes(s) ? 'done' : s === 'FAILED' ? 'failed' : 'active';
  const payment: StepState = paid ? 'done' : s === 'PAYMENT_FAILED' ? 'failed' : ['RESERVED', 'PAYMENT_PENDING'].includes(s) ? 'active' : 'pending';
  const ticket: StepState = tickets.length && ['TICKETED', 'CANCELLATION_REQUESTED'].includes(s) ? 'done' : s === 'TICKETING_FAILED' ? 'failed' : ['PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING'].includes(s) ? 'active' : 'pending';
  const items: { title: string; state: StepState; detail: ReactNode; Icon: typeof Armchair }[] = [
    { title: 'Reservation', state: reservation, Icon: Armchair, detail: b.pnr ? <>Seat held · PNR <b className="tracking-wider text-ink">{b.pnr}</b></> : reservation === 'failed' ? 'Seat could not be held' : 'Waiting for the airline' },
    { title: 'Payment', state: payment, Icon: CreditCard, detail: paid ? <>{money(paid.amount, paid.currency)} via {methodName(paid.gateway)} · verified</> : payment === 'failed' ? 'Not completed — try again' : payment === 'active' ? (s === 'PAYMENT_PENDING' ? 'Confirming with provider…' : 'Awaiting payment') : 'After reservation' },
    { title: 'Ticket issuance', state: ticket, Icon: Ticket, detail: ticket === 'done' ? `${tickets.length} e-ticket${tickets.length > 1 ? 's' : ''} issued` : ticket === 'failed' ? 'Needs attention — payment safe' : ticket === 'active' ? 'Airline is issuing…' : 'After payment' },
  ];
  return (
    <ol className="grid gap-3 sm:grid-cols-3" aria-label="Booking confirmations">
      {items.map(({ title, state, detail, Icon }) => (
        <li key={title} className={cx('rounded-2xl p-4 ring-1', state === 'done' ? 'bg-emerald-50/60 ring-emerald-200' : state === 'failed' ? 'bg-rhodo-50 ring-rhodo-100' : state === 'active' ? 'bg-marigold-50/60 ring-marigold-200' : 'bg-cloud ring-line')}>
          <div className="flex items-center justify-between">
            <span className={cx('flex h-9 w-9 items-center justify-center rounded-xl', state === 'done' ? 'bg-emerald-600 text-white' : state === 'failed' ? 'bg-rhodo-600 text-white' : state === 'active' ? 'bg-marigold-400 text-ink' : 'bg-white text-ink-faint ring-1 ring-line')}>
              <Icon className="h-4 w-4" />
            </span>
            {state === 'done' ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : state === 'failed' ? <XCircle className="h-5 w-5 text-rhodo-600" /> : state === 'active' ? <Loader2 className="h-5 w-5 animate-spin text-marigold-600" /> : <Circle className="h-5 w-5 text-line-strong" />}
          </div>
          <p className="mt-3 text-sm font-bold text-ink">{title}</p>
          <p className="mt-0.5 text-xs text-ink-soft">{detail}</p>
        </li>
      ))}
    </ol>
  );
}

function CopyPnr({ pnr }: { pnr: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        void navigator.clipboard?.writeText(pnr);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-200 hover:text-white"
    >
      <Copy className="h-3.5 w-3.5" /> {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

export function BookingPage() {
  const { ref = '' } = useParams();
  const [query] = useSearchParams();
  const location = useLocation();
  const { meta } = useApp();
  const [b, setB] = useState<BookingSummary | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fareChange, setFareChange] = useState<{ previousTotal: number; newTotal: number } | null>(
    (location.state as { reservationError?: { code: string; details?: any } } | null)?.reservationError?.code === 'FARE_CHANGED' ? (location.state as any).reservationError.details : null,
  );
  const [reserveError] = useState<string | null>((location.state as any)?.reservationError && (location.state as any).reservationError.code !== 'FARE_CHANGED' ? (location.state as any).reservationError.message : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const verifyTicks = useRef(0);
  const countdown = useCountdown(b && ['RESERVED', 'PAYMENT_FAILED', 'PAYMENT_PENDING'].includes(b.status) ? b.holdExpiresAt : null);
  const paymentParam = query.get('payment');

  const load = useCallback(async () => {
    try {
      const r = await api.booking(ref);
      setB(r.booking);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof ApiError ? e : new ApiError(0, 'ERROR', 'Could not load booking'));
    }
  }, [ref]);

  useEffect(() => {
    void load();
  }, [load]);

  // Poll while something is in flight. For pending payments ask the server to re-verify with the gateway.
  useEffect(() => {
    if (!b || !POLL_STATUSES.has(b.status)) return;
    const t = setTimeout(async () => {
      try {
        if (b.status === 'PAYMENT_PENDING' && verifyTicks.current++ % 2 === 0) setB((await api.verifyPayment(ref)).booking);
        else await load();
      } catch {
        /* keep polling */
      }
    }, 3000);
    return () => clearTimeout(t);
  }, [b, load, ref]);

  // Only gateways that can charge the booking's currency (eSewa / Khalti are NPR only).
  const methods = (meta?.paymentMethods ?? []).filter((m) => !m.currencies || !b || m.currencies.includes(b.currency));
  const groups = (['nepal', 'international'] as const)
    .map((g) => ({ id: g, title: g === 'nepal' ? 'Pay in Nepal' : 'International payments', items: methods.filter((m) => (METHOD_INFO[m.code]?.group ?? 'international') === g) }))
    .filter((g) => g.items.length);
  // Keep the selection valid when the admin disables a method or the currency changes.
  useEffect(() => {
    if (methods.length && !methods.some((m) => m.code === method)) setMethod(methods[0].code);
    if (!methods.length && method) setMethod(null);
  }, [methods, method]);

  const act = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      const err = e instanceof ApiError ? e : null;
      if (err?.code === 'FARE_CHANGED') setFareChange(err.details as never);
      setActionError(err?.message ?? 'Something went wrong');
      await load();
    } finally {
      setBusy(null);
    }
  };

  if (loadError) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Alert tone="error" title="Booking not found" action={<Link to="/manage" className="font-semibold underline">Find your booking</Link>}>
          {loadError.status === 404 ? 'Look up your booking with its reference and email to view it on this device.' : loadError.message}
        </Alert>
      </div>
    );
  }
  if (!b) {
    return (
      <div className="flex justify-center py-28">
        <Spinner label="Loading your booking" />
      </div>
    );
  }

  const ticketed = b.status === 'TICKETED' || b.status === 'CANCELLATION_REQUESTED';
  const payable = ['RESERVED', 'PAYMENT_FAILED', 'PAYMENT_PENDING'].includes(b.status) && !countdown?.expired;
  const issuing = ['PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING'].includes(b.status);
  const stepIndex = ticketed || issuing ? 4 : 3;
  const paxCount = b.passengers.length;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="no-print mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-ink-faint">eYatra booking reference</p>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-extrabold tracking-wider text-ink sm:text-3xl">{b.reference}</h1>
            <StatusPill status={b.status} label={b.statusLabel} />
          </div>
        </div>
        <Stepper current={stepIndex as 3 | 4} className="w-full sm:w-auto" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-5">
          <Card className="no-print p-4 sm:p-5">
            <ConfirmationTrack b={b} />
          </Card>

          {actionError && <Alert tone="error">{actionError}</Alert>}
          {reserveError && b.status === 'FAILED' && (
            <Alert tone="error" title="We couldn’t hold your seat" action={<Link to="/" className="font-semibold underline">Search again</Link>}>
              {reserveError}
            </Alert>
          )}
          {paymentParam === 'failed' && b.status === 'PAYMENT_FAILED' && (
            <Alert tone="error" title="Payment was not completed">
              The provider reported the payment as unsuccessful, so no money was taken by eYatra. You can try again, or choose another method, while your seat is on hold.
            </Alert>
          )}
          {paymentParam === 'cancelled' && payable && (
            <Alert tone="warning" title="You cancelled the payment">
              Nothing was charged. Your seat is still on hold — choose a payment method below when you’re ready.
            </Alert>
          )}
          {paymentParam === 'error' && !ticketed && !issuing && (
            <Alert tone="warning" title="We couldn’t confirm your payment yet">
              If you completed a payment, don’t pay again — it can take a few minutes and this page updates automatically. If money left your account and nothing changes, contact eYatra support with reference {b.reference}.
            </Alert>
          )}
          {paymentParam === 'pending' && b.status === 'PAYMENT_PENDING' && (
            <Alert tone="info" title="Payment is being processed">
              The provider hasn’t confirmed your payment yet. Please don’t pay again — this page updates automatically.
            </Alert>
          )}

          {/* -------- fare change / not yet reserved -------- */}
          {b.status === 'PASSENGER_DETAILS_SUBMITTED' && (
            <Alert
              tone="warning"
              title={fareChange ? 'The airline changed the fare' : 'Your seat is not on hold yet'}
              action={
                <div className="flex flex-wrap gap-2">
                  <Button variant="accent" loading={busy === 'reserve'} onClick={() => act('reserve', async () => { setB((await api.reserve(b.reference)).booking); setFareChange(null); })}>
                    {fareChange ? `Accept ${money(fareChange.newTotal, b.currency)} & hold seat` : 'Hold my seat'}
                  </Button>
                  <Button variant="secondary" loading={busy === 'cancel'} onClick={() => act('cancel', async () => setB((await api.cancel(b.reference, 'Declined')).booking))}>
                    Cancel
                  </Button>
                </div>
              }
            >
              {fareChange ? (
                <>
                  Previous total {money(fareChange.previousTotal, b.currency)} → new total <b>{money(fareChange.newTotal, b.currency)}</b>. Nothing has been charged.
                </>
              ) : (
                'We need to confirm availability with the airline before you can pay.'
              )}
            </Alert>
          )}

          {/* -------- payment -------- */}
          {payable && (
            <Card as="section" className="no-print overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-cloud px-5 py-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Reservation confirmed · not yet ticketed</p>
                  <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
                    <Wallet className="h-5 w-5 text-brand-600" /> Complete payment · {money(b.totalAmount, b.currency)}
                  </h2>
                </div>
                {countdown && (
                  <span className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold tabular', countdown.urgent ? 'bg-rhodo-50 text-rhodo-700' : 'bg-marigold-50 text-marigold-700')} aria-live="polite">
                    <Clock className="h-4 w-4" aria-hidden /> Seat held for {countdown.label}
                  </span>
                )}
              </div>
              <div className="p-5">
                {b.status === 'PAYMENT_PENDING' && (
                  <Alert tone="info" title="Waiting for payment confirmation" className="mb-4">
                    If you’ve completed payment, we’re confirming it with the provider — this page updates automatically. Please don’t pay twice.
                  </Alert>
                )}
                {methods.length === 0 ? (
                  <Alert tone="warning" title="Online payment is not available">
                    {b.currency !== 'NPR'
                      ? `We can't take ${b.currency} payments online yet. Your seat is held — please contact eYatra support to pay and complete this booking.`
                      : 'No payment provider is configured. Please contact eYatra support to complete this booking.'}
                  </Alert>
                ) : (
                  <>
                    <p className="mb-3 text-sm font-semibold text-ink-soft">Choose a payment method</p>
                    <div role="radiogroup" aria-label="Payment method" className="space-y-5">
                      {groups.map((g) => (
                        <div key={g.id}>
                          {groups.length > 1 && <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-faint">{g.title}</p>}
                          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                            {g.items.map((m) => {
                              const info = METHOD_INFO[m.code];
                              const on = method === m.code;
                              return (
                                <button key={m.code} type="button" role="radio" aria-checked={on} disabled={!!busy} onClick={() => setMethod(m.code)} className={cx('flex items-center gap-3 rounded-2xl p-3.5 text-left ring-1 transition-all disabled:opacity-60', on ? 'bg-brand-50/50 ring-2 ring-brand-500' : 'ring-line hover:ring-brand-300')}>
                                  <PaymentLogo code={m.code} />
                                  <span className="min-w-0 flex-1">
                                    <span className="block font-bold text-ink">{info?.name ?? m.name}</span>
                                    <span className="block text-xs text-ink-faint">{info?.sub ?? 'Secure online payment'}</span>
                                    {m.networks && m.networks.length > 0 && <span className="mt-0.5 block truncate text-[11px] font-semibold text-ink-soft">{m.networks.map(networkLabel).join(' · ')}</span>}
                                    {m.environment !== 'production' && <span className="mt-0.5 inline-block rounded bg-marigold-50 px-1.5 text-[10px] font-bold uppercase tracking-wide text-marigold-700">{m.environment === 'sandbox' || m.environment === 'uat' ? 'Test mode' : m.environment}</span>}
                                  </span>
                                  <span className={cx('h-5 w-5 shrink-0 rounded-full ring-2', on ? 'bg-brand-600 ring-brand-600 [box-shadow:inset_0_0_0_3px_white]' : 'ring-line-strong')} />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                    {b.currency === 'NPR' && <p className="mt-3 text-xs text-ink-faint">International cards, PayPal and Stripe are available for fares quoted in USD (foreign nationals).</p>}
                    {b.currency !== 'NPR' && <p className="mt-3 text-xs text-ink-faint">eSewa, Khalti and ConnectIPS take NPR only, so they are not offered for {b.currency} fares.</p>}
                    <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="flex items-start gap-2 text-xs text-ink-faint">
                        <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" /> You’ll be redirected to {method ? methodName(method) : 'the provider'} to pay securely — card and bank details never touch eYatra. Your ticket is issued only after we verify the payment with them directly.
                      </p>
                      <Button variant="accent" size="lg" disabled={!method} loading={!!busy && busy.startsWith('pay-')} onClick={() => method && act(`pay-${method}`, async () => goToGateway((await api.pay(b.reference, method)).initiation))} className="shrink-0">
                        {busy?.startsWith('pay-') ? `Redirecting to ${methodName(method ?? '')}…` : `Pay ${money(b.totalAmount, b.currency)}${method ? ` with ${methodName(method)}` : ''}`}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </Card>
          )}

          {countdown?.expired && ['RESERVED', 'PAYMENT_FAILED'].includes(b.status) && (
            <Alert tone="error" title="Your seat hold has expired" action={<Link to="/" className="font-semibold underline">Search again</Link>}>
              The airline released the seat. No payment was taken.
            </Alert>
          )}
          {b.status === 'EXPIRED' && (
            <Alert tone="error" title="Your seat hold has expired" action={<Link to="/" className="font-semibold underline">Search again</Link>}>
              {b.payments.some((p) => p.status === 'SUCCESS') ? 'A payment was received after expiry — our team will refund it.' : 'The airline released the seat. No payment was taken.'}
            </Alert>
          )}

          {issuing && (
            <Card className="flex items-start gap-4 p-5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50">
                <Loader2 className="h-6 w-6 animate-spin text-brand-600" aria-hidden />
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Payment confirmed</p>
                <p className="text-lg font-bold text-ink">Issuing your e-ticket…</p>
                <p className="mt-0.5 text-sm text-ink-soft">We’re waiting for {b.segments[0]?.airlineName} to confirm. This usually takes under a minute. You can safely close this page and find it later under Manage booking.</p>
              </div>
            </Card>
          )}
          {b.status === 'TICKETING_FAILED' && (
            <Alert tone="error" title="Your payment is safe — ticketing needs attention">
              The airline didn’t confirm your ticket automatically. Our operations team has been alerted and will either issue it or refund you in full. Reference: {b.reference}.
            </Alert>
          )}

          {/* -------- ticketed: boarding-pass style confirmation -------- */}
          {ticketed && (
            <section className="overflow-hidden rounded-[28px] bg-brand-900 text-white shadow-[var(--shadow-float)]">
              <div className="flex flex-wrap items-center justify-between gap-4 p-6">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="h-10 w-10 text-emerald-300" aria-hidden />
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">Ticket issued</p>
                    <p className="text-xl font-extrabold">You’re booked! Have a great flight.</p>
                    <p className="text-sm text-brand-200">{b.ticketEmailSent ? `E-ticket emailed to ${b.contact.email}` : 'Download your e-ticket and keep it with you when you travel.'}</p>
                  </div>
                </div>
                {b.pnr && (
                  <div className="rounded-2xl bg-white/10 px-5 py-3 text-right ring-1 ring-white/15">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-brand-200">Airline PNR</p>
                    <p className="font-mono text-3xl font-extrabold tracking-[0.2em]">{b.pnr}</p>
                    <CopyPnr pnr={b.pnr} />
                  </div>
                )}
              </div>
              <div className="relative border-t border-dashed border-white/25 bg-brand-950/40 p-6">
                <span className="absolute -left-3 -top-3 h-6 w-6 rounded-full bg-cloud" aria-hidden />
                <span className="absolute -right-3 -top-3 h-6 w-6 rounded-full bg-cloud" aria-hidden />
                <ul className="grid gap-2 text-sm sm:grid-cols-2">
                  {b.passengers.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2">
                      <span className="font-semibold uppercase">
                        {p.title} {p.firstName} {p.lastName}
                      </span>
                      <span className="font-mono text-xs text-brand-200">{p.tickets.map((t) => t.ticketNumber ?? 'Issued').join(' · ') || '—'}</span>
                    </li>
                  ))}
                </ul>
                <div className="no-print mt-5 flex flex-wrap gap-2">
                  <ButtonLink href={eticketUrl(b.reference)} variant="accent">
                    <Download className="h-4 w-4" /> Download e-ticket
                  </ButtonLink>
                  {b.capabilities.invoiceDownload && (
                    <ButtonLink href={invoiceUrl(b.reference)} className="bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20">
                      <FileText className="h-4 w-4" /> Airline invoice
                    </ButtonLink>
                  )}
                  <Button className="bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20" onClick={() => window.print()}>
                    <Printer className="h-4 w-4" /> Print
                  </Button>
                </div>
              </div>
            </section>
          )}

          {/* -------- itinerary & passengers -------- */}
          <Card as="section" className="p-5 sm:p-6">
            <h2 className="mb-4 flex items-center gap-2 font-bold text-ink">
              <Plane className="h-5 w-5 text-brand-600" /> Itinerary
            </h2>
            <div className="space-y-3">
              {b.segments.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center gap-4 rounded-2xl bg-cloud p-4 ring-1 ring-line">
                  <AirlineLogo code={s.flightNumber.split(' ')[0] || 'U4'} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="font-extrabold text-ink">
                      {s.origin} <span className="tabular">{s.departureTime ?? ''}</span> <span className="text-ink-faint">→</span> {s.destination} <span className="tabular">{s.arrivalTime ?? ''}</span>
                    </p>
                    <p className="text-sm text-ink-soft">
                      {fmtDate(s.departureDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {s.airlineName} {s.flightNumber}
                      {s.fareClass ? ` · Class ${s.fareClass}` : ''}
                    </p>
                  </div>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-ink-soft ring-1 ring-line">{s.direction === 'OUTBOUND' ? 'Depart' : 'Return'}</span>
                </div>
              ))}
            </div>
            <h3 className="mb-2 mt-6 font-bold text-ink">Passengers</h3>
            <ul className="divide-y divide-line">
              {b.passengers.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <span className="flex items-center gap-2 font-semibold text-ink">
                    <UserRound className="h-4 w-4 text-ink-faint" /> {p.title} {p.firstName} {p.lastName} <span className="font-normal text-ink-faint">· {p.paxType === 'ADULT' ? 'Adult' : 'Child'}</span>
                  </span>
                  <span className={cx('font-mono text-xs', p.tickets.length ? 'text-emerald-700' : 'text-ink-faint')}>{p.tickets.length ? p.tickets.map((t) => t.ticketNumber ?? 'Issued').join(', ') : 'Not ticketed yet'}</span>
                </li>
              ))}
            </ul>
          </Card>

          {b.cancellation && (
            <Alert tone={b.cancellation.status === 'REJECTED' ? 'error' : 'info'} title={`Cancellation ${b.cancellation.status.toLowerCase()}`}>
              {b.cancellation.status === 'REQUESTED' ? 'Our team is processing your request with the airline. Refunds follow airline fare rules.' : b.cancellation.reason}
            </Alert>
          )}
          {b.refund && (
            <Alert tone={b.refund.status === 'PROCESSED' ? 'success' : 'info'} title={`Refund ${b.refund.status === 'PROCESSED' ? 'sent' : 'in progress'}`}>
              {money(b.refund.amount, b.currency)} to your original payment method.
            </Alert>
          )}

          {/* -------- cancel -------- */}
          {['PASSENGER_DETAILS_SUBMITTED', 'RESERVED', 'PAYMENT_FAILED', 'TICKETED'].includes(b.status) && (
            <div className="no-print">
              {!cancelOpen ? (
                <button onClick={() => setCancelOpen(true)} className="text-sm font-semibold text-ink-soft underline hover:text-rhodo-600">
                  {b.status === 'TICKETED' ? 'Request cancellation' : 'Cancel this booking'}
                </button>
              ) : (
                <Card className="p-5">
                  <p className="font-bold text-ink">{b.status === 'TICKETED' ? 'Request cancellation' : 'Cancel booking?'}</p>
                  <p className="mt-1 text-sm text-ink-soft">
                    {b.status === 'TICKETED' ? `${b.segments[0]?.airlineName} doesn’t support instant online cancellation. We’ll process your request with the airline; refund depends on fare rules.` : 'Nothing has been charged. Your seat hold will be released.'}
                  </p>
                  <label htmlFor="reason" className="mt-3 block text-sm font-medium text-ink-soft">
                    Reason (optional)
                  </label>
                  <textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className="mt-1 w-full rounded-xl border border-line-strong p-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100" rows={2} />
                  <div className="mt-3 flex gap-2">
                    <Button variant="danger" loading={busy === 'cancel'} onClick={() => act('cancel', async () => { setB((await api.cancel(b.reference, reason)).booking); setCancelOpen(false); })}>
                      Confirm
                    </Button>
                    <Button variant="ghost" onClick={() => setCancelOpen(false)}>
                      Keep booking
                    </Button>
                  </div>
                </Card>
              )}
            </div>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card className="p-5">
            <h2 className="mb-3 font-bold text-ink">
              Fare breakdown <span className="text-sm font-normal text-ink-faint">· {paxCount} traveller{paxCount > 1 ? 's' : ''}</span>
            </h2>
            <FareTable breakdown={b.fareBreakdown} total={b.totalAmount} currency={b.currency} />
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 font-bold text-ink">Payment details</h2>
            {b.payments.length === 0 ? (
              <p className="text-sm text-ink-faint">No payment yet.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {b.payments.map((p) => (
                  <li key={p.id} className="rounded-xl bg-cloud p-3 ring-1 ring-line">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-ink">{methodName(p.gateway)}</span>
                      <StatusPill status={p.status} />
                    </div>
                    <p className="mt-1 text-xs text-ink-faint">
                      {money(p.amount, p.currency)} · {new Date(p.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                    <p className="font-mono text-[11px] text-ink-faint">{p.reference}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="space-y-1.5 p-5 text-sm text-ink-soft">
            <p className="mb-2 font-bold text-ink">Contact</p>
            <p className="flex items-center gap-2">
              <UserRound className="h-4 w-4 text-ink-faint" /> {b.contact.name}
            </p>
            <p className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-ink-faint" /> {b.contact.phone}
            </p>
            <p className="flex items-center gap-2 break-all">
              <Mail className="h-4 w-4 shrink-0 text-ink-faint" /> {b.contact.email}
            </p>
          </Card>
        </aside>
      </div>
    </div>
  );
}
