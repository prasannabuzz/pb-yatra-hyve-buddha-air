import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, CircleUserRound, LogOut, Mail, Menu, Phone, Plane, X } from 'lucide-react';
import type { CmsImage } from '@eyatra/shared';
import type { NavItem } from '@eyatra/shared';
import { DemoTag, Logo, cx } from '@eyatra/ui';
import { useApp } from '../lib/app-context';
import { isDemo } from '../lib/mode';
import { useContact, useSite } from '../lib/cms';
import { AnnouncementBar, CmsImg, CmsLink, PreviewModeBar } from './CmsBlocks';

export { Logo };

const isExternal = (h: string) => /^https?:/i.test(h);

/** Header menu item from the CMS (with an optional dropdown). */
function DesktopNavItem({ item }: { item: NavItem }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const cls = (active: boolean) => cx('relative inline-flex items-center gap-1 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold transition-colors xl:px-3.5', active ? 'text-brand-700' : 'text-ink-soft hover:bg-mist hover:text-ink');
  const kids = item.children ?? [];
  if (kids.length) {
    const active = kids.some((k) => k.href === loc.pathname) || item.href === loc.pathname;
    return (
      <div ref={ref} className="relative" onMouseLeave={() => setOpen(false)}>
        <button className={cls(active)} aria-expanded={open} onClick={() => setOpen((o) => !o)} onMouseEnter={() => setOpen(true)}>
          {item.label} <ChevronDown className={cx('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
          {active && <span className="absolute inset-x-3.5 -bottom-[13px] h-0.5 rounded-full bg-brand-600" aria-hidden />}
        </button>
        {open && (
          <div className="absolute left-0 top-full z-40 w-56 animate-slide-up pt-2">
            <div className="rounded-2xl border border-line bg-white p-1.5 shadow-[var(--shadow-lift)]">
              {kids.map((k) => (
                <CmsLink key={k.id} href={k.href} newTab={k.newTab} className="block rounded-xl px-3 py-2 text-sm font-semibold text-ink hover:bg-mist">
                  {k.label}
                </CmsLink>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }
  if (isExternal(item.href))
    return (
      <CmsLink href={item.href} newTab={item.newTab} className={cls(false)}>
        {item.label}
      </CmsLink>
    );
  return (
    <NavLink to={item.href} end className={({ isActive }) => cls(isActive)}>
      {({ isActive }) => (
        <>
          {item.label}
          {isActive && <span className="absolute inset-x-3.5 -bottom-[13px] h-0.5 rounded-full bg-brand-600" aria-hidden />}
        </>
      )}
    </NavLink>
  );
}

/** Lucide ships no brand logos, so social links use short text marks. */
const SOCIAL: Record<string, string> = { facebook: 'f', instagram: 'IG', x: 'X', youtube: 'YT', tiktok: 'TT', linkedin: 'in' };

function UserMenu() {
  const { user, logout } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  if (!user)
    return (
      <div className="flex items-center gap-1">
        <NavLink to="/login" className="whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold text-ink-soft hover:text-ink">
          Log in
        </NavLink>
        <NavLink to="/register" className="whitespace-nowrap rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">
          Register
        </NavLink>
      </div>
    );
  const initials = user.fullName
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('');
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-2 rounded-full py-1 pl-1 pr-2.5 ring-1 ring-line hover:ring-brand-300">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-700 text-xs font-bold text-white">{initials}</span>
        <span className="text-sm font-semibold text-ink">{user.fullName.split(' ')[0]}</span>
        <ChevronDown className="h-4 w-4 text-ink-faint" />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-60 animate-slide-up rounded-2xl border border-line bg-white p-1.5 shadow-[var(--shadow-lift)]">
          <div className="px-3 py-2">
            <p className="text-sm font-bold text-ink">{user.fullName}</p>
            <p className="truncate text-xs text-ink-faint">{user.email}</p>
          </div>
          <Link to="/account" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-ink hover:bg-mist">
            <CircleUserRound className="h-4 w-4 text-brand-600" /> My profile & trips
          </Link>
          <button onClick={() => (setOpen(false), void logout())} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold text-ink-soft hover:bg-mist">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { user, meta, logout } = useApp();
  const { site } = useSite();
  const contact = useContact();
  const nav = site?.navigation ?? [];
  const footer = site?.footer ?? null;
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const demo = isDemo();
  useEffect(() => setOpen(false), [loc.pathname]);
  const home = loc.pathname === '/';

  return (
    <div className="flex min-h-screen flex-col bg-cloud">
      <PreviewModeBar />
      <AnnouncementBar />
      {demo ? (
        <div className="no-print flex items-center justify-center gap-2 bg-fuchsia-50 px-4 py-1.5 text-center text-xs font-medium text-fuchsia-800">
          <span className="hidden sm:inline"><DemoTag /></span> Design preview — flights, fares, PNRs and tickets are invented. Nothing is booked or charged.
        </div>
      ) : (
        meta?.nonProduction && (
          <div className="no-print bg-marigold-100 px-4 py-1.5 text-center text-xs font-medium text-marigold-700">
            Test environment{meta.airlines.some((a) => a.environment === 'stub') ? ' — airline data is from a local stub, not real flights' : ''}. No real tickets are issued.
          </div>
        )
      )}

      <header className={cx('no-print sticky top-[var(--pv-offset,0px)] z-40 border-b transition-colors', home ? 'border-transparent bg-white/85 backdrop-blur-md' : 'border-line bg-white/95 backdrop-blur')}>
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:h-[72px] sm:px-6">
          <Link to="/" aria-label="eYatra Flights home" className="shrink-0">
            <Logo suffix={<span className="ml-1 translate-y-px text-xs font-bold uppercase leading-none tracking-[0.2em] text-brand-700">Flights</span>} />
          </Link>
          <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Main">
            {nav.map((n) => (
              <DesktopNavItem key={n.id} item={n} />
            ))}
          </nav>
          <div className="hidden items-center gap-3 lg:flex">
            {contact.phoneDisplay && (
              <a href={contact.phoneHref || undefined} className="hidden items-center gap-2 whitespace-nowrap rounded-xl px-2 py-1.5 text-sm text-ink-soft hover:text-ink xl:flex">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-marigold-50 text-marigold-700">
                  <Phone className="h-4 w-4" />
                </span>
                <span className="leading-tight">
                  <span className="block text-[11px] text-ink-faint">{contact.hours ? `${contact.hours} support` : 'Support'}</span>
                  <span className="font-bold text-ink">{contact.phoneDisplay}</span>
                </span>
              </a>
            )}
            <span className="hidden h-6 w-px bg-line xl:block" />
            <UserMenu />
          </div>
          <button className="rounded-xl p-2 text-ink lg:hidden" onClick={() => setOpen((o) => !o)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}>
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </header>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-label="Menu">
          <button className="absolute inset-0 animate-fade-in bg-ink/40" aria-label="Close menu" onClick={() => setOpen(false)} />
          <nav className="absolute inset-y-0 right-0 flex w-[min(340px,88vw)] animate-slide-up flex-col bg-white p-5 shadow-2xl" aria-label="Mobile">
            <div className="mb-6 flex items-center justify-between">
              <Logo />
              <button onClick={() => setOpen(false)} className="rounded-xl p-2" aria-label="Close menu">
                <X className="h-6 w-6" />
              </button>
            </div>
            {user ? (
              <Link to="/account" className="mb-4 flex items-center gap-3 rounded-2xl bg-brand-50 p-3">
                <CircleUserRound className="h-9 w-9 text-brand-700" />
                <span>
                  <span className="block font-bold text-ink">{user.fullName}</span>
                  <span className="text-xs text-ink-soft">View profile & trips</span>
                </span>
              </Link>
            ) : (
              <div className="mb-4 grid grid-cols-2 gap-2">
                <Link to="/login" className="rounded-xl py-3 text-center font-semibold text-ink ring-1 ring-line">
                  Log in
                </Link>
                <Link to="/register" className="rounded-xl bg-brand-700 py-3 text-center font-semibold text-white">
                  Register
                </Link>
              </div>
            )}
            <div className="-mx-1 flex-1 overflow-y-auto px-1">
              {nav.map((n) => (
                <div key={n.id}>
                  {isExternal(n.href) ? (
                    <CmsLink href={n.href} newTab={n.newTab} className="flex items-center gap-3 rounded-xl px-3 py-3.5 font-semibold text-ink">
                      {n.label}
                    </CmsLink>
                  ) : (
                    <NavLink to={n.href} end className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-3.5 font-semibold', isActive ? 'bg-mist text-brand-700' : 'text-ink')}>
                      {n.label}
                    </NavLink>
                  )}
                  {(n.children ?? []).map((k) => (
                    <CmsLink key={k.id} href={k.href} newTab={k.newTab} className="ml-4 block rounded-xl px-3 py-2.5 text-sm font-semibold text-ink-soft hover:bg-mist">
                      {k.label}
                    </CmsLink>
                  ))}
                </div>
              ))}
            </div>
            <div className="mt-auto space-y-3 border-t border-line pt-4 text-sm">
              {contact.phoneDisplay && (
                <a href={contact.phoneHref || undefined} className="flex items-center gap-2 font-semibold text-ink">
                  <Phone className="h-4 w-4 text-brand-600" /> {contact.phoneDisplay}{contact.hours ? ` (${contact.hours})` : ''}
                </a>
              )}
              {user && (
                <button onClick={() => void logout()} className="flex items-center gap-2 font-semibold text-ink-soft">
                  <LogOut className="h-4 w-4" /> Sign out
                </button>
              )}
            </div>
          </nav>
        </div>
      )}

      <main className="flex-1">{children}</main>

      <footer className="no-print mt-20 bg-brand-950 text-brand-100">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 lg:grid-cols-[1.4fr_repeat(var(--cols),1fr)]" style={{ ['--cols' as string]: Math.max(1, (footer?.columns.length ?? 0) + 1) }}>
          <div>
            <Logo light />
            {footer?.description && <p className="mt-4 max-w-xs text-sm leading-relaxed text-brand-200">{footer.description}</p>}
            <div className="mt-5 space-y-2 text-sm">
              {(contact.phoneDisplay || contact.mobileDisplay) && (
                <p className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-marigold-300" /> {[contact.phoneDisplay, contact.mobileDisplay].filter(Boolean).join(' · ')}
                </p>
              )}
              {contact.email && (
                <p className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-marigold-300" /> <a href={`mailto:${contact.email}`} className="hover:text-white">{contact.email}</a>
                </p>
              )}
              {(footer?.address || footer?.registration) && <p className="text-xs text-brand-300">{[footer.companyName, footer.address, footer.registration].filter(Boolean).join(' · ')}</p>}
            </div>
            {!!footer?.social.length && (
              <div className="mt-5 flex gap-2">
                {footer.social.map((x) => {
                  return (
                    <a key={x.url} href={x.url} target="_blank" rel="noopener noreferrer" aria-label={x.platform} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-xs font-extrabold text-white hover:bg-white/20">
                      {SOCIAL[x.platform] ?? x.platform[0]}
                    </a>
                  );
                })}
              </div>
            )}
          </div>
          {(footer?.columns ?? []).map((c) => (
            <FooterCol key={c.title} title={c.title} links={c.links.map((l) => [l.href, l.label] as [string, string])} />
          ))}
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-brand-300">Airline partners</p>
            <ul className="space-y-1 text-sm">
              {(meta?.airlines ?? [{ code: 'buddha-air', name: 'Buddha Air' }]).map((a) => (
                <li key={a.code} className="flex items-center gap-2">
                  <Plane className="h-3.5 w-3.5 text-marigold-300" /> {a.name}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-brand-300 sm:px-6">
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>{(footer?.copyright || '© {year} eYatra').replace('{year}', String(new Date().getFullYear()))}</span>
              {(footer?.legalLinks ?? []).map((l) => (
                <CmsLink key={l.href} href={l.href} className="text-brand-200 hover:text-white">
                  {l.label}
                </CmsLink>
              ))}
            </p>
            <p className="flex items-center gap-3">
              {(footer?.paymentMethods ?? []).map((m: { name: string; image?: CmsImage | null }) =>
                m.image ? (
                  <span key={m.name} className="rounded-md bg-white px-2 py-1"><CmsImg img={m.image} sizes="80px" className="h-4 w-auto" /></span>
                ) : (
                  <span key={m.name} className="rounded-md bg-white/10 px-2 py-1 font-semibold text-white">{m.name}</span>
                ),
              )}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <p className="mb-3 text-xs font-bold uppercase tracking-wider text-brand-300">{title}</p>
      <ul className="space-y-2 text-sm">
        {links.map(([to, label]) => (
          <li key={label}>
            <CmsLink href={to} className="text-brand-100 hover:text-white">
              {label}
            </CmsLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
