import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpDown, CalendarDays, Check, ChevronDown, Globe2, Info, Minus, Plane, PlaneLanding, PlaneTakeoff, Plus, Search, Ticket, Users, X } from 'lucide-react';
import type { Airport } from '@eyatra/shared';
import { cx } from '@eyatra/ui';
import { useApp } from '../lib/app-context';
import type { SearchParams } from '../lib/api';
import { destinationOf } from '../lib/destinations';
import { addDays, fmtDate, nepalToday } from '../lib/format';
import { searchToQuery } from '../lib/store';
import { DatePicker } from './DatePicker';
import { Button, Segmented } from './ui';

/** The airline prices by nationality: Nepali and Indian fares are quoted in NPR, other foreign nationals in USD. */
const NATIONALITIES = [
  { code: 'NP', label: 'Nepali', hint: 'Nepali citizens · fares in NPR' },
  { code: 'IN', label: 'Indian', hint: 'Indian nationals · fares in NPR' },
  { code: 'US', label: 'Foreign national', hint: 'All other nationalities · fares in USD' },
];

/* ------------------------------------------------------------ field shell */

function Cell({ label, icon, children, className, active, error }: { label: string; icon: ReactNode; children: ReactNode; className?: string; active?: boolean; error?: boolean }) {
  return (
    <div className={cx('relative h-full rounded-2xl bg-white px-4 py-3 ring-1 ring-inset transition-shadow', error ? 'ring-rhodo-500' : active ? 'ring-2 ring-brand-500' : 'ring-line-strong hover:ring-brand-300', className)}>
      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-faint">
        {icon}
        {label}
      </span>
      {children}
    </div>
  );
}

/* --------------------------------------------------------- airport picker */

