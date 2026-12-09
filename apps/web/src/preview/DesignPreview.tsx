import { ArrowRight, BarChart3, CheckCircle2, CreditCard, LayoutDashboard, Plane, Search, ShieldCheck, ShoppingBag, Smartphone, Ticket, Users } from 'lucide-react';
import { DemoTag, Logo, StatusPill } from '@eyatra/ui';
import { ADMIN_PREVIEW_BASE, CUSTOMER_PREVIEW_BASE } from '../lib/mode';
import { addDays, nepalToday } from '../lib/format';

const C = CUSTOMER_PREVIEW_BASE;
const A = ADMIN_PREVIEW_BASE;
const sample = `${C}/flights?from=KTM&to=PKR&date=${addDays(nepalToday(), 3)}&trip=O&nat=NP&ad=2&ch=0&inf=0`;

const SWATCHES = [
  ['Phewa teal', '#0B5D5B', 'Primary · navigation, selection'],
  ['Marigold', '#F4B43C', 'Accent · primary CTAs'],
  ['Sky', '#2F8FC4', 'Info · neutral highlights'],
  ['Rhododendron', '#D23B48', 'Danger · used sparingly'],
  ['Ink', '#121A24', 'Text · admin chrome'],
  ['Cloud', '#FAFBFC', 'Canvas'],
];

function Journey({ items }: { items: [string, string][] }) {
  return (
    <ol className="mt-5 space-y-1.5">
      {items.map(([label, href], i) => (
        <li key={label}>
          <a href={href} className="group flex items-center gap-3 rounded-xl px-2 py-1.5 text-sm hover:bg-white/60">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold text-ink-soft ring-1 ring-line">{i + 1}</span>
            <span className="flex-1 font-semibold text-ink">{label}</span>
            <ArrowRight className="h-4 w-4 text-ink-faint opacity-0 transition-opacity group-hover:opacity-100" />
          </a>
        </li>
      ))}
    </ol>
  );
}

