import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Download, FileSearch, Mail, Plane, Search, Ticket, Wallet, XCircle } from 'lucide-react';
import type { BookingSummary } from '@eyatra/shared';
import { StatusPill } from '@eyatra/ui';
import { Alert, Button, Card, EmptyState, Field, Input, Skeleton } from '../components/ui';
import { useApp } from '../lib/app-context';
import { api, ApiError } from '../lib/api';
import { fmtDate, money } from '../lib/format';
import { isDemo } from '../lib/mode';

export function BookingRow({ b }: { b: BookingSummary }) {
  const s = b.segments[0];
  return (
    <Link to={`/booking/${b.reference}`} className="group flex items-center gap-4 rounded-2xl border border-line bg-white p-4 transition-all hover:border-brand-300 hover:shadow-[var(--shadow-lift)]">
      <span className="hidden h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-brand-50 text-brand-800 sm:flex">
        {s ? (
          <>
            <span className="text-[10px] font-bold uppercase">{fmtDate(s.departureDate, { month: 'short' })}</span>
            <span className="text-lg font-extrabold leading-none">{fmtDate(s.departureDate, { day: 'numeric' })}</span>
          </>
        ) : (
          <Plane className="h-5 w-5" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-extrabold text-ink">
          {s ? `${s.origin} → ${s.destination}` : b.reference}
          {b.segments.length > 1 && <span className="ml-1 text-xs font-semibold text-ink-faint">· return</span>}
        </p>
        <p className="truncate text-sm text-ink-soft">
          {s && `${s.flightNumber} · ${s.departureTime ?? ''} · `}
          {b.reference}
          {b.pnr ? ` · PNR ${b.pnr}` : ''} · {money(b.totalAmount, b.currency)}
        </p>
      </div>
      <StatusPill status={b.status} label={b.statusLabel} className="hidden sm:inline-flex" />
      <ChevronRight className="h-5 w-5 text-ink-faint transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

export function ManagePage() {
  const navigate = useNavigate();
  const { user } = useApp();
  const [reference, setReference] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<BookingSummary[] | null>(null);

  useEffect(() => {
    api
      .recent()
      .then((r) => setRecent(r.bookings))
      .catch(() => setRecent([]));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const q = reference.trim().toUpperCase();
    const isRef = /^EY[A-Z0-9]{6}$/.test(q);
    const isPnr = /^[A-Z0-9]{5,8}$/.test(q) && !q.startsWith('EY');
    if (!isRef && !isPnr) return setError('Enter your eYatra reference (e.g. EY7K2M9Q) or airline PNR.');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter the email address used for the booking.');
    setBusy(true);
    try {
      const r = await api.lookup(q, email.trim());
      navigate(`/booking/${r.booking.reference}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Lookup failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <section className="bg-brand-900">
        <div className="mx-auto max-w-5xl px-4 pb-24 pt-12 text-center sm:px-6">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-marigold-300">Manage booking</p>
          <h1 className="mt-2 text-3xl font-extrabold text-white sm:text-4xl">Find your trip</h1>
          <p className="mx-auto mt-2 max-w-lg text-brand-200">View flight and passenger details, check booking and payment status, download your e-ticket or request a cancellation.</p>
        </div>
      </section>
      <div className="mx-auto -mt-16 max-w-3xl px-4 sm:px-6">
        <Card className="p-5 shadow-[var(--shadow-float)] sm:p-6">
          <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="Booking reference or PNR" htmlFor="ref">
              <Input id="ref" placeholder="EY7K2M9Q or K7Q2XP" value={reference} onChange={(e) => setReference(e.target.value)} autoCapitalize="characters" className="font-mono uppercase tracking-wider" />
            </Field>
            <Field label="Contact email" htmlFor="em">
              <Input id="em" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Button type="submit" size="lg" className="h-12" loading={busy}>
              <Search className="h-4 w-4" /> Find booking
            </Button>
          </form>
          {error && <Alert tone="error" className="mt-4">{error}</Alert>}
          {isDemo() && <p className="mt-3 text-xs text-ink-faint">Demo: try <b className="font-mono">EYDEMO01</b> or PNR <b className="font-mono">K7Q2XP</b> with <b>demo@eyatra.test</b>.</p>}
        </Card>

        <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { Icon: Ticket, t: 'Booking status' },
            { Icon: Download, t: 'Download e-ticket' },
            { Icon: Wallet, t: 'Payment details' },
            { Icon: XCircle, t: 'Request cancellation' },
          ].map(({ Icon, t }) => (
            <div key={t} className="flex flex-col items-center gap-2 rounded-2xl bg-white p-4 text-center ring-1 ring-line">
              <Icon className="h-5 w-5 text-brand-600" />
              <span className="text-xs font-semibold text-ink-soft">{t}</span>
            </div>
          ))}
        </div>

        <div className="mb-3 mt-10 flex items-center justify-between">
          <h2 className="font-bold text-ink">Bookings on this device</h2>
          {user && (
            <Link to="/account" className="text-sm font-bold text-brand-700">
              All my trips →
            </Link>
          )}
        </div>
        {recent === null ? (
          <div className="space-y-3">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : recent.length === 0 ? (
          <EmptyState icon={<FileSearch className="h-6 w-6" />} title="No bookings on this device yet">
            {user ? (
              <Link to="/account" className="font-semibold text-brand-700">
                See your account trips
              </Link>
            ) : (
              <>
                <Link to="/login" className="font-semibold text-brand-700">
                  Log in
                </Link>{' '}
                to see bookings from any device.
              </>
            )}
          </EmptyState>
        ) : (
          <div className="space-y-3">
            {recent.map((b) => (
              <BookingRow key={b.reference} b={b} />
            ))}
          </div>
        )}
        <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-ink-faint">
          <Mail className="h-3.5 w-3.5" /> Can’t find your reference? It’s in the confirmation email sent after booking.
        </p>
      </div>
    </div>
  );
}