export function AirportPicker({ label, icon, value, onChange, airports, exclude, invalid }: { label: string; icon: ReactNode; value: string; onChange: (code: string) => void; airports: Airport[]; exclude?: string; invalid?: boolean }) {
  const id = useId();
  const selected = airports.find((a) => a.code === value);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    return airports
      .filter((a) => a.code !== exclude)
      .filter((a) => {
        if (!q) return true;
        const info = destinationOf(a.code);
        return a.code.toLowerCase().startsWith(q) || a.name.toLowerCase().includes(q) || (a.city ?? '').toLowerCase().includes(q) || (info?.airport ?? '').toLowerCase().includes(q);
      });
  }, [airports, query, exclude]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => {
    if (open) document.getElementById(`${id}-opt-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, id]);

  const choose = (a: Airport) => {
    onChange(a.code);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div ref={ref} className="relative h-full min-w-0">
      <Cell label={label} icon={icon} active={open} error={invalid} className="cursor-text" >
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <div className="mt-0.5 flex items-baseline gap-2" onClick={() => inputRef.current?.focus()}>
          <input
            ref={inputRef}
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-invalid={invalid || undefined}
            autoComplete="off"
            placeholder={airports.length ? 'City or airport' : 'Loading…'}
            className="w-full min-w-0 bg-transparent text-lg font-extrabold text-ink placeholder:text-base placeholder:font-medium placeholder:text-ink-faint focus:outline-none"
            value={open ? query : (selected?.name ?? query)}
            onFocus={() => {
              setOpen(true);
              setQuery('');
              setActive(0);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, options.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === 'Enter' && open && options[active]) {
                e.preventDefault();
                choose(options[active]);
              } else if (e.key === 'Escape') setOpen(false);
              else if (e.key === 'Tab' && open && query && options[active]) choose(options[active]);
            }}
          />
          {selected && !open && <span className="shrink-0 rounded-md bg-mist px-1.5 py-0.5 text-xs font-bold text-ink-soft">{selected.code}</span>}
        </div>
        <p className="truncate text-xs text-ink-faint">{selected ? (destinationOf(selected.code)?.airport ?? `${selected.code} airport`) : 'Type to search'}</p>
      </Cell>
      {open && (
        <ul id={`${id}-list`} role="listbox" className="absolute left-0 top-full z-30 mt-2 max-h-80 w-full min-w-[18rem] animate-slide-up overflow-auto rounded-2xl border border-line bg-white p-1.5 shadow-[var(--shadow-float)]">
          {!query && <li className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-ink-faint">Domestic airports</li>}
          {options.length === 0 && <li className="px-3 py-4 text-sm text-ink-faint">No matching airports</li>}
          {options.map((a, i) => (
            <li
              key={a.code}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(a);
              }}
              onMouseEnter={() => setActive(i)}
              className={cx('flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5', i === active && 'bg-brand-50')}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-mist text-ink-faint">
                <Plane className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold text-ink">{a.name}</span>
                <span className="block truncate text-xs text-ink-faint">{destinationOf(a.code)?.airport ?? a.city ?? 'Nepal'}</span>
              </span>
              <span className="rounded-md bg-white px-2 py-0.5 text-xs font-bold text-brand-700 ring-1 ring-line">{a.code}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- travellers */

function Counter({ label, hint, value, min, max, onChange, disabled }: { label: string; hint: string; value: number; min: number; max: number; onChange: (n: number) => void; disabled?: boolean }) {
  return (
    <div className={cx('flex items-center justify-between py-3.5', disabled && 'opacity-55')}>
      <div>
        <p className="font-bold text-ink">{label}</p>
        <p className="text-xs text-ink-faint">{hint}</p>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={`Fewer ${label}`} className="flex h-9 w-9 items-center justify-center rounded-full ring-1 ring-line-strong hover:bg-mist disabled:opacity-35" disabled={disabled || value <= min} onClick={() => onChange(value - 1)}>
          <Minus className="h-4 w-4" />
        </button>
        <span className="w-5 text-center text-lg font-extrabold tabular" aria-live="polite">
          {value}
        </span>
        <button type="button" aria-label={`More ${label}`} className="flex h-9 w-9 items-center justify-center rounded-full ring-1 ring-line-strong hover:bg-mist disabled:opacity-35" disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- fare type */

/** Same trigger, list and keyboard behaviour as the airport pickers. */
function FareTypePicker({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const id = useId();
  const selected = NATIONALITIES.find((n) => n.code === value) ?? NATIONALITIES[0];
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const choose = (code: string) => {
    onChange(code);
    setOpen(false);
  };
  const openList = () => {
    setActive(Math.max(0, NATIONALITIES.findIndex((n) => n.code === value)));
    setOpen(true);
  };

  return (
    <div ref={ref} className="relative min-w-[11.5rem]">
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-opt-${active}` : undefined}
        aria-label="Fare type — passenger nationality (affects fare and currency)"
        className="block w-full text-left"
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) openList();
            else setActive((a) => Math.min(Math.max(a + (e.key === 'ArrowDown' ? 1 : -1), 0), NATIONALITIES.length - 1));
          } else if ((e.key === 'Enter' || e.key === ' ') && open) {
            e.preventDefault();
            choose(NATIONALITIES[active].code);
          } else if (e.key === 'Escape') setOpen(false);
          else if (e.key === 'Tab') setOpen(false);
        }}
      >
        <Cell label="Fare type" icon={<Ticket className="h-3.5 w-3.5" />} active={open} className="py-2">
          <span className="flex items-center justify-between gap-2">
            <span className="block truncate text-base font-extrabold text-ink">{selected.label}</span>
            <ChevronDown className={cx('h-4 w-4 shrink-0 text-ink-faint transition-transform', open && 'rotate-180')} aria-hidden />
          </span>
        </Cell>
      </button>
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label="Fare type" className="absolute right-0 top-full z-30 mt-2 max-h-80 w-full min-w-[18rem] animate-slide-up overflow-auto rounded-2xl border border-line bg-white p-1.5 shadow-[var(--shadow-float)]">
          {NATIONALITIES.map((n, i) => (
            <li
              key={n.code}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={n.code === value}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(n.code);
              }}
              onMouseEnter={() => setActive(i)}
              className={cx('flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5', i === active && 'bg-brand-50')}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-mist text-ink-faint">
                <Globe2 className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold text-ink">{n.label}</span>
                <span className="block truncate text-xs text-ink-faint">{n.hint}</span>
              </span>
              {n.code === value && <Check className="h-4 w-4 shrink-0 text-brand-700" aria-hidden />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------- form */

export function SearchForm({ initial, compact = false, onSubmitted }: { initial?: SearchParams | null; compact?: boolean; onSubmitted?: () => void }) {
  const { airports, airportsError, meta } = useApp();
  const navigate = useNavigate();
  const today = nepalToday();
  const [p, setP] = useState<SearchParams>(initial ?? { origin: 'KTM', destination: '', departureDate: addDays(today, 1), returnDate: null, tripType: 'ONE_WAY', nationality: 'NP', adults: 1, children: 0, infants: 0 });
  const [paxOpen, setPaxOpen] = useState(false);
  const [cal, setCal] = useState<null | 'start' | 'end'>(null);
  const [error, setError] = useState<{ field: string; msg: string } | null>(null);
  const [spin, setSpin] = useState(false);
  const paxRef = useRef<HTMLDivElement>(null);
  const infantsSupported = meta?.airlines.some((a) => a.configured && a.capabilities.infants) ?? false;
  const roundTripSupported = meta ? meta.airlines.some((a) => a.capabilities.roundTrip) : true;

  useEffect(() => {
    if (initial) setP(initial);
  }, [initial]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => !paxRef.current?.contains(e.target as Node) && setPaxOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const set = <K extends keyof SearchParams>(k: K, v: SearchParams[K]) => {
    setP((x) => ({ ...x, [k]: v }));
    setError(null);
  };
  const total = p.adults + p.children + p.infants;
  const round = p.tripType === 'ROUND_TRIP';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!p.origin) return setError({ field: 'origin', msg: 'Choose where you are flying from.' });
    if (!p.destination) return setError({ field: 'destination', msg: 'Choose where you are flying to.' });
    if (p.origin === p.destination) return setError({ field: 'destination', msg: 'Origin and destination must be different.' });
    if (p.departureDate < today) return setError({ field: 'date', msg: 'Departure date can’t be in the past.' });
    if (round && (!p.returnDate || p.returnDate < p.departureDate)) return setError({ field: 'return', msg: 'Choose a return date on or after departure.' });
    setError(null);
    onSubmitted?.();
    navigate(`/flights?${searchToQuery(p)}`);
  };

  const setTrip = (t: SearchParams['tripType']) => setP((x) => ({ ...x, tripType: t, returnDate: t === 'ROUND_TRIP' ? (x.returnDate ?? addDays(x.departureDate, 3)) : null }));

  const swap = () => {
    setSpin((s) => !s);
    setP((x) => ({ ...x, origin: x.destination, destination: x.origin }));
  };

  return (
    <form onSubmit={submit} noValidate className={cx('rounded-[28px] bg-white', compact ? 'p-3 sm:p-4' : 'p-4 shadow-[var(--shadow-float)] ring-1 ring-black/5 sm:p-6')} aria-label="Search flights">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 sm:mb-4">
        <Segmented
          label="Trip type"
          value={p.tripType}
          onChange={setTrip}
          options={[
            { value: 'ONE_WAY', label: 'One way' },
            { value: 'ROUND_TRIP', label: 'Round trip', disabled: !roundTripSupported },
          ]}
        />
        <FareTypePicker value={p.nationality} onChange={(c) => set('nationality', c)} />
      </div>

      <div className={cx('grid gap-2.5', compact ? 'lg:grid-cols-[1fr_1fr_1.25fr_0.9fr_auto]' : 'lg:grid-cols-[1fr_1fr_1.3fr_0.95fr]')}>
        {/* From / To with swap */}
        <div className="relative grid gap-2.5 sm:grid-cols-2 lg:col-span-2">
          <AirportPicker label="From" icon={<PlaneTakeoff className="h-3.5 w-3.5" />} value={p.origin} onChange={(c) => set('origin', c)} airports={airports} exclude={p.destination} invalid={error?.field === 'origin'} />
          <AirportPicker label="To" icon={<PlaneLanding className="h-3.5 w-3.5" />} value={p.destination} onChange={(c) => set('destination', c)} airports={airports} exclude={p.origin} invalid={error?.field === 'destination'} />
          <button
            type="button"
            onClick={swap}
            aria-label="Swap origin and destination"
            className="absolute right-5 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white text-brand-700 shadow-md ring-1 ring-line-strong transition-colors hover:bg-brand-700 hover:text-white sm:left-1/2 sm:right-auto sm:-translate-x-1/2"
          >
            <ArrowUpDown className={cx('h-4 w-4 transition-transform duration-300 sm:-rotate-90', spin && 'rotate-180 sm:rotate-90')} />
          </button>
        </div>

        {/* Dates */}
        <div className="relative">
          <div className="grid h-full grid-cols-2 gap-2.5">
            <button type="button" onClick={() => setCal('start')} className="block h-full w-full text-left" aria-haspopup="dialog" aria-expanded={cal === 'start'}>
              <Cell label="Departure" icon={<CalendarDays className="h-3.5 w-3.5" />} active={cal === 'start'} error={error?.field === 'date'}>
                <span className="mt-0.5 block text-lg font-extrabold text-ink">{fmtDate(p.departureDate, { day: 'numeric', month: 'short' })}</span>
                <span className="block text-xs text-ink-faint">{fmtDate(p.departureDate, { weekday: 'long' })}</span>
              </Cell>
            </button>
            {round ? (
              <button type="button" onClick={() => setCal('end')} className="block h-full w-full text-left" aria-haspopup="dialog" aria-expanded={cal === 'end'}>
                <Cell label="Return" icon={<CalendarDays className="h-3.5 w-3.5" />} active={cal === 'end'} error={error?.field === 'return'}>
                  <span className="mt-0.5 block text-lg font-extrabold text-ink">{p.returnDate ? fmtDate(p.returnDate, { day: 'numeric', month: 'short' }) : 'Add date'}</span>
                  <span className="flex items-center justify-between text-xs text-ink-faint">
                    {p.returnDate ? fmtDate(p.returnDate, { weekday: 'long' }) : ' '}
                  </span>
                </Cell>
              </button>
            ) : (
              <button type="button" disabled={!roundTripSupported} onClick={() => (setTrip('ROUND_TRIP'), setCal('end'))} className="block h-full w-full text-left disabled:opacity-50">
                <Cell label="Return" icon={<CalendarDays className="h-3.5 w-3.5" />} className="border-dashed">
                  <span className="mt-0.5 block text-lg font-extrabold text-brand-700">+ Add return</span>
                  <span className="block truncate text-xs text-ink-faint">Save time on the way back</span>
                </Cell>
              </button>
            )}
          </div>
          {round && cal === 'end' && p.returnDate && (
            <button type="button" onClick={() => (setTrip('ONE_WAY'), setCal(null))} className="absolute right-2 top-2 z-10 rounded-full p-1 text-ink-faint hover:bg-mist" aria-label="Remove return flight">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <DatePicker
            open={cal !== null}
            onClose={() => setCal(null)}
            min={today}
            start={p.departureDate}
            end={p.returnDate ?? null}
            range={round}
            picking={cal ?? 'start'}
            onChange={(s, e, done) => {
              setP((x) => ({ ...x, departureDate: s, returnDate: round ? e : null }));
              setError(null);
              if (done) setCal(null);
            }}
            footer={
              <p className="flex items-center gap-1.5 text-xs text-ink-faint">
                <Info className="h-3.5 w-3.5" /> Dates are in Nepal time. Fares are confirmed live after you search.
              </p>
            }
          />
        </div>

        {/* Travellers */}
        <div ref={paxRef} className="relative h-full">
          <button type="button" onClick={() => setPaxOpen((o) => !o)} aria-expanded={paxOpen} aria-haspopup="dialog" className="block h-full w-full text-left">
            <Cell label="Travellers" icon={<Users className="h-3.5 w-3.5" />} active={paxOpen}>
              <span className="mt-0.5 block text-lg font-extrabold text-ink">
                {total} {total === 1 ? 'Traveller' : 'Travellers'}
              </span>
              <span className="block truncate text-xs text-ink-faint">
                {p.adults} Adult{p.adults > 1 ? 's' : ''}
                {p.children ? `, ${p.children} Child${p.children > 1 ? 'ren' : ''}` : ''}
                {p.infants ? `, ${p.infants} Infant${p.infants > 1 ? 's' : ''}` : ''} · Economy
              </span>
            </Cell>
          </button>
          {paxOpen && (
            <div role="dialog" aria-label="Travellers" className="absolute right-0 top-full z-30 mt-2 w-[min(340px,calc(100vw-2rem))] animate-slide-up divide-y divide-line rounded-3xl border border-line bg-white px-5 py-1 shadow-[var(--shadow-float)]">
              <Counter label="Adults" hint="12 years and above" value={p.adults} min={1} max={8 - p.children} onChange={(n) => set('adults', n)} />
              <Counter label="Children" hint="2–11 years" value={p.children} min={0} max={8 - p.adults} onChange={(n) => set('children', n)} />
              <Counter label="Infants" hint="Under 2 years, on lap" value={p.infants} min={0} max={infantsSupported ? p.adults : 0} onChange={(n) => set('infants', n)} disabled={!infantsSupported} />
              {!infantsSupported && <p className="py-3 text-xs leading-relaxed text-ink-soft">Infants can’t be booked online with our current airline partner. Book adults and children here, then contact the airline to add an infant.</p>}
              <div className="py-3">
                <Button type="button" size="sm" className="w-full" onClick={() => setPaxOpen(false)}>
                  Done
                </Button>
              </div>
            </div>
          )}
        </div>

        {compact && (
          <Button type="submit" variant="accent" className="h-auto min-h-14 px-6">
            <Search className="h-4 w-4" /> Update
          </Button>
        )}
      </div>

      {(error || airportsError) && (
        <p className="mt-3 text-sm font-semibold text-rhodo-600" role="alert">
          {error?.msg ?? airportsError}
        </p>
      )}

      {!compact && (
        <div className="mt-4 flex flex-col-reverse items-stretch justify-between gap-3 sm:mt-5 sm:flex-row sm:items-center">
          <p className="flex items-center justify-center gap-1.5 text-xs text-ink-faint sm:justify-start">
            <Info className="h-3.5 w-3.5" /> Live seats and fares from the airline · All taxes included
          </p>
          <Button type="submit" variant="accent" size="lg" className="sm:min-w-56">
            <Search className="h-5 w-5" /> Search flights
          </Button>
        </div>
      )}
    </form>
  );
}
