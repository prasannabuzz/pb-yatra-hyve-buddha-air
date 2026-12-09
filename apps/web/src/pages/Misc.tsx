import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, CheckCircle2, Clock, Eye, EyeOff, KeyRound, LifeBuoy, Mail, Phone, Plane, PlaneTakeoff, Search, ShieldCheck, Ticket, UserRound } from 'lucide-react';
import type { Airport, BookingSummary } from '@eyatra/shared';
import { DemoTag, Logo, StatusPill, cx } from '@eyatra/ui';
import { Alert, Button, Card, EmptyState, Field, Input, Segmented, Select, Skeleton } from '../components/ui';
import { HeroBackdrop } from '../components/Artwork';
import { useApp } from '../lib/app-context';
import { api, ApiError } from '../lib/api';
import { cms, useCms, useContact, useSeo } from '../lib/cms';
import { FaqList } from '../components/CmsBlocks';
import { isDemo } from '../lib/mode';
import { BookingRow } from './Manage';

/* ============================================================ flight status */

type StatusResult = Awaited<ReturnType<typeof api.flightStatus>>;

export function FlightStatusPage() {
  const { airports } = useApp();
  const [from, setFrom] = useState('KTM');
  const [to, setTo] = useState('');
  const [data, setData] = useState<StatusResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!from || !to || from === to) return setError('Choose two different airports.');
    setBusy(true);
    setError(null);
    try {
      setData(await api.flightStatus(from, to));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load status');
      setData(null);
    } finally {
      setBusy(false);
    }
  };
  const opts = (exclude: string) =>
    airports
      .filter((a: Airport) => a.code !== exclude)
      .map((a) => (
        <option key={a.code} value={a.code}>
          {a.name} ({a.code})
        </option>
      ));

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-600">Flight status</p>
      <h1 className="mt-1 text-3xl font-extrabold text-ink">Is my flight on time?</h1>
      <p className="mt-1 text-ink-soft">Today’s departure information, straight from the airline.</p>
      <Card className="mt-6 p-5">
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="From" htmlFor="fs-from">
            <Select id="fs-from" value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Select</option>
              {opts(to)}
            </Select>
          </Field>
          <Field label="To" htmlFor="fs-to">
            <Select id="fs-to" value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Select</option>
              {opts(from)}
            </Select>
          </Field>
          <Button type="submit" size="lg" className="h-12" loading={busy}>
            <Search className="h-4 w-4" /> Check status
          </Button>
        </form>
      </Card>
      {error && <Alert tone="error" className="mt-4">{error}</Alert>}
      {data && (
        <div className="mt-6 space-y-4">
          {data.results.map((r) => (
            <Card key={r.airline} className="overflow-hidden">
              <p className="border-b border-line bg-cloud px-5 py-3 font-bold text-ink">{r.airline}</p>
              {r.flights.length === 0 ? (
                <p className="p-5 text-sm text-ink-soft">No status information for this route right now.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {r.flights.map((f, i) => {
                    const late = /delay|cancel/i.test(f.status ?? '');
                    return (
                      <li key={`${f.flightNumber}-${i}`} className="grid grid-cols-[1fr_auto] items-center gap-2 px-5 py-4 sm:grid-cols-[140px_1fr_auto]">
                        <span className="flex items-center gap-2 font-extrabold text-ink">
                          <PlaneTakeoff className="h-4 w-4 text-brand-600" /> {f.flightNumber ?? '—'}
                        </span>
                        <span className="order-3 col-span-2 text-sm text-ink-soft sm:order-none sm:col-span-1">
                          <Clock className="mr-1 inline h-3.5 w-3.5" /> Scheduled <b className="tabular text-ink">{f.scheduledDeparture ?? '—'}</b>
                          {f.estimatedDeparture && f.estimatedDeparture !== f.scheduledDeparture && (
                            <>
                              {' '}
                              · Estimated <b className="tabular text-marigold-700">{f.estimatedDeparture}</b>
                            </>
                          )}
                          {f.remarks && <span className="block text-xs text-ink-faint">{f.remarks}</span>}
                        </span>
                        <StatusPill status={late ? 'DEGRADED' : 'OPERATIONAL'} label={f.status ?? 'Unknown'} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

/* ================================================================== auth */

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto grid min-h-[calc(100vh-12rem)] max-w-6xl items-stretch gap-0 px-4 py-8 sm:px-6 lg:grid-cols-2 lg:py-12">
      <div className="relative hidden overflow-hidden rounded-l-[32px] lg:block">
        <HeroBackdrop />
        <div className="relative flex h-full flex-col justify-between p-10 text-white">
          <Logo light />
          <div>
            <p className="text-3xl font-extrabold leading-tight">Every trip across Nepal, in one place.</p>
            <ul className="mt-6 space-y-3 text-sm text-brand-100">
              {['Save traveller details for faster checkout', 'See every booking, ticket and payment', 'Get e-tickets and schedule updates by email'].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-marigold-300" /> {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <div className="flex items-center rounded-[32px] bg-white p-6 ring-1 ring-line sm:p-10 lg:rounded-l-none">
        <div className="mx-auto w-full max-w-sm">
          <h1 className="text-2xl font-extrabold text-ink sm:text-3xl">{title}</h1>
          <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>
          <div className="mt-7">{children}</div>
          {footer && <div className="mt-6 text-center text-sm text-ink-soft">{footer}</div>}
        </div>
      </div>
    </div>
  );
}

function PasswordInput({ id, value, onChange, autoComplete, minLength }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string; minLength?: number }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} required minLength={minLength} className="pr-11" />
      <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-ink-faint hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function OtpInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  // Latest value, updated synchronously so fast typing doesn't read a stale prop between renders.
  const latest = useRef(value);
  latest.current = value;
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '');
  const put = (i: number, typed: string) => {
    const cur = latest.current.padEnd(6, ' ').split('');
    typed.split('').forEach((c, k) => i + k < 6 && (cur[i + k] = c));
    const next = cur.join('').replace(/\s+$/, '').replace(/ /g, '');
    latest.current = next;
    onChange(next);
    refs.current[Math.min(5, i + typed.length)]?.focus();
  };
  return (
    <div className="flex justify-between gap-2" role="group" aria-label="One-time code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1}`}
          value={d}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const raw = e.target.value.replace(/\D/g, '');
            if (!raw) {
              const cur = latest.current.split('');
              cur.splice(i, 1);
              latest.current = cur.join('');
              return onChange(latest.current);
            }
            // A box that already had a digit gets the newly typed one; autofill may deliver the whole code at once.
            put(i, raw.length > 1 && raw.startsWith(d) && d ? raw.slice(1) : raw);
          }}
          onKeyDown={(e) => e.key === 'Backspace' && !d && i > 0 && refs.current[i - 1]?.focus()}
          onPaste={(e) => {
            e.preventDefault();
            onChange(e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6));
          }}
          className="h-14 w-full rounded-xl border border-line-strong text-center text-xl font-extrabold tabular focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100"
        />
      ))}
    </div>
  );
}

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { user, refreshUser } = useApp();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '', fullName: '', phone: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/account" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') await api.login(form.email, form.password);
      else await api.register({ email: form.email, password: form.password, fullName: form.fullName, phone: form.phone || undefined });
      await refreshUser();
      navigate('/account');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title={mode === 'login' ? 'Welcome back' : 'Create your account'}
      subtitle={mode === 'login' ? 'Log in to see all your trips in one place.' : 'Save your details and track every booking.'}
      footer={
        mode === 'login' ? (
          <>
            New to eYatra?{' '}
            <Link to="/register" className="font-bold text-brand-700">
              Create an account
            </Link>
          </>
        ) : (
          <>
            Already have an account?{' '}
            <Link to="/login" className="font-bold text-brand-700">
              Log in
            </Link>
          </>
        )
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {mode === 'register' && (
          <Field label="Full name" htmlFor="a-name">
            <Input id="a-name" autoComplete="name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
          </Field>
        )}
        <Field label="Email" htmlFor="a-email">
          <Input id="a-email" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        </Field>
        <Field label="Password" htmlFor="a-pass" hint={mode === 'register' ? 'At least 10 characters' : undefined}>
          <PasswordInput id="a-pass" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={form.password} onChange={(v) => setForm({ ...form, password: v })} minLength={mode === 'register' ? 10 : 1} />
        </Field>
        {mode === 'login' && (
          <div className="-mt-1 text-right">
            <Link to="/forgot-password" className="text-sm font-semibold text-brand-700">
              Forgot password?
            </Link>
          </div>
        )}
        {mode === 'register' && (
          <Field label="Mobile (optional)" htmlFor="a-phone" hint="For flight-change alerts by SMS">
            <Input id="a-phone" type="tel" autoComplete="tel" placeholder="98XXXXXXXX" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {mode === 'login' ? 'Log in' : 'Create account'}
        </Button>
        {isDemo() && mode === 'login' && <p className="text-center text-xs text-ink-faint">Demo: any email and password works, e.g. demo@eyatra.test.</p>}
        <p className="flex items-center justify-center gap-1.5 pt-1 text-xs text-ink-faint">
          <ShieldCheck className="h-3.5 w-3.5" /> Your details are encrypted and never shared.
        </p>
      </form>
    </AuthShell>
  );
}

/**
 * Password reset with OTP. The eYatra API has no reset/OTP endpoint yet, so
 * in live mode this explains the alternative; the full flow runs in preview.
 */
function SupportLine() {
  const c = useContact();
  return <>{c.phoneDisplay || c.email ? `Contact support${c.phoneDisplay ? ` on ${c.phoneDisplay}` : ''}${c.email ? ` or ${c.email}` : ''}.` : 'Contact eYatra support.'}</>;
}

export function ForgotPasswordPage() {
  const [step, setStep] = useState<'email' | 'otp' | 'reset' | 'done'>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [ttl, setTtl] = useState(15);
  const demo = isDemo();
  useEffect(() => {
    if (!seconds) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const sendCode = () =>
    run(async () => {
      const r = await api.forgotPassword(email.trim());
      setTtl(r.expiresInMinutes);
      setOtp('');
      setStep('otp');
      setSeconds(30);
    });

  const titles = {
    email: ['Forgot your password?', 'Enter the email for your eYatra account and we’ll send a 6-digit code.'],
    otp: ['Enter verification code', `If ${email || 'that email'} has an eYatra account, we’ve sent a code. It expires in ${ttl} minutes.`],
    reset: ['Choose a new password', 'Use at least 10 characters.'],
    done: ['Password updated', 'You can now log in with your new password.'],
  } as const;
  return (
    <AuthShell title={titles[step][0]} subtitle={titles[step][1]} footer={<Link to="/login" className="inline-flex items-center gap-1 font-bold text-brand-700"><ArrowLeft className="h-4 w-4" /> Back to log in</Link>}>
      {demo && (
        <div className="mb-4">
          <DemoTag>Demo flow — no email or SMS is sent</DemoTag>
        </div>
      )}
      {step === 'email' && (
        <form onSubmit={(e) => (e.preventDefault(), /^\S+@\S+\.\S+$/.test(email.trim()) ? sendCode() : setError('Enter a valid email'))} className="space-y-4">
          <Field label="Email" htmlFor="fp-email" error={error}>
            <Input id="fp-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} invalid={!!error} />
          </Field>
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            <Mail className="h-4 w-4" /> {busy ? 'Sending…' : 'Send code'}
          </Button>
          <p className="text-xs text-ink-faint">
            No access to that email? <SupportLine />
          </p>
        </form>
      )}
      {step === 'otp' && (
        <form onSubmit={(e) => (e.preventDefault(), run(async () => (await api.verifyResetCode(email.trim(), otp), setStep('reset'))))} className="space-y-4">
          <OtpInput value={otp} onChange={setOtp} />
          {error && <p className="text-sm font-medium text-rhodo-600">{error}</p>}
          {demo && <p className="text-xs text-ink-faint">Demo code: <b className="font-mono">246810</b></p>}
          <Button type="submit" size="lg" className="w-full" disabled={otp.length < 6 || busy}>
            <KeyRound className="h-4 w-4" /> {busy ? 'Checking…' : 'Verify'}
          </Button>
          <button type="button" disabled={seconds > 0 || busy} onClick={sendCode} className="w-full text-sm font-semibold text-brand-700 disabled:text-ink-faint">
            {seconds ? `Resend code in ${seconds}s` : 'Resend code'}
          </button>
        </form>
      )}
      {step === 'reset' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pw.length < 10) return setError('Use at least 10 characters');
            run(async () => (await api.resetPassword(email.trim(), otp, pw), setStep('done')));
          }}
          className="space-y-4"
        >
          <Field label="New password" htmlFor="fp-pw" error={error}>
            <PasswordInput id="fp-pw" value={pw} onChange={setPw} autoComplete="new-password" />
          </Field>
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? 'Updating…' : 'Update password'}
          </Button>
        </form>
      )}
      {step === 'done' && (
        <div className="text-center">
          <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
          <Link to="/login">
            <Button size="lg" className="mt-6 w-full">
              Log in
            </Button>
          </Link>
        </div>
      )}
    </AuthShell>
  );
}

