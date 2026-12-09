import { useState } from 'react';
import { Armchair, Check, ChevronDown, Luggage, Plane, ShieldCheck, ShieldX } from 'lucide-react';
import type { FareBreakdown, PricedOffer } from '@eyatra/shared';
import { cx } from '@eyatra/ui';
import { AirlineLogo } from './AirlineLogo';
import { fmtDuration, money } from '../lib/format';
import { Badge, Button } from './ui';

export function AirlineMark({ code }: { code: string }) {
  return <AirlineLogo code={code} />;
}

/** Base fare vs taxes & charges for a whole offer. */
export function fareSplit(breakdown: FareBreakdown[], total: number) {
  const base = breakdown.reduce((s, b) => s + b.fareCharge * b.count, 0);
  return { base, taxes: Math.round((total - base) * 100) / 100 };
}

export function FareTable({ breakdown, total, currency = 'NPR' }: { breakdown: FareBreakdown[]; total: number; currency?: string }) {
  const npr = (n: number) => money(n, currency);
  const rows: [string, keyof FareBreakdown][] = [
    ['Base fare', 'fareCharge'],
    ['Fuel surcharge', 'surcharge'],
    ['Discount', 'commission'],
    ['VAT (13%)', 'vat'],
    ['GST', 'gst'],
    ['Passenger service charge', 'psc'],
    ['eYatra service fee', 'serviceFee'],
  ];
  return (
    <div className="space-y-4 text-sm">
      {breakdown.map((b) => (
        <div key={b.paxType}>
          <p className="mb-1.5 flex items-center justify-between font-bold text-ink">
            <span>
              {b.paxType === 'ADULT' ? 'Adult' : 'Child'} × {b.count}
            </span>
            <span className="text-xs font-semibold text-ink-faint">per traveller</span>
          </p>
          <dl className="space-y-1 text-ink-soft">
            {rows
              .filter(([, k]) => Number(b[k]) !== 0)
              .map(([label, k]) => (
                <div key={k} className="flex justify-between gap-4">
                  <dt>{label}</dt>
                  <dd className={cx('tabular', k === 'commission' && 'text-emerald-700')}>{k === 'commission' ? `−${npr(Number(b[k]))}` : npr(Number(b[k]))}</dd>
                </div>
              ))}
            <div className="flex justify-between gap-4 border-t border-dashed border-line pt-1 font-semibold text-ink">
              <dt>Subtotal × {b.count}</dt>
              <dd className="tabular">{npr(b.totalPerPax * b.count)}</dd>
            </div>
          </dl>
        </div>
      ))}
      <div className="flex items-baseline justify-between border-t border-line pt-3 text-ink">
        <span className="font-bold">Total payable</span>
        <span className="text-xl font-extrabold tabular text-brand-800">{npr(total)}</span>
      </div>
    </div>
  );
}

