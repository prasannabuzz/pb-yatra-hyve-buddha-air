import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Armchair, BarChart3, Bell, ChevronDown, CreditCard, FlaskConical, LayoutDashboard, LogOut, Menu, Plane, PlugZap, Search, Settings, ShieldCheck, Ticket, Undo2, UserCog, Users, WalletCards, X } from 'lucide-react';
import { DemoTag, LogoMark, cx } from '@eyatra/ui';
import { useAdmin, type Admin } from '../context';
import { get } from '../api';

interface NavItem {
  to: string;
  label: string;
  Icon: typeof Plane;
  roles?: Admin['role'][];
  badge?: number;
}

function useAlerts() {
  const [a, setA] = useState<{ needsAttention: number; failed: number; pendingPayments: number; apiFailures24h: number; confirmedReservations: number; paidAwaitingTicket: number } | null>(null);
  useEffect(() => {
    const load = () =>
      get('/dashboard')
        .then((d) => setA(d.totals))
        .catch(() => undefined);
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);
  return a;
}

function Popover({ button, children, align = 'right', width = 'w-80' }: { button: (open: boolean, toggle: () => void) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; width?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  return (
    <div ref={ref} className="relative">
      {button(open, () => setOpen((o) => !o))}
      {open && <div className={cx('absolute top-full z-50 mt-2 animate-slide-up rounded-xl border border-line bg-white shadow-[var(--shadow-lift)]', width, align === 'right' ? 'right-0' : 'left-0')}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

export function Shell({ admin, onLogout, children }: { admin: Admin; onLogout: () => void; children: ReactNode }) {
  const { demo } = useAdmin();
  const alerts = useAlerts();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [q, setQ] = useState('');
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);
  const loc = useLocation();
  const navigate = useNavigate();
  useEffect(() => setMobileOpen(false), [loc.pathname]);
  useEffect(() => {
    const on = (e: Event) => {
      const id = Date.now();
      setToasts((t) => [...t, { id, msg: (e as CustomEvent).detail }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
    };
    window.addEventListener('demo:action', on);
    return () => window.removeEventListener('demo:action', on);
  }, []);

  const groups: { title: string; items: NavItem[] }[] = [
    { title: 'Overview', items: [{ to: '/', label: 'Dashboard', Icon: LayoutDashboard }] },
    {
      title: 'Bookings',
      items: [
        { to: '/bookings', label: 'All bookings', Icon: Plane },
        { to: '/reservations', label: 'Reservations', Icon: Armchair, badge: alerts?.confirmedReservations },
        { to: '/tickets', label: 'Tickets', Icon: Ticket, badge: alerts ? alerts.paidAwaitingTicket + alerts.failed : undefined },
      ],
    },
    {
      title: 'Finance',
      items: [
        { to: '/payments', label: 'Payments', Icon: CreditCard, badge: alerts?.pendingPayments },
        { to: '/payment-gateways', label: 'Payment gateways', Icon: WalletCards },
        { to: '/refunds', label: 'Refunds', Icon: Undo2 },
      ],
    },
    { title: 'Customers', items: [{ to: '/customers', label: 'Customers', Icon: Users }] },
    {
      title: 'Platform',
      items: [
        { to: '/airlines', label: 'Airline integrations', Icon: PlugZap, badge: alerts?.apiFailures24h },
        { to: '/reports', label: 'Reports & analytics', Icon: BarChart3, roles: ['SUPER_ADMIN', 'OPERATIONS', 'FINANCE'] },
        { to: '/system', label: 'System', Icon: Settings },
        { to: '/users', label: 'Staff & roles', Icon: UserCog, roles: ['SUPER_ADMIN'] },
      ],
    },
  ];

  const nav = (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Admin">
      {groups.map((g) => (
        <div key={g.title}>
          <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-brand-300/60">{g.title}</p>
          <ul className="space-y-0.5">
            {g.items
              .filter((i) => !i.roles || i.roles.includes(admin.role))
              .map(({ to, label, Icon, badge }) => (
                <li key={to}>
                  <NavLink to={to} end={to === '/'} className={({ isActive }) => cx('group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold transition-colors', isActive ? 'bg-white/10 text-white' : 'text-brand-100/80 hover:bg-white/5 hover:text-white')}>
                    {({ isActive }) => (
                      <>
                        <Icon className={cx('h-4 w-4 shrink-0', isActive ? 'text-marigold-300' : 'text-brand-300/70 group-hover:text-brand-100')} />
                        <span className="flex-1">{label}</span>
                        {!!badge && <span className="rounded-full bg-marigold-400 px-1.5 text-[10px] font-extrabold text-ink">{badge > 99 ? '99+' : badge}</span>}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  const sidebar = (
    <div className="flex h-full flex-col bg-brand-950 text-white">
      <Link to="/" className="flex items-center gap-2.5 px-5 py-5">
        <LogoMark className="h-8 w-8" />
        <span className="leading-tight">
          <span className="block text-lg font-extrabold">
            e<span className="text-marigold-300">Yatra</span>
          </span>
          <span className="block text-[10px] font-bold uppercase tracking-[0.18em] text-brand-300">Operations</span>
        </span>
      </Link>
      {nav}
      <div className="m-3 rounded-xl bg-white/5 p-3 text-xs ring-1 ring-white/10">
        <p className="flex items-center gap-1.5 font-bold text-white">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" /> Buddha Air connected
        </p>
        <p className="mt-0.5 text-brand-200">{demo ? 'Demo data · not live' : 'All actions are audited'}</p>
      </div>
    </div>
  );

  const notifications = alerts
    ? [
        { n: alerts.failed, t: 'bookings failed or ticketing needs retry', to: '/tickets', tone: 'bg-rhodo-500' },
        { n: alerts.needsAttention, t: 'bookings need attention (cancellations, refunds)', to: '/bookings?status=CANCELLATION_REQUESTED', tone: 'bg-marigold-500' },
        { n: alerts.pendingPayments, t: 'payments awaiting gateway confirmation', to: '/payments?status=PENDING', tone: 'bg-sky-500' },
        { n: alerts.apiFailures24h, t: 'airline API errors in the last 24 h', to: '/airlines', tone: 'bg-rhodo-500' },
      ].filter((x) => x.n > 0)
    : [];
  const unread = notifications.reduce((s, x) => s + x.n, 0);
  const initials = admin.fullName.split(' ').map((w) => w[0]).slice(0, 2).join('');

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim()) navigate(`/bookings?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <div className="min-h-screen bg-mist lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-[var(--pv-offset,0px)] hidden h-[calc(100vh-var(--pv-offset,0px))] lg:block">{sidebar}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-label="Navigation">
          <button className="absolute inset-0 bg-ink/50" onClick={() => setMobileOpen(false)} aria-label="Close navigation" />
          <div className="absolute inset-y-0 left-0 w-72 animate-slide-up shadow-2xl">
            {sidebar}
            <button onClick={() => setMobileOpen(false)} className="absolute right-3 top-5 rounded-lg p-1.5 text-white/70 hover:bg-white/10" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      <div className="min-w-0">
        <header className="sticky top-[var(--pv-offset,0px)] z-40 border-b border-line bg-white/90 backdrop-blur">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
            <button className="rounded-lg p-2 text-ink lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
              <Menu className="h-5 w-5" />
            </button>
            <form onSubmit={submitSearch} className="relative hidden max-w-md flex-1 sm:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search booking ref, PNR, passenger, email…" className="h-10 w-full rounded-xl border border-line bg-mist pl-9 pr-16 text-sm placeholder:text-ink-faint focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand-100" />
              <kbd className="absolute right-3 top-1/2 -translate-y-1/2 rounded border border-line bg-white px-1.5 text-[10px] font-semibold text-ink-faint">Enter</kbd>
            </form>
            <div className="ml-auto flex items-center gap-2">
              {demo ? (
                <span className="hidden sm:block"><DemoTag>Demo data</DemoTag></span>
              ) : (
                <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200 sm:inline-flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live
                </span>
              )}
              <Popover
                button={(open, toggle) => (
                  <button onClick={toggle} aria-expanded={open} className="relative rounded-xl p-2.5 text-ink-soft hover:bg-mist hover:text-ink" aria-label={`Notifications (${unread})`}>
                    <Bell className="h-5 w-5" />
                    {unread > 0 && <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rhodo-500 px-1 text-[9px] font-extrabold text-white">{unread > 99 ? '99+' : unread}</span>}
                  </button>
                )}
              >
                {(close) => (
                  <div>
                    <p className="border-b border-line px-4 py-3 text-sm font-bold text-ink">Notifications</p>
                    {notifications.length === 0 ? (
                      <p className="px-4 py-6 text-center text-sm text-ink-faint">All clear — nothing needs attention.</p>
                    ) : (
                      <ul className="max-h-80 overflow-auto py-1">
                        {notifications.map((x) => (
                          <li key={x.t}>
                            <Link to={x.to} onClick={close} className="flex items-start gap-3 px-4 py-2.5 hover:bg-mist">
                              <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', x.tone)} />
                              <span className="text-sm text-ink-soft">
                                <b className="text-ink">{x.n}</b> {x.t}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </Popover>
              <Popover
                width="w-64"
                button={(open, toggle) => (
                  <button onClick={toggle} aria-expanded={open} className="flex items-center gap-2 rounded-xl py-1.5 pl-1.5 pr-2 hover:bg-mist">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-700 text-xs font-bold text-white">{initials}</span>
                    <span className="hidden text-left leading-tight md:block">
                      <span className="block text-sm font-bold text-ink">{admin.fullName}</span>
                      <span className="block text-[11px] text-ink-faint">{admin.role.replace('_', ' ').toLowerCase()}</span>
                    </span>
                    <ChevronDown className="hidden h-4 w-4 text-ink-faint md:block" />
                  </button>
                )}
              >
                {(close) => (
                  <div className="p-1.5">
                    <div className="px-3 py-2">
                      <p className="text-sm font-bold text-ink">{admin.fullName}</p>
                      <p className="truncate text-xs text-ink-faint">{admin.email}</p>
                    </div>
                    <Link to="/system" onClick={close} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-ink hover:bg-mist">
                      <Settings className="h-4 w-4 text-ink-faint" /> System settings
                    </Link>
                    {demo && (
                      <a href="/design-preview" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-ink hover:bg-mist">
                        <FlaskConical className="h-4 w-4 text-ink-faint" /> Design review home
                      </a>
                    )}
                    <button onClick={() => (close(), onLogout())} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-ink-soft hover:bg-mist">
                      <LogOut className="h-4 w-4" /> Sign out
                    </button>
                  </div>
                )}
              </Popover>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-[1440px] p-4 sm:p-6">{children}</main>
      </div>

      <div className="pointer-events-none fixed bottom-4 right-4 z-[80] flex flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex max-w-sm animate-slide-up items-start gap-2 rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-2xl">
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-fuchsia-300" /> {t.msg}
          </div>
        ))}
      </div>
    </div>
  );
}
