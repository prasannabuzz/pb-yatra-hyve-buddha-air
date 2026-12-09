import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PromoSlot } from '../components/CmsBlocks';
import { ArrowLeft, ArrowRight, Moon, Pencil, PlaneTakeoff, RefreshCw, SearchX, SlidersHorizontal, Sun, Sunrise, Sunset, X } from 'lucide-react';
import type { PricedOffer, SearchResponse } from '@eyatra/shared';
import { cx } from '@eyatra/ui';
import { FlightCard } from '../components/FlightCard';
import { SearchForm } from '../components/SearchForm';
import { Alert, Button, Card, EmptyState, Modal, Segmented, Skeleton, Stepper } from '../components/ui';
import { useApp } from '../lib/app-context';
import { api, ApiError } from '../lib/api';
import { addDays, fmtDate, money, nepalToday, newIdempotencyKey } from '../lib/format';
import { queryToSearch, saveCheckout, searchToQuery } from '../lib/store';

type SortKey = 'price' | 'time' | 'duration';
type Slot = 'early' | 'morning' | 'afternoon' | 'evening';

const SLOTS: { key: Slot; label: string; range: string; Icon: typeof Sun; test: (min: number) => boolean }[] = [
  { key: 'early', label: 'Early', range: 'Before 08:00', Icon: Sunrise, test: (m) => m < 480 },
  { key: 'morning', label: 'Morning', range: '08:00–12:00', Icon: Sun, test: (m) => m >= 480 && m < 720 },
  { key: 'afternoon', label: 'Afternoon', range: '12:00–17:00', Icon: Sunset, test: (m) => m >= 720 && m < 1020 },
  { key: 'evening', label: 'Evening', range: 'After 17:00', Icon: Moon, test: (m) => m >= 1020 },
];
const toMin = (t: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : 0);

interface Filters {
  slots: Slot[];
  refundableOnly: boolean;
  airlines: string[];
  maxPrice: number | null;
}
const NO_FILTERS: Filters = { slots: [], refundableOnly: false, airlines: [], maxPrice: null };

function applyFilters(offers: PricedOffer[], f: Filters, sort: SortKey) {
  return offers
    .filter((o) => !f.slots.length || f.slots.some((s) => SLOTS.find((x) => x.key === s)!.test(toMin(o.departureTime))))
    .filter((o) => !f.refundableOnly || o.refundable === true)
    .filter((o) => !f.airlines.length || f.airlines.includes(o.airlineName))
    .filter((o) => f.maxPrice === null || o.totalAmount <= f.maxPrice)
    .sort((a, b) => (sort === 'price' ? a.totalAmount - b.totalAmount : sort === 'duration' ? (a.durationMinutes ?? 999) - (b.durationMinutes ?? 999) : (a.departureTime ?? '').localeCompare(b.departureTime ?? '')));
}

function FilterPanel({ offers, f, setF }: { offers: PricedOffer[]; f: Filters; setF: (f: Filters) => void }) {
  const cur = offers[0]?.currency ?? 'NPR';
  const airlines = [...new Set(offers.map((o) => o.airlineName))];
  const prices = offers.map((o) => o.totalAmount);
  const min = prices.length ? Math.min(...prices) : 0;
  const max = prices.length ? Math.max(...prices) : 0;
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  return (
    <div className="space-y-6">
      <FilterGroup title="Departure time">
        <div className="grid grid-cols-2 gap-2">
          {SLOTS.map(({ key, label, range, Icon }) => {
            const on = f.slots.includes(key);
            const n = offers.filter((o) => SLOTS.find((x) => x.key === key)!.test(toMin(o.departureTime))).length;
            return (
              <button key={key} type="button" aria-pressed={on} disabled={!n} onClick={() => setF({ ...f, slots: toggle(f.slots, key) })} className={cx('rounded-xl p-2.5 text-left ring-1 transition-colors disabled:opacity-40', on ? 'bg-brand-50 ring-brand-500' : 'ring-line hover:ring-brand-300')}>
                <Icon className={cx('h-4 w-4', on ? 'text-brand-700' : 'text-ink-faint')} />
                <span className="mt-1 block text-sm font-bold text-ink">{label}</span>
                <span className="block text-[11px] text-ink-faint">{range}</span>
              </button>
            );
          })}
        </div>
      </FilterGroup>
      {prices.length > 1 && max > min && (
        <FilterGroup title="Maximum price">
          <input type="range" min={min} max={max} step={cur === 'NPR' ? 50 : 1} value={f.maxPrice ?? max} onChange={(e) => setF({ ...f, maxPrice: Number(e.target.value) >= max ? null : Number(e.target.value) })} className="w-full accent-brand-700" aria-label="Maximum total price" />
          <div className="mt-1 flex justify-between text-xs text-ink-faint">
            <span>{money(min, cur)}</span>
            <span className="font-bold text-ink">{money(f.maxPrice ?? max, cur)}</span>
          </div>
        </FilterGroup>
      )}
      <FilterGroup title="Fare type">
        <label className="flex cursor-pointer items-center justify-between rounded-xl px-1 py-1.5 text-sm font-semibold text-ink">
          Refundable fares only
          <input type="checkbox" checked={f.refundableOnly} onChange={(e) => setF({ ...f, refundableOnly: e.target.checked })} className="h-5 w-5 accent-brand-700" />
        </label>
      </FilterGroup>
      <FilterGroup title="Airlines">
        {airlines.map((a) => (
          <label key={a} className="flex cursor-pointer items-center justify-between rounded-xl px-1 py-1.5 text-sm font-semibold text-ink">
            <span>
              {a} <span className="font-normal text-ink-faint">({offers.filter((o) => o.airlineName === a).length})</span>
            </span>
            <input type="checkbox" checked={!f.airlines.length || f.airlines.includes(a)} onChange={() => setF({ ...f, airlines: f.airlines.length ? toggle(f.airlines, a) : airlines.filter((x) => x !== a) })} className="h-5 w-5 accent-brand-700" />
          </label>
        ))}
      </FilterGroup>
    </div>
  );
}

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-ink-faint">{title}</p>
      {children}
    </div>
  );
}

