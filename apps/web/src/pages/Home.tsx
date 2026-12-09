import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BadgeCheck, ChevronLeft, ChevronRight, Clock, Headset, Mail, MessageCircle, MousePointerClick, Phone, PlaneTakeoff, Receipt, Search, ShieldCheck, Ticket } from 'lucide-react';
import type { HomeSection, HomeSectionKey, PublicEntry, PublicHomepage } from '@eyatra/shared';
import { cx } from '@eyatra/ui';
import { HeroBackdrop, DestinationArt } from '../components/Artwork';
import { SearchForm } from '../components/SearchForm';
import { SectionTitle } from '../components/ui';
import { CmsImg, CmsLink, CmsPicture, FeatureIcon, PromoCard } from '../components/CmsBlocks';
import { cms, seoOf, useCms, useContact, useSeo } from '../lib/cms';
import { destinationOf, type DestinationInfo } from '../lib/destinations';
import { addDays, nepalToday } from '../lib/format';
import { searchToQuery } from '../lib/store';

function useQuickSearch() {
  const navigate = useNavigate();
  return (origin: string, destination: string) =>
    navigate(`/flights?${searchToQuery({ origin, destination, departureDate: addDays(nepalToday(), 1), returnDate: null, tripType: 'ONE_WAY', nationality: 'NP', adults: 1, children: 0, infants: 0 })}`);
}

const cityOf = (code: string) => destinationOf(code)?.city ?? code;

/** Generated artwork for a CMS destination without a photo. */
function artFor(name: string, code: string | null | undefined, colors?: [string, string], motif?: string): DestinationInfo {
  const known = code ? destinationOf(code) : undefined;
  return {
    code: code ?? name.slice(0, 3).toUpperCase(),
    city: name,
    airport: known?.airport ?? '',
    region: known?.region ?? '',
    tagline: '',
    colors: colors ?? known?.colors ?? ['#0B5D5B', '#6DBDB6'],
    motif: (motif as DestinationInfo['motif']) ?? known?.motif ?? 'hills',
  };
}

const DEFAULT_HERO = { heading: 'Fly across Nepal,', highlight: 'fares you can trust.', subheading: 'Live seats straight from the airline, every tax itemised before you pay, and your e-ticket in minutes.', eyebrow: 'Domestic flights across Nepal' };

// ------------------------------------------------------------------ sections