export default function DesignPreviewPage() {
  return (
    <div className="min-h-screen bg-cloud">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Logo suffix={<span className="ml-1 rounded-md bg-ink px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">Design review</span>} />
          <DemoTag>All previews use isolated demo data</DemoTag>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-600">eYatra redesign · v1</p>
        <h1 className="mt-2 max-w-3xl text-3xl font-extrabold tracking-tight text-ink sm:text-5xl">Two products, one brand. Pick one to explore.</h1>
        <p className="mt-3 max-w-2xl text-ink-soft">Both run the real interface code against an in-browser mock. Nothing here contacts Buddha Air or a payment provider — no seats are reserved, nothing is charged, and no tickets are issued or cancelled.</p>

        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          {/* ---------------------------------------------------- customer */}
          <section className="flex flex-col overflow-hidden rounded-[32px] border border-line bg-white shadow-[var(--shadow-card)]">
            <a href={C} className="group relative block h-56 overflow-hidden bg-gradient-to-br from-brand-900 via-brand-700 to-brand-400 p-6">
              <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-marigold-300/40 blur-2xl" />
              <svg viewBox="0 0 600 120" className="absolute inset-x-0 bottom-0 w-full" preserveAspectRatio="none" aria-hidden>
                <path d="M0 120 L0 80 L90 40 L160 70 L250 20 L340 75 L420 35 L520 80 L600 50 L600 120Z" fill="#031D1C" opacity="0.5" />
              </svg>
              <div className="relative mx-auto mt-6 max-w-md rounded-2xl bg-white p-3 shadow-2xl transition-transform group-hover:-translate-y-1">
                <div className="mb-2 flex gap-1.5">
                  <span className="rounded-full bg-mist px-2 py-0.5 text-[10px] font-bold text-brand-800">One way</span>
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold text-ink-faint">Round trip</span>
                </div>
                <div className="grid grid-cols-[1fr_1fr_0.8fr_auto] gap-1.5">
                  {['KTM', 'PKR', '2 Dec'].map((x) => (
                    <span key={x} className="rounded-lg px-2 py-1.5 text-xs font-extrabold text-ink ring-1 ring-line">
                      {x}
                    </span>
                  ))}
                  <span className="rounded-lg bg-marigold-400 px-2.5 py-1.5">
                    <Search className="h-3.5 w-3.5 text-ink" />
                  </span>
                </div>
              </div>
            </a>
            <div className="flex flex-1 flex-col p-6 sm:p-8">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-marigold-100 text-marigold-700">
                  <ShoppingBag className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-xl font-extrabold text-ink">Customer Application</h2>
                  <p className="text-sm text-ink-soft">Nepal-focused flight booking · mobile-first</p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-2 text-xs">
                {[
                  [Plane, 'Search & results'],
                  [Users, 'Passengers & review'],
                  [CreditCard, 'Payment'],
                  [Ticket, 'PNR & e-ticket'],
                  [Smartphone, 'Responsive'],
                ].map(([I, t]) => {
                  const Icon = I as typeof Plane;
                  return (
                    <span key={t as string} className="inline-flex items-center gap-1 rounded-full bg-mist px-2.5 py-1 font-semibold text-ink-soft">
                      <Icon className="h-3.5 w-3.5" /> {t as string}
                    </span>
                  );
                })}
              </div>
              <div className="mt-2 rounded-2xl bg-cloud p-3 ring-1 ring-line">
                <p className="px-2 pt-1 text-[11px] font-bold uppercase tracking-wider text-ink-faint">Suggested walkthrough</p>
                <Journey
                  items={[
                    ['Homepage & search widget', C],
                    ['Sample results: Kathmandu → Pokhara, 2 adults', sample],
                    ['Select a flight → passengers → review → pay (simulated)', sample],
                    ['Manage booking: EYDEMO01 / demo@eyatra.test', `${C}/manage`],
                    ['Ticketed booking & printable e-ticket', `${C}/booking/EYDEMO01`],
                    ['Login, register, forgot password (OTP)', `${C}/login`],
                  ]}
                />
              </div>
              <a href={C} className="mt-6 inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-marigold-400 px-6 text-base font-bold text-ink shadow-sm hover:bg-marigold-500">
                Open customer preview <ArrowRight className="h-5 w-5" />
              </a>
            </div>
          </section>

          {/* ------------------------------------------------------- admin */}
          <section className="flex flex-col overflow-hidden rounded-[32px] border border-line bg-white shadow-[var(--shadow-card)]">
            <a href={A} className="group relative block h-56 overflow-hidden bg-ink p-6">
              <div className="relative mx-auto mt-2 grid max-w-md grid-cols-[64px_1fr] overflow-hidden rounded-2xl bg-white shadow-2xl transition-transform group-hover:-translate-y-1">
                <div className="space-y-1.5 bg-brand-950 p-2">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <span key={i} className={`block h-2 rounded ${i === 1 ? 'bg-marigold-400' : 'bg-white/20'}`} />
                  ))}
                </div>
                <div className="p-3">
                  <div className="grid grid-cols-3 gap-1.5">
                    {['1,284', '42', 'NPR 38L'].map((x) => (
                      <span key={x} className="rounded-lg bg-mist px-2 py-1.5 text-[11px] font-extrabold text-ink">
                        {x}
                      </span>
                    ))}
                  </div>
                  <svg viewBox="0 0 200 50" className="mt-2 h-14 w-full" aria-hidden>
                    <path d="M0 40 L25 32 L50 36 L75 22 L100 26 L125 14 L150 20 L175 8 L200 12" stroke="#138A85" strokeWidth="2.5" fill="none" />
                    <path d="M0 40 L25 32 L50 36 L75 22 L100 26 L125 14 L150 20 L175 8 L200 12 L200 50 L0 50Z" fill="#138A85" opacity="0.12" />
                  </svg>
                  <div className="mt-1 flex gap-1">
                    <StatusPill status="TICKETED" label="Ticketed" />
                    <StatusPill status="RESERVED" label="Reserved" />
                  </div>
                </div>
              </div>
            </a>
            <div className="flex flex-1 flex-col p-6 sm:p-8">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-100 text-brand-800">
                  <LayoutDashboard className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-xl font-extrabold text-ink">Admin Dashboard</h2>
                  <p className="text-sm text-ink-soft">Travel operations & booking management · desktop-first</p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-2 text-xs">
                {[
                  [BarChart3, 'KPIs & charts'],
                  [Ticket, 'Bookings · reservations · tickets'],
                  [CreditCard, 'Payments & refunds'],
                  [Users, 'Customers'],
                  [ShieldCheck, 'Airline integration'],
                ].map(([I, t]) => {
                  const Icon = I as typeof Plane;
                  return (
                    <span key={t as string} className="inline-flex items-center gap-1 rounded-full bg-mist px-2.5 py-1 font-semibold text-ink-soft">
                      <Icon className="h-3.5 w-3.5" /> {t as string}
                    </span>
                  );
                })}
              </div>
              <div className="mt-2 rounded-2xl bg-cloud p-3 ring-1 ring-line">
                <p className="px-2 pt-1 text-[11px] font-bold uppercase tracking-wider text-ink-faint">Suggested walkthrough</p>
                <Journey
                  items={[
                    ['Dashboard widgets, trends & status mix', A],
                    ['Booking management: search, filter, sort, paginate', `${A}/bookings`],
                    ['Booking detail & operations timeline', `${A}/bookings`],
                    ['Reservations & ticket issuance queues', `${A}/reservations`],
                    ['Payments, refunds & customers', `${A}/payments`],
                    ['Buddha Air integration & reports', `${A}/airlines`],
                  ]}
                />
              </div>
              <a href={A} className="mt-6 inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-ink px-6 text-base font-bold text-white hover:bg-ink/90">
                Open admin preview <ArrowRight className="h-5 w-5" />
              </a>
            </div>
          </section>
        </div>

        {/* ------------------------------------------------- design system */}
        <section className="mt-14 rounded-[32px] border border-line bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-600">Shared design system · @eyatra/ui</p>
              <h2 className="mt-1 text-2xl font-extrabold text-ink">Same brand, different priorities</h2>
            </div>
            <p className="max-w-md text-sm text-ink-soft">The customer app leans on generous spacing, marigold CTAs and large type. The admin console uses a dark sidebar, dense tables and the same status vocabulary.</p>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {SWATCHES.map(([n, hex, use]) => (
              <div key={n} className="overflow-hidden rounded-2xl ring-1 ring-line">
                <div className="h-16" style={{ background: hex }} />
                <div className="p-3">
                  <p className="text-sm font-bold text-ink">{n}</p>
                  <p className="font-mono text-[11px] text-ink-faint">{hex}</p>
                  <p className="mt-1 text-[11px] text-ink-soft">{use}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            {['RESERVED', 'PAYMENT_PENDING', 'TICKET_ISSUANCE_PENDING', 'TICKETED', 'TICKETING_FAILED', 'CANCELLED', 'REFUND_PENDING'].map((s) => (
              <StatusPill key={s} status={s} />
            ))}
          </div>
          <ul className="mt-6 grid gap-2 text-sm text-ink-soft sm:grid-cols-2 lg:grid-cols-3">
            {['Plus Jakarta Sans, 400–800, tabular figures for fares', 'Rounded cards (20px), soft layered shadows', 'Reservation, payment and ticket shown as separate confirmations', 'WCAG-minded contrast and focus rings (marigold)', 'Mobile: bottom-sheet filters, sticky price bar, one-column forms', 'Admin: tables collapse to cards below 768px'].map((t) => (
              <li key={t} className="flex gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> {t}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
