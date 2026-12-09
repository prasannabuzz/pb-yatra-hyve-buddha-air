import type { PricedOffer } from '@eyatra/shared';
import type { SearchParams } from './api';

/** Per-tab checkout state (selection only — prices are always re-derived server-side). */
const KEY = 'eyatra.checkout';

export interface CheckoutState {
  search: SearchParams;
  outbound: PricedOffer;
  inbound: PricedOffer | null;
  idempotencyKey: string;
}

export function saveCheckout(s: CheckoutState) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

export function loadCheckout(): CheckoutState | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as CheckoutState) : null;
  } catch {
    return null;
  }
}

export function clearCheckout() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function searchToQuery(p: SearchParams) {
  const q = new URLSearchParams({
    from: p.origin,
    to: p.destination,
    date: p.departureDate,
    trip: p.tripType === 'ROUND_TRIP' ? 'R' : 'O',
    nat: p.nationality,
    ad: String(p.adults),
    ch: String(p.children),
    inf: String(p.infants),
  });
  if (p.tripType === 'ROUND_TRIP' && p.returnDate) q.set('ret', p.returnDate);
  return q.toString();
}

export function queryToSearch(q: URLSearchParams): SearchParams | null {
  const origin = q.get('from');
  const destination = q.get('to');
  const departureDate = q.get('date');
  if (!origin || !destination || !departureDate) return null;
  const round = q.get('trip') === 'R';
  return {
    origin,
    destination,
    departureDate,
    returnDate: round ? q.get('ret') : null,
    tripType: round ? 'ROUND_TRIP' : 'ONE_WAY',
    nationality: q.get('nat') ?? 'NP',
    adults: Math.max(1, Number(q.get('ad') ?? 1)),
    children: Math.max(0, Number(q.get('ch') ?? 0)),
    infants: Math.max(0, Number(q.get('inf') ?? 0)),
  };
}