function Hero({ hp, quick, loading }: { hp: PublicHomepage | null; quick: (o: string, d: string) => void; loading: boolean }) {
  // No live hero (or CMS unreachable) → the built-in headline. While loading, keep the space without flashing old copy.
  const hero = hp?.hero?.data ?? DEFAULT_HERO;
  const desktop = hp?.hero?.data.desktopImage ?? hp?.hero?.data.backgroundImage ?? null;
  const mobile = hp?.hero?.data.mobileImage ?? null;
  const shortcuts = hp?.hero ? hp.hero.data.showPopularRoutes !== false : true;
  return (
    <section className="relative z-20 pb-10 pt-10 sm:pb-14 sm:pt-16">
      <div className="absolute inset-0 overflow-hidden" aria-hidden>
        {desktop || mobile ? (
          <>
            <CmsPicture desktop={desktop} mobile={mobile} eager className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-b from-brand-950/80 via-brand-900/60 to-brand-900/80" />
          </>
        ) : (
          <HeroBackdrop />
        )}
      </div>
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6">
        <div className={cx('max-w-3xl transition-opacity duration-300', loading && 'opacity-0')}>
          {hero.eyebrow && (
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-marigold-200 ring-1 ring-white/15 backdrop-blur">
              <PlaneTakeoff className="h-3.5 w-3.5" /> {hero.eyebrow}
            </p>
          )}
          <h1 className="mt-4 text-[34px] font-extrabold leading-[1.08] tracking-tight text-white sm:text-6xl">
            {hero.heading}
            {hero.highlight && (
              <>
                <br className="hidden sm:block" /> <span className="text-marigold-300">{hero.highlight}</span>
              </>
            )}
          </h1>
          {hero.subheading && <p className="mt-4 max-w-xl text-base text-brand-100 sm:text-lg">{hero.subheading}</p>}
          {hp?.hero?.data.ctaHref && (
            <CmsLink href={hp.hero.data.ctaHref} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-sm font-bold text-white ring-1 ring-white/25 backdrop-blur hover:bg-white hover:text-brand-800">
              {hp.hero.data.ctaLabel || 'Learn more'} <ArrowRight className="h-4 w-4" />
            </CmsLink>
          )}
        </div>
        {/* Flight search is part of the booking app, not CMS content. */}
        <div className="relative z-10 mt-8 sm:mt-10">
          <SearchForm />
        </div>
        {shortcuts && !!hp?.routes.length && (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-brand-200">Popular</span>
            {hp.routes.slice(0, 5).map((r) => (
              <button key={r.id} onClick={() => quick(r.data.origin, r.data.destination)} className="rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-semibold text-white ring-1 ring-white/20 backdrop-blur transition-colors hover:bg-white hover:text-brand-800">
                {cityOf(r.data.origin)} → {cityOf(r.data.destination)}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function Trust() {
  const contact = useContact();
  return (
    <section className="border-b border-line bg-white">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-4 px-4 py-6 sm:px-6 lg:grid-cols-4">
        {[
          { Icon: BadgeCheck, t: 'Live airline fares', s: 'Priced the moment you search' },
          { Icon: Receipt, t: 'No hidden charges', s: 'Fuel, VAT & PSC itemised' },
          { Icon: ShieldCheck, t: 'Verified payments', s: 'eSewa · Khalti · connectIPS' },
          { Icon: Headset, t: `${contact.hours || '24/7'} support`, s: 'Real people, in Nepali & English' },
        ].map(({ Icon, t, s }) => (
          <div key={t} className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
              <Icon className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-sm font-bold text-ink">{t}</span>
              <span className="block text-xs text-ink-faint">{s}</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Wrap({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx('mx-auto mt-16 max-w-7xl px-4 sm:px-6', className)}>{children}</section>;
}

function Banners({ items, s }: { items: PublicEntry<'banner'>[]; s: HomeSection }) {
  const [i, setI] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (items.length < 2) return;
    timer.current = setInterval(() => setI((x) => (x + 1) % items.length), 7000);
    return () => clearInterval(timer.current!);
  }, [items.length]);
  if (!items.length) return null;
  const go = (n: number) => {
    clearInterval(timer.current!);
    setI((n + items.length) % items.length);
  };
  return (
    <Wrap>
      {s.title && <SectionTitle eyebrow={s.eyebrow} title={s.title} subtitle={s.subtitle} />}
      <div className="relative overflow-hidden rounded-[28px]" aria-roledescription="carousel">
        <div className="flex transition-transform duration-700" style={{ transform: `translateX(-${i * 100}%)` }}>
          {items.map((b, n) => {
            const light = b.data.theme === 'light';
            return (
              <article key={b.id} className={cx('relative min-h-[260px] w-full shrink-0 sm:min-h-[320px]', light ? 'bg-marigold-50' : 'bg-brand-900')} aria-hidden={n !== i} aria-roledescription="slide" aria-label={`${n + 1} of ${items.length}`}>
                {b.data.desktopImage || b.data.mobileImage ? (
                  <CmsPicture desktop={b.data.desktopImage} mobile={b.data.mobileImage} className="absolute inset-0 h-full w-full object-cover" />
                ) : (
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_30%,rgba(244,180,60,0.35),transparent_45%),radial-gradient(circle_at_10%_90%,rgba(19,138,133,0.55),transparent_55%)]" aria-hidden />
                )}
                <div className={cx('absolute inset-0', light ? 'bg-gradient-to-r from-white/90 via-white/60 to-transparent' : 'bg-gradient-to-r from-black/70 via-black/30 to-transparent')} aria-hidden />
                <div className={cx('relative flex h-full min-h-[260px] max-w-xl flex-col justify-end p-6 sm:min-h-[320px] sm:p-10', light ? 'text-ink' : 'text-white')}>
                  <h3 className="text-2xl font-extrabold leading-tight sm:text-4xl">{b.title}</h3>
                  {b.data.description && <p className={cx('mt-2 text-sm sm:text-base', light ? 'text-ink-soft' : 'text-white/85')}>{b.data.description}</p>}
                  {b.data.ctaHref && (
                    <CmsLink href={b.data.ctaHref} className="mt-5 inline-flex w-fit items-center gap-1.5 rounded-xl bg-marigold-400 px-5 py-2.5 text-sm font-bold text-ink hover:bg-marigold-300">
                      {b.data.ctaLabel || 'Learn more'} <ArrowRight className="h-4 w-4" />
                    </CmsLink>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        {items.length > 1 && (
          <>
            <button onClick={() => go(i - 1)} className="absolute left-3 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/80 p-2 text-ink shadow hover:bg-white sm:block" aria-label="Previous banner"><ChevronLeft className="h-5 w-5" /></button>
            <button onClick={() => go(i + 1)} className="absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/80 p-2 text-ink shadow hover:bg-white sm:block" aria-label="Next banner"><ChevronRight className="h-5 w-5" /></button>
            <div className="absolute bottom-4 right-5 flex gap-1.5">
              {items.map((b, n) => (
                <button key={b.id} onClick={() => go(n)} aria-label={`Show banner ${n + 1}`} aria-current={n === i} className={cx('h-2 rounded-full transition-all', n === i ? 'w-6 bg-marigold-400' : 'w-2 bg-white/70')} />
              ))}
            </div>
          </>
        )}
      </div>
    </Wrap>
  );
}

function Campaigns({ items, s }: { items: PublicEntry<'promotion'>[]; s: HomeSection }) {
  const strip = items.filter((p) => p.data.placement === 'HOME_STRIP');
  const section = items.filter((p) => p.data.placement === 'HOME_SECTION');
  return (
    <>
      {!!strip.length && (
        <Wrap className="mt-8">
          <div className="grid gap-4 md:grid-cols-2">
            {strip.slice(0, 2).map((p) => <PromoCard key={p.id} p={p} compact />)}
          </div>
        </Wrap>
      )}
      {!!section.length && (
        <Wrap>
          {s.title && <SectionTitle eyebrow={s.eyebrow} title={s.title} subtitle={s.subtitle} />}
          <div className={cx('grid gap-5', section.length > 1 && 'lg:grid-cols-2')}>
            {section.slice(0, 4).map((p) => <PromoCard key={p.id} p={p} />)}
          </div>
        </Wrap>
      )}
    </>
  );
}

function Routes({ items, s, quick }: { items: PublicEntry<'route'>[]; s: HomeSection; quick: (o: string, d: string) => void }) {
  if (!items.length) return null;
  return (
    <Wrap>
      <SectionTitle eyebrow={s.eyebrow} title={s.title || 'Popular flight routes'} subtitle={s.subtitle} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((r) => (
          <button key={r.id} onClick={() => quick(r.data.origin, r.data.destination)} className="group flex items-center gap-4 overflow-hidden rounded-2xl border border-line bg-white p-4 text-left transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-[var(--shadow-lift)]">
            {r.data.image && <CmsImg img={r.data.image} sizes="64px" className="h-14 w-14 shrink-0 rounded-xl object-cover" />}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-lg font-extrabold text-ink">
                {r.data.origin}
                <span className="relative h-px flex-1 bg-line-strong">
                  <PlaneTakeoff className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 bg-white px-0.5 text-brand-600" />
                </span>
                {r.data.destination}
              </div>
              <p className="mt-1 truncate text-sm text-ink-soft">{r.title}</p>
              <p className="mt-2 flex items-center gap-1 text-xs text-ink-faint">
                {r.data.durationMinutes ? (
                  <>
                    <Clock className="h-3.5 w-3.5" /> ~{r.data.durationMinutes} min · Non-stop
                  </>
                ) : (
                  r.data.description || 'See live seats and fares'
                )}
              </p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-mist text-brand-700 transition-colors group-hover:bg-brand-700 group-hover:text-white">
              <ArrowRight className="h-4 w-4" />
            </span>
          </button>
        ))}
      </div>
    </Wrap>
  );
}

function Destinations({ items, s, quick }: { items: PublicEntry<'destination'>[]; s: HomeSection; quick: (o: string, d: string) => void }) {
  if (!items.length) return null;
  return (
    <Wrap className="mt-20">
      <SectionTitle eyebrow={s.eyebrow} title={s.title || 'Popular destinations'} subtitle={s.subtitle} />
      <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 scrollbar-none sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
        {items.map((d, i) => {
          const big = i === 0 && !!d.data.featured;
          const code = d.data.airportCode;
          const inner = (
            <>
              {d.data.image ? (
                <CmsImg img={d.data.image} sizes="(min-width: 1024px) 33vw, 80vw" className={`h-56 w-full object-cover transition-transform duration-500 group-hover:scale-105 ${big ? 'lg:h-full' : ''}`} />
              ) : (
                <DestinationArt d={artFor(d.title, code, d.data.colors, d.data.motif)} className={`h-56 w-full transition-transform duration-500 group-hover:scale-105 ${big ? 'lg:h-full' : ''}`} />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-5">
                {d.data.region && <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white backdrop-blur">{d.data.region}</span>}
                <p className="mt-2 text-2xl font-extrabold text-white">{d.title}</p>
                {d.data.description && <p className="mt-0.5 line-clamp-2 text-sm text-white/85">{d.data.description}</p>}
                {code && code !== 'KTM' && (
                  <p className="mt-3 inline-flex items-center gap-1 text-sm font-bold text-marigold-200">
                    Flights from Kathmandu <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </p>
                )}
              </div>
            </>
          );
          const cls = `group relative w-[78vw] shrink-0 snap-start overflow-hidden rounded-3xl text-left sm:w-auto ${big ? 'lg:row-span-2' : ''}`;
          return code && code !== 'KTM' ? (
            <button key={d.id} onClick={() => quick('KTM', code)} className={cls}>
              {inner}
            </button>
          ) : (
            <div key={d.id} className={cls}>
              {inner}
            </div>
          );
        })}
      </div>
    </Wrap>
  );
}

function HowItWorks({ s }: { s: HomeSection }) {
  return (
    <section className="mt-20 bg-white py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <SectionTitle eyebrow={s.eyebrow} title={s.title || 'How booking works'} className="text-center [&>div]:mx-auto" />
        <ol className="grid gap-4 md:grid-cols-3">
          {[
            { Icon: Search, t: 'Search', s: 'Pick your route, dates and travellers. We fetch live seats from the airline.' },
            { Icon: MousePointerClick, t: 'Select & hold', s: 'Compare times and fares, then we hold your seat while you pay.' },
            { Icon: Ticket, t: 'Pay & fly', s: 'Pay with your favourite wallet and get your e-ticket instantly.' },
          ].map(({ Icon, t, s: sub }, i) => (
            <li key={t} className="relative rounded-3xl border border-line bg-cloud p-6">
              <span className="absolute right-6 top-5 text-5xl font-extrabold text-line">{i + 1}</span>
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-700 text-white">
                <Icon className="h-5 w-5" />
              </span>
              <p className="mt-4 text-lg font-bold text-ink">{t}</p>
              <p className="mt-1 text-sm text-ink-soft">{sub}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function ArticleCard({ a, onFlights }: { a: PublicEntry<'article'>; onFlights?: (code: string) => void }) {
  const code = a.data.destinationCode;
  return (
    <article className="group flex flex-col overflow-hidden rounded-3xl border border-line bg-white">
      <Link to={`/inspiration/${a.slug}`} className="relative block overflow-hidden">
        {a.data.image ? (
          <CmsImg img={a.data.image} sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw" className="h-40 w-full object-cover transition-transform duration-500 group-hover:scale-105" />
        ) : (
          <DestinationArt d={artFor(a.title, code)} className="h-40 w-full transition-transform duration-500 group-hover:scale-105" />
        )}
        <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-bold text-ink">{a.data.category}</span>
      </Link>
      <div className="flex flex-1 flex-col p-5">
        {code && <p className="text-xs font-semibold text-ink-faint">{cityOf(code)}</p>}
        <h3 className="mt-1 font-bold leading-snug text-ink">
          <Link to={`/inspiration/${a.slug}`} className="hover:text-brand-700">{a.title}</Link>
        </h3>
        {a.data.excerpt && <p className="mt-1.5 text-sm text-ink-soft">{a.data.excerpt}</p>}
        <div className="mt-auto flex items-center gap-4 pt-4">
          <Link to={`/inspiration/${a.slug}`} className="inline-flex items-center gap-1 text-sm font-bold text-brand-700 hover:gap-2">
            Read more <ArrowRight className="h-4 w-4" />
          </Link>
          {code && onFlights && code !== 'KTM' && (
            <button onClick={() => onFlights(code)} className="text-sm font-semibold text-ink-soft hover:text-brand-700">
              Find flights
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function Inspiration({ items, s, quick }: { items: PublicEntry<'article'>[]; s: HomeSection; quick: (o: string, d: string) => void }) {
  if (!items.length) return null;
  return (
    <Wrap className="mt-20">
      <SectionTitle
        eyebrow={s.eyebrow}
        title={s.title || 'Travel inspiration'}
        subtitle={s.subtitle}
        action={
          <Link to="/inspiration" className="inline-flex items-center gap-1 text-sm font-bold text-brand-700 hover:gap-2">
            All stories <ArrowRight className="h-4 w-4" />
          </Link>
        }
      />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((a) => <ArticleCard key={a.id} a={a} onFlights={(c) => quick('KTM', c)} />)}
      </div>
    </Wrap>
  );
}

function WhyChoose({ items, s, body }: { items: PublicEntry<'feature'>[]; s: HomeSection; body?: string }) {
  if (!items.length) return null;
  return (
    <Wrap className="mt-20">
      <div className="overflow-hidden rounded-[32px] bg-brand-900 text-white">
        <div className="grid gap-10 p-8 sm:p-12 lg:grid-cols-[1fr_1.3fr]">
          <div>
            {s.eyebrow && <p className="text-xs font-bold uppercase tracking-[0.18em] text-marigold-300">{s.eyebrow}</p>}
            <h2 className="mt-2 text-3xl font-extrabold leading-tight">{s.title || 'Why choose eYatra'}</h2>
            {body && <p className="mt-3 text-brand-200">{body}</p>}
            <Link to="/manage" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-brand-800 hover:bg-marigold-100">
              Manage a booking <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {items.map((f) => (
              <div key={f.id} className="rounded-2xl bg-white/5 p-5 ring-1 ring-white/10">
                <FeatureIcon name={f.data.icon} className="h-6 w-6 text-marigold-300" />
                <p className="mt-3 font-bold">{f.title}</p>
                {f.data.description && <p className="mt-1 text-sm text-brand-200">{f.data.description}</p>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Wrap>
  );
}

function Support({ s }: { s: HomeSection }) {
  const c = useContact();
  return (
    <Wrap className="mt-20">
      <div className="grid gap-6 rounded-[32px] border border-line bg-white p-8 sm:p-10 lg:grid-cols-[1.2fr_1fr_1fr_1fr] lg:items-center">
        <div>
          {s.eyebrow && <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-600">{s.eyebrow}</p>}
          <h2 className="mt-1 text-2xl font-extrabold text-ink">{s.title || 'Customer support'}</h2>
        </div>
        {c.phoneDisplay ? (
          <a href={c.phoneHref || undefined} className="flex items-center gap-3 rounded-2xl bg-cloud p-4 ring-1 ring-line hover:ring-brand-300">
            <Phone className="h-6 w-6 text-brand-700" />
            <span>
              <span className="block text-xs text-ink-faint">Call {c.hours}</span>
              <span className="font-bold text-ink">{c.phoneDisplay}</span>
            </span>
          </a>
        ) : <span />}
        {c.email ? (
          <a href={`mailto:${c.email}`} className="flex items-center gap-3 rounded-2xl bg-cloud p-4 ring-1 ring-line hover:ring-brand-300">
            <Mail className="h-6 w-6 text-brand-700" />
            <span className="min-w-0">
              <span className="block text-xs text-ink-faint">Email us</span>
              <span className="block truncate font-bold text-ink">{c.email}</span>
            </span>
          </a>
        ) : <span />}
        <Link to="/help" className="flex items-center gap-3 rounded-2xl bg-cloud p-4 ring-1 ring-line hover:ring-brand-300">
          <MessageCircle className="h-6 w-6 text-brand-700" />
          <span>
            <span className="block text-xs text-ink-faint">Self-service</span>
            <span className="font-bold text-ink">Help centre & FAQs</span>
          </span>
        </Link>
      </div>
    </Wrap>
  );
}

// ------------------------------------------------------------------ page

export function HomePage() {
  const quick = useQuickSearch();
  const { data: hp, error, loading } = useCms(() => cms.homepage(), []);
  useSeo(hp ? seoOf('eYatra — Flights across Nepal', { seo: hp.layout.seo }) : { title: null });

  const render = (s: HomeSection): ReactNode => {
    if (!hp || !s.enabled) return null;
    const by: Record<HomeSectionKey, () => ReactNode> = {
      trust: () => <Trust />,
      banners: () => <Banners items={hp.banners} s={s} />,
      campaigns: () => <Campaigns items={hp.promotions} s={s} />,
      routes: () => <Routes items={hp.routes} s={s} quick={quick} />,
      destinations: () => <Destinations items={hp.destinations} s={s} quick={quick} />,
      howItWorks: () => <HowItWorks s={s} />,
      inspiration: () => <Inspiration items={hp.articles} s={s} quick={quick} />,
      whyChoose: () => <WhyChoose items={hp.features} s={s} body={hp.layout.whyChooseBody} />,
      support: () => <Support s={s} />,
    };
    return <div key={s.key}>{by[s.key]?.()}</div>;
  };

  return (
    <>
      <Hero hp={hp} quick={quick} loading={loading} />
      {/* If the CMS is unreachable the booking site still works: hero + search, trust strip and support. */}
      {error && (
        <>
          <Trust />
          <Support s={{ key: 'support', enabled: true, eyebrow: 'Customer support', title: 'We’re here before, during and after your flight.' }} />
        </>
      )}
      {hp?.layout.sections.map(render)}
    </>
  );
}