function DateStrip({ date, onPick, min }: { date: string; onPick: (d: string) => void; min: string }) {
  const days = [-3, -2, -1, 0, 1, 2, 3].map((n) => addDays(date, n));
  return (
    <div className="flex items-stretch gap-1.5 overflow-x-auto scrollbar-none">
      {days.map((d) => {
        const disabled = d < min;
        const active = d === date;
        return (
          <button key={d} type="button" disabled={disabled} onClick={() => onPick(d)} aria-current={active ? 'date' : undefined} className={cx('min-w-[4.5rem] flex-1 rounded-2xl px-2 py-2 text-center transition-colors disabled:opacity-30', active ? 'bg-brand-700 text-white shadow-md' : 'bg-white ring-1 ring-line hover:ring-brand-300')}>
            <span className={cx('block text-[11px] font-semibold uppercase', active ? 'text-brand-100' : 'text-ink-faint')}>{fmtDate(d, { weekday: 'short' })}</span>
            <span className="block text-sm font-extrabold">{fmtDate(d, { day: 'numeric', month: 'short' })}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ResultsPage() {
  const [params] = useSearchParams();
  const search = useMemo(() => queryToSearch(params), [params]);
  const navigate = useNavigate();
  const { airports } = useApp();
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [out, setOut] = useState<PricedOffer | null>(null);
  const [inb, setInb] = useState<PricedOffer | null>(null);
  const [leg, setLeg] = useState<'out' | 'in'>('out');
  const [sort, setSort] = useState<SortKey>('price');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [editing, setEditing] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const run = useCallback(async () => {
    if (!search) return;
    setLoading(true);
    setError(null);
    setData(null);
    setOut(null);
    setInb(null);
    setLeg('out');
    setFilters(NO_FILTERS);
    try {
      setData(await api.search(search));
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'ERROR', 'Search failed'));
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void run();
  }, [run]);

  if (!search) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10">
        <SearchForm />
      </div>
    );
  }

  const name = (c: string) => airports.find((a) => a.code === c)?.name ?? c;
  const pax = search.adults + search.children;
  const round = search.tripType === 'ROUND_TRIP';
  const ready = out && (!round || inb);
  const total = (out?.totalAmount ?? 0) + (inb?.totalAmount ?? 0);
  const expired = data && out && new Date(out.expiresAt).getTime() < Date.now();
  const legOffers = (leg === 'out' ? data?.outbound : data?.inbound) ?? [];
  const visible = applyFilters(legOffers, filters, sort);
  const activeFilters = filters.slots.length + (filters.refundableOnly ? 1 : 0) + (filters.airlines.length ? 1 : 0) + (filters.maxPrice !== null ? 1 : 0);
  const cur = data?.outbound[0]?.currency ?? 'NPR';
  const cheapest = legOffers.length ? Math.min(...legOffers.map((o) => o.totalAmount)) : null;

  const changeDate = (d: string) => {
    const next = { ...search, departureDate: leg === 'out' ? d : search.departureDate, returnDate: leg === 'in' ? d : search.returnDate };
    if (next.returnDate && next.returnDate < next.departureDate) next.returnDate = next.departureDate;
    navigate(`/flights?${searchToQuery(next)}`);
  };

  const choose = (o: PricedOffer) => {
    if (leg === 'out') {
      setOut(o);
      if (round) {
        setLeg('in');
        setFilters(NO_FILTERS);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else setInb(o);
  };

  const proceed = () => {
    if (!out) return;
    saveCheckout({ search, outbound: out, inbound: inb, idempotencyKey: newIdempotencyKey() });
    navigate('/checkout');
  };

  return (
    <div className="pb-36">
      {/* ------------------------------------------------ search summary */}
      <div className="border-b border-line bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 sm:flex">
                <PlaneTakeoff className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h1 className="flex flex-wrap items-center gap-x-2 text-lg font-extrabold text-ink sm:text-xl">
                  {name(search.origin)} <ArrowRight className="h-4 w-4 text-ink-faint" aria-label="to" /> {name(search.destination)}
                  {round && <span className="rounded-full bg-mist px-2 py-0.5 text-xs font-bold text-ink-soft">Round trip</span>}
                </h1>
                <p className="text-sm text-ink-soft">
                  {fmtDate(search.departureDate)}
                  {round && search.returnDate ? ` – ${fmtDate(search.returnDate)}` : ''} · {search.adults} Adult{search.adults > 1 ? 's' : ''}
                  {search.children ? `, ${search.children} Child${search.children > 1 ? 'ren' : ''}` : ''}
                  {search.infants ? `, ${search.infants} Infant` : ''} · {search.nationality === 'NP' ? 'Nepali' : search.nationality === 'IN' ? 'Indian' : 'Foreign'} fare
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <Stepper current={0} className="hidden md:block" />
              <Button variant="secondary" size="sm" onClick={() => setEditing((e) => !e)} aria-expanded={editing}>
                {editing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />} {editing ? 'Close' : 'Modify'}
              </Button>
            </div>
          </div>
          {editing && (
            <div className="mt-4 animate-fade-in rounded-[28px] bg-mist p-1">
              <SearchForm initial={search} compact onSubmitted={() => setEditing(false)} />
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* CMS campaign slot — content only; never touches fares or results. */}
        <PromoSlot placement="RESULTS_TOP" className="mb-5" />
        {round && (
          <div className="mb-4 grid grid-cols-2 gap-2">
            {(['out', 'in'] as const).map((l) => {
              const sel = l === 'out' ? out : inb;
              return (
                <button key={l} onClick={() => setLeg(l)} disabled={l === 'in' && !data} className={cx('rounded-2xl p-3 text-left ring-1 transition-colors sm:p-4', leg === l ? 'bg-white shadow-[var(--shadow-lift)] ring-brand-500' : 'bg-white/60 ring-line hover:bg-white')}>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">{l === 'out' ? '1 · Departure' : '2 · Return'}</span>
                  <span className="block truncate font-extrabold text-ink">
                    {l === 'out' ? `${search.origin} → ${search.destination}` : `${search.destination} → ${search.origin}`} · {fmtDate(l === 'out' ? search.departureDate : search.returnDate!, { day: 'numeric', month: 'short' })}
                  </span>
                  <span className={cx('block truncate text-xs', sel ? 'font-semibold text-emerald-700' : 'text-ink-faint')}>{sel ? `✓ ${sel.flightNumber} · ${sel.departureTime} · ${money(sel.totalAmount, sel.currency)}` : 'Not selected yet'}</span>
                </button>
              );
            })}
          </div>
        )}

        <DateStrip date={leg === 'out' ? search.departureDate : search.returnDate!} onPick={changeDate} min={leg === 'out' ? nepalToday() : search.departureDate} />

        {search.infants > 0 && (
          <Alert tone="warning" title="Infants can’t be booked online" className="mt-4">
            The airline doesn’t accept infant passengers through its booking API. Fares below are for {search.adults} adult(s){search.children ? ` and ${search.children} child(ren)` : ''} only — contact the airline to add the infant.
          </Alert>
        )}
        {data?.warnings.map((w) => (
          <Alert key={w} tone="info" className="mt-4">
            {w}
          </Alert>
        ))}

        <div className="mt-6 grid gap-6 lg:grid-cols-[280px_1fr]">
          {/* ------------------------------------------------- filters */}
          <aside className="hidden lg:block">
            <Card className="sticky top-24 p-5">
              <div className="mb-5 flex items-center justify-between">
                <p className="font-bold text-ink">Filters</p>
                {activeFilters > 0 && (
                  <button onClick={() => setFilters(NO_FILTERS)} className="text-xs font-bold text-brand-700">
                    Reset
                  </button>
                )}
              </div>
              {loading ? <Skeleton className="h-64" /> : <FilterPanel offers={legOffers} f={filters} setF={setFilters} />}
            </Card>
          </aside>

          <section aria-label="Available flights" className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-soft" aria-live="polite">
                {loading ? 'Checking live seats with the airline…' : data ? (
                  <>
                    <b className="text-ink">{visible.length}</b> of {legOffers.length} flights{cheapest !== null && <> · from <b className="text-ink">{money(cheapest, cur)}</b></>}
                  </>
                ) : null}
              </p>
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" className="lg:hidden" onClick={() => setFiltersOpen(true)}>
                  <SlidersHorizontal className="h-4 w-4" /> Filters{activeFilters ? ` (${activeFilters})` : ''}
                </Button>
                <Segmented
                  size="sm"
                  label="Sort flights"
                  value={sort}
                  onChange={setSort}
                  options={[
                    { value: 'price', label: 'Cheapest' },
                    { value: 'time', label: 'Earliest' },
                    { value: 'duration', label: 'Fastest' },
                  ]}
                />
              </div>
            </div>

            {loading && (
              <div className="space-y-3" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <Card key={i} className="p-5">
                    <div className="flex items-center gap-4">
                      <Skeleton className="h-11 w-11 rounded-xl" />
                      <Skeleton className="h-5 w-40" />
                      <Skeleton className="ml-auto h-8 w-28" />
                    </div>
                    <Skeleton className="mt-5 h-10 w-2/3" />
                  </Card>
                ))}
              </div>
            )}

            {error && (
              <Alert
                tone="error"
                title={error.code === 'PROVIDER_NOT_CONFIGURED' ? 'Flight search is not available yet' : error.code === 'PROVIDER_TIMEOUT' ? 'The airline is taking too long to respond' : 'We could not load flights'}
                action={
                  error.code !== 'PROVIDER_NOT_CONFIGURED' && (
                    <Button variant="secondary" size="sm" onClick={run}>
                      <RefreshCw className="h-4 w-4" /> Try again
                    </Button>
                  )
                }
              >
                {error.message}
              </Alert>
            )}

            {data && legOffers.length === 0 && (
              <EmptyState icon={<SearchX className="h-6 w-6" />} title="No seats available on this date" action={<Button variant="secondary" onClick={() => changeDate(addDays(leg === 'out' ? search.departureDate : search.returnDate!, 1))}>Try the next day <ArrowRight className="h-4 w-4" /></Button>}>
                The airline has no bookable flights for this date and party size.
              </EmptyState>
            )}
            {data && legOffers.length > 0 && visible.length === 0 && (
              <EmptyState icon={<SlidersHorizontal className="h-6 w-6" />} title="No flights match your filters" action={<Button variant="secondary" onClick={() => setFilters(NO_FILTERS)}>Clear filters</Button>} />
            )}
            {data && (
              <div className="space-y-3">
                {visible.map((o) => (
                  <FlightCard key={o.offerId} offer={o} selected={(leg === 'out' ? out : inb)?.offerId === o.offerId} onSelect={() => choose(o)} paxCount={pax} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <Modal open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filters" footer={<div className="flex gap-2"><Button variant="secondary" className="flex-1" onClick={() => setFilters(NO_FILTERS)}>Reset</Button><Button className="flex-1" onClick={() => setFiltersOpen(false)}>Show {visible.length} flights</Button></div>}>
        <FilterPanel offers={legOffers} f={filters} setF={setFilters} />
      </Modal>

      {/* ---------------------------------------------- selection bar */}
      {out && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 shadow-[0_-12px_40px_rgba(16,24,40,0.10)] backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="min-w-0 text-sm">
              <p className="truncate font-semibold text-ink">
                {out.flightNumber} · {out.departureTime}
                {inb ? ` ⇄ ${inb.flightNumber} · ${inb.departureTime}` : round ? <span className="font-normal text-ink-faint"> · now choose your return</span> : ''}
              </p>
              <p className="text-ink-soft">
                Total <span className="text-xl font-extrabold tabular text-brand-800">{money(total, cur)}</span> <span className="text-xs">for {pax} traveller{pax > 1 ? 's' : ''}, taxes incl.</span>
              </p>
            </div>
            <div className="flex gap-2">
              {round && leg === 'in' && !inb && (
                <Button variant="secondary" onClick={() => setLeg('out')}>
                  <ArrowLeft className="h-4 w-4" /> Departure
                </Button>
              )}
              {expired ? (
                <Button variant="secondary" onClick={run}>
                  Prices expired — search again
                </Button>
              ) : (
                <Button variant="accent" size="lg" disabled={!ready} onClick={proceed}>
                  Continue <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