export function FlightCard({ offer, selected, onSelect, paxCount }: { offer: PricedOffer; selected: boolean; onSelect: () => void; paxCount: number }) {
  const [open, setOpen] = useState(false);
  const npr = (n: number) => money(n, offer.currency);
  const duration = fmtDuration(offer.durationMinutes);
  const fewSeats = offer.seatsAvailable !== null && offer.seatsAvailable <= 5;
  const adult = offer.breakdown.find((b) => b.paxType === 'ADULT');
  const { base, taxes } = fareSplit(offer.breakdown, offer.totalAmount);

  return (
    <article className={cx('overflow-hidden rounded-[var(--radius-card)] border bg-white transition-all', selected ? 'border-brand-500 shadow-[var(--shadow-lift)] ring-2 ring-brand-500/30' : 'border-line hover:border-brand-200 hover:shadow-[var(--shadow-lift)]')}>
      <div className="grid gap-4 p-4 sm:grid-cols-[1fr_auto] sm:gap-6 sm:p-5">
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
            <AirlineLogo code={offer.airlineCode} />
            <div className="mr-auto min-w-0">
              <p className="font-bold text-ink">{offer.airlineName}</p>
              <p className="truncate text-xs text-ink-faint">
                {offer.flightNumber}
                {offer.aircraft ? ` · ${offer.aircraft}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {offer.fareType && <Badge tone="info">{offer.fareType}{offer.fareClass ? ` · ${offer.fareClass}` : ''}</Badge>}
              {offer.refundable === true && (
                <Badge tone="success">
                  <ShieldCheck className="h-3 w-3" /> Refundable
                </Badge>
              )}
              {offer.refundable === false && (
                <Badge tone="neutral">
                  <ShieldX className="h-3 w-3" /> Non-refundable
                </Badge>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3 sm:gap-5">
            <div>
              <p className="text-[26px] font-extrabold leading-none tabular text-ink sm:text-3xl">{offer.departureTime ?? '—'}</p>
              <p className="mt-1 text-sm font-bold text-ink-soft">{offer.origin}</p>
            </div>
            <div className="flex min-w-16 flex-1 flex-col items-center">
              <span className="text-xs font-semibold text-ink-soft">{duration ?? '—'}</span>
              <div className="relative my-1.5 flex w-full items-center">
                <span className="h-2 w-2 rounded-full border-2 border-brand-500 bg-white" />
                <span className="h-px flex-1 bg-gradient-to-r from-brand-300 via-line-strong to-brand-300" />
                <Plane className="mx-1 h-4 w-4 rotate-45 text-brand-600" aria-hidden />
                <span className="h-px flex-1 bg-gradient-to-r from-brand-300 via-line-strong to-brand-300" />
                <span className="h-2 w-2 rounded-full bg-brand-500" />
              </div>
              <span className="text-xs text-emerald-700">Non-stop</span>
            </div>
            <div className="text-right">
              <p className="text-[26px] font-extrabold leading-none tabular text-ink sm:text-3xl">{offer.arrivalTime ?? '—'}</p>
              <p className="mt-1 text-sm font-bold text-ink-soft">{offer.destination}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-faint">
            {offer.baggage && (
              <span className="flex items-center gap-1">
                <Luggage className="h-3.5 w-3.5" /> {offer.baggage} checked
              </span>
            )}
            {offer.seatsAvailable !== null && (
              <span className={cx('flex items-center gap-1', fewSeats && 'font-bold text-rhodo-600')}>
                <Armchair className="h-3.5 w-3.5" /> {fewSeats ? `Only ${offer.seatsAvailable} seats left` : `${offer.seatsAvailable} seats available`}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-line pt-4 sm:min-w-48 sm:flex-col sm:items-end sm:justify-center sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
          <div className="sm:text-right">
            {adult && paxCount > 1 && <p className="text-xs text-ink-faint">{npr(adult.totalPerPax)} / adult</p>}
            <p className="text-2xl font-extrabold tabular text-brand-800">{npr(offer.totalAmount)}</p>
            <p className="text-[11px] text-ink-faint">
              {paxCount > 1 ? `Total for ${paxCount} · ` : ''}incl. {npr(taxes)} taxes
            </p>
          </div>
          <Button onClick={onSelect} variant={selected ? 'primary' : 'accent'} aria-pressed={selected} className="min-w-28">
            {selected ? (
              <>
                <Check className="h-4 w-4" /> Selected
              </>
            ) : (
              'Select'
            )}
          </Button>
        </div>
      </div>

      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between border-t border-line bg-cloud px-5 py-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-50/50">
        <span>
          Fare details <span className="font-normal text-ink-faint">· Base {npr(base)} + taxes & charges {npr(taxes)}</span>
        </span>
        <ChevronDown className={cx('h-4 w-4 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="grid animate-fade-in gap-6 border-t border-line p-5 sm:grid-cols-2">
          <FareTable breakdown={offer.breakdown} total={offer.totalAmount} currency={offer.currency} />
          <div className="text-sm text-ink-soft">
            <p className="mb-2 font-bold text-ink">Fare rules</p>
            <ul className="space-y-2">
              {offer.conditions.map((c) => (
                <li key={c} className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> {c}
                </li>
              ))}
              <li className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> Fare re-confirmed with the airline before your seat is held.
              </li>
              <li className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> Cancellations handled by eYatra support under airline fare rules.
              </li>
            </ul>
          </div>
        </div>
      )}
    </article>
  );
}