/* =============================================================== account */

export function AccountPage() {
  const { user, logout } = useApp();
  const [list, setList] = useState<BookingSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'upcoming' | 'all' | 'profile'>('upcoming');
  useEffect(() => {
    if (!user) return;
    api
      .myBookings()
      .then((r) => setList(r.bookings))
      .catch((e) => setError(e.message));
  }, [user]);
  if (!user) return <Navigate to="/login" replace />;
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = list?.filter((b) => (b.segments[0]?.departureDate ?? '') >= today && !['CANCELLED', 'EXPIRED', 'FAILED', 'REFUNDED'].includes(b.status)) ?? null;
  const shown = tab === 'upcoming' ? upcoming : list;
  const initials = user.fullName.split(' ').map((w) => w[0]).slice(0, 2).join('');

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center gap-5 rounded-[28px] bg-brand-900 p-6 text-white sm:p-8">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-marigold-400 text-xl font-extrabold text-ink">{initials}</span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wider text-brand-200">My eYatra</p>
          <h1 className="text-2xl font-extrabold">Namaste, {user.fullName.split(' ')[0]}</h1>
          <p className="truncate text-sm text-brand-200">{user.email}</p>
        </div>
        <div className="flex gap-6 text-center">
          <div>
            <p className="text-2xl font-extrabold">{upcoming?.length ?? '–'}</p>
            <p className="text-xs text-brand-200">Upcoming</p>
          </div>
          <div>
            <p className="text-2xl font-extrabold">{list?.filter((b) => b.status === 'TICKETED').length ?? '–'}</p>
            <p className="text-xs text-brand-200">Ticketed</p>
          </div>
        </div>
      </div>

      <div className="mt-6">
        <Segmented
          label="Account sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'upcoming', label: 'Upcoming trips' },
            { value: 'all', label: 'All bookings' },
            { value: 'profile', label: 'Profile' },
          ]}
        />
      </div>

      <div className="mt-5 space-y-3">
        {tab === 'profile' ? (
          <Card className="p-6">
            <h2 className="mb-4 font-bold text-ink">Personal details</h2>
            <dl className="grid gap-4 sm:grid-cols-2">
              {[
                ['Full name', user.fullName, UserRound],
                ['Email', user.email, Mail],
                ['Mobile', user.phone ?? 'Not added', Phone],
                ['Account type', 'Customer', BadgeCheck],
              ].map(([k, v, Icon]) => {
                const I = Icon as typeof Mail;
                return (
                  <div key={k as string} className="rounded-2xl bg-cloud p-4 ring-1 ring-line">
                    <dt className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink-faint">
                      <I className="h-3.5 w-3.5" /> {k as string}
                    </dt>
                    <dd className="mt-1 font-semibold text-ink">{v as string}</dd>
                  </div>
                );
              })}
            </dl>
            <p className="mt-4 text-xs text-ink-faint">To change your name or email, contact support — names on existing tickets can’t be changed online.</p>
            <Button variant="secondary" className="mt-5" onClick={() => void logout()}>
              Sign out
            </Button>
          </Card>
        ) : (
          <>
            {error && <Alert tone="error">{error}</Alert>}
            {shown === null && !error && (
              <>
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
              </>
            )}
            {shown?.length === 0 && (
              <EmptyState icon={<Plane className="h-6 w-6" />} title={tab === 'upcoming' ? 'No upcoming trips' : 'No bookings yet'} action={<Link to="/"><Button>Search flights</Button></Link>}>
                Bookings you make while logged in appear here.
              </EmptyState>
            )}
            {shown?.map((b) => <BookingRow key={b.reference} b={b} />)}
          </>
        )}
      </div>
    </div>
  );
}

/* ================================================================== help */

export function HelpPage() {
  const c = useContact();
  const { data } = useCms(() => cms.page('faqs'), []);
  const faq = data?.page.data.faqItems ?? [];
  useSeo({ title: 'Help centre', description: 'Answers about baggage, tickets, ID, check-in, cancellations and refunds, plus how to reach eYatra support.' });
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-600">Help centre</p>
      <h1 className="mt-1 text-3xl font-extrabold text-ink">How can we help?</h1>
      <div id="contact" className="mt-6 grid gap-3 sm:grid-cols-3">
        {[
          c.phoneDisplay && { Icon: Phone, t: `Call ${c.hours}`, v: c.phoneDisplay, href: c.phoneHref || undefined },
          c.email && { Icon: Mail, t: 'Email', v: c.email, href: `mailto:${c.email}` },
          { Icon: Ticket, t: 'Self-service', v: 'Manage booking', href: undefined },
        ]
          .filter((x): x is { Icon: typeof Phone; t: string; v: string; href: string | undefined } => !!x)
          .map(({ Icon, t, v, href }) => {
            const inner = (
              <>
                <Icon className="h-6 w-6 text-brand-700" />
                <span className="min-w-0">
                  <span className="block text-xs text-ink-faint">{t}</span>
                  <span className="block truncate font-bold text-ink">{v}</span>
                </span>
              </>
            );
            return href ? (
              <a key={t} href={href} className="flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-line hover:ring-brand-300">
                {inner}
              </a>
            ) : (
              <Link key={t} to="/manage" className="flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-line hover:ring-brand-300">
                {inner}
              </Link>
            );
          })}
      </div>
      {faq.length > 0 && (
        <>
          <h2 className="mb-3 mt-10 text-xl font-bold text-ink">Frequently asked questions</h2>
          <FaqList items={faq} initialOpen={0} />
        </>
      )}
      <div className="mt-10 grid gap-4 text-sm text-ink-soft sm:grid-cols-3">
        {[
          ['/about-us', 'About eYatra', 'Who we are and how bookings work.'],
          ['/terms-and-conditions', 'Terms and conditions', 'The terms that apply to bookings made on eYatra.'],
          ['/privacy-policy', 'Privacy policy', 'How we use and protect your personal information.'],
          ['/cancellation-policy', 'Cancellation policy', 'How to cancel a flight booked on eYatra.'],
          ['/refund-policy', 'Refund policy', 'How refunds are processed.'],
          ['/contact-us', 'Contact us', 'Phone and email support.'],
        ].map(([to, t, sub]) => (
          <Link key={to} to={to} className="rounded-2xl bg-white p-5 ring-1 ring-line hover:ring-brand-300">
            <p className="flex items-center gap-2 font-bold text-ink">
              <LifeBuoy className="h-4 w-4 text-brand-600" /> {t}
            </p>
            <p className="mt-1">{sub}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}

export { NotFoundPage } from './Content';
