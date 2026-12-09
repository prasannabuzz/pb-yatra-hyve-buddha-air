/**
 * DEMO DATA — design preview only (/preview/customer).
 *
 * An in-browser stand-in for the eYatra public API. It returns the same
 * response shapes as apps/api so the real pages render unchanged, but every
 * flight, fare, PNR and ticket number here is invented. State lives in
 * sessionStorage and is never sent anywhere.
 */
import type { Airport, BookingSummary, FareBreakdown, PricedOffer, ProviderCapabilities, SearchResponse } from '@eyatra/shared';
import { STATUS_LABELS, type BookingStatus } from '@eyatra/shared';
import { ApiError, type Meta, type SearchParams } from '../lib/api';
import { DESTINATIONS } from '../lib/destinations';
import { CUSTOMER_PREVIEW_BASE } from '../lib/mode';

export const DEMO_OTP = '246810';

const KEY = 'eyatra.demo.customer.v1';
const LATENCY = 450;

const CAPS: ProviderCapabilities = {
  roundTrip: true,
  infants: false,
  holds: true,
  fareRevalidation: 'research',
  cancellation: false,
  refund: false,
  invoiceDownload: true,
  flightStatus: true,
  transactionLookup: true,
};

const AIRPORTS: Airport[] = Object.values(DESTINATIONS).map((d) => ({ code: d.code, name: d.city, city: d.city, country: 'Nepal' }));

/** One-way adult (Nepali) base fare in NPR and block time in minutes, from Kathmandu. */
const FROM_KTM: Record<string, [fare: number, minutes: number]> = {
  PKR: [3650, 25],
  BWA: [4300, 35],
  BIR: [5150, 40],
  BDP: [6300, 50],
  KEP: [6900, 55],
  DHI: [8800, 75],
  BHR: [2950, 20],
  JKR: [3400, 25],
  SIF: [2900, 20],
  TMI: [4800, 35],
  SKH: [7600, 60],
  RJB: [4500, 30],
};

/* ------------------------------------------------------------- utilities */

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function rng(seed: string) {
  let x = hash(seed) || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}
const round2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const code = (len: number, alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') => Array.from({ length: len }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
const nepalNow = () => new Date(Date.now() + 5.75 * 3600_000);
const nepalToday = () => nepalNow().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

function routeInfo(o: string, d: string): [number, number] {
  if (o === 'KTM' && FROM_KTM[d]) return FROM_KTM[d];
  if (d === 'KTM' && FROM_KTM[o]) return FROM_KTM[o];
  const a = FROM_KTM[o] ?? [4000, 35];
  const b = FROM_KTM[d] ?? [4000, 35];
  return [Math.round((Math.abs(a[0] - b[0]) + 3200) / 50) * 50, Math.max(25, Math.abs(a[1] - b[1]) + 20)];
}

/* --------------------------------------------------------------- storage */

interface DemoBooking extends BookingSummary {
  ticketAt?: number;
}
interface DemoState {
  offers: Record<string, PricedOffer>;
  bookings: Record<string, DemoBooking>;
  recent: string[];
  user: { id: string; email: string; fullName: string; phone?: string | null } | null;
}

function seedBookings(): Record<string, DemoBooking> {
  const today = nepalToday();
  const mk = (reference: string, status: BookingStatus, o: string, d: string, date: string, time: string, pax: [string, string, string][], pnr: string | null, ticketed: boolean): DemoBooking => {
    const [fare, mins] = routeInfo(o, d);
    const fb = breakdownFor(fare, 'NP', pax.length, 0);
    const [h, m] = time.split(':').map(Number);
    const segId = `${reference}-S1`;
    return {
      reference,
      status,
      statusLabel: STATUS_LABELS[status],
      tripType: 'ONE_WAY',
      pnr,
      totalAmount: fb.reduce((s, b) => s + b.totalPerPax * b.count, 0),
      currency: 'NPR',
      holdExpiresAt: status === 'RESERVED' ? new Date(Date.now() + 18 * 60_000).toISOString() : null,
      createdAt: new Date(Date.now() - 3 * 86400_000).toISOString(),
      segments: [{ id: segId, direction: 'OUTBOUND', airlineName: 'Buddha Air', flightNumber: 'U4 601', origin: o, destination: d, departureDate: date, departureTime: time, arrivalTime: hhmm(h * 60 + m + mins), fareClass: 'Y' }],
      passengers: pax.map(([title, firstName, lastName], i) => ({
        id: `${reference}-P${i}`,
        paxType: 'ADULT',
        title,
        firstName,
        lastName,
        gender: title === 'Mr' ? 'MALE' : 'FEMALE',
        nationality: 'NP',
        tickets: ticketed ? [{ segmentId: segId, ticketNumber: `1092${String(4418231 + i * 17).padStart(9, '0')}`, status: 'ISSUED' }] : [],
      })),
      contact: { name: `${pax[0][1]} ${pax[0][2]}`, email: 'demo@eyatra.test', phone: '9800000001' },
      payments: ticketed
        ? [{ id: `${reference}-PAY`, gateway: 'esewa', status: 'SUCCESS', currency: 'NPR', amount: fb.reduce((s, b) => s + b.totalPerPax * b.count, 0), reference: `DEMO-${reference}`, createdAt: new Date(Date.now() - 3 * 86400_000).toISOString(), verifiedAt: new Date(Date.now() - 3 * 86400_000 + 60_000).toISOString() }]
        : [],
      fareBreakdown: fb,
      cancellation: null,
      refund: null,
      capabilities: CAPS,
      ticketEmailSent: ticketed,
    };
  };
  return {
    EYDEMO01: mk('EYDEMO01', 'TICKETED', 'KTM', 'PKR', addDays(today, 6), '07:15', [['Ms', 'Aasha', 'Gurung'], ['Mr', 'Bikash', 'Gurung']], 'K7Q2XP', true),
    EYDEMO02: mk('EYDEMO02', 'RESERVED', 'KTM', 'BWA', addDays(today, 12), '11:40', [['Mr', 'Suman', 'Shrestha']], 'M3HT9A', false),
  };
}

function load(): DemoState {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch {
    /* ignore */
  }
  const s: DemoState = { offers: {}, bookings: seedBookings(), recent: ['EYDEMO01', 'EYDEMO02'], user: null };
  save(s);
  return s;
}
function save(s: DemoState) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export function resetCustomerDemo() {
  sessionStorage.removeItem(KEY);
}

/* ----------------------------------------------------------------- fares */

function breakdownFor(baseAdult: number, nationality: string, adults: number, children: number): FareBreakdown[] {
  const foreign = nationality !== 'NP' && nationality !== 'IN';
  const mk = (paxType: 'ADULT' | 'CHILD', count: number): FareBreakdown => {
    const fareCharge = round2(baseAdult * (foreign ? 2.6 : 1) * (paxType === 'CHILD' ? 0.67 : 1));
    const surcharge = round2(foreign ? 1650 : 950);
    const commission = paxType === 'ADULT' ? 125 : 85;
    const vat = round2((fareCharge + surcharge - commission) * 0.13);
    const psc = 200;
    const netFare = round2(fareCharge + surcharge - commission + vat + psc);
    const serviceFee = 150;
    return { paxType, count, fareCharge, surcharge, commission, vat, gst: 0, psc, netFare, serviceFee, totalPerPax: round2(netFare + serviceFee) };
  };
  return [mk('ADULT', adults), ...(children ? [mk('CHILD', children)] : [])];
}

function offersFor(p: SearchParams, origin: string, destination: string, date: string, direction: 'OUTBOUND' | 'INBOUND'): PricedOffer[] {
  const [fare, mins] = routeInfo(origin, destination);
  const r = rng(`${origin}${destination}${date}`);
  const count = 3 + Math.floor(r() * 5);
  const pax = p.adults + p.children;
  const starts = [6 * 60 + 30, 7 * 60 + 15, 8 * 60 + 40, 10 * 60 + 5, 11 * 60 + 40, 13 * 60 + 20, 14 * 60 + 50, 16 * 60 + 15];
  const classes = [
    { cls: 'Y', mult: 1.0, refundable: true, name: 'Flexi' },
    { cls: 'M', mult: 0.92, refundable: true, name: 'Saver' },
    { cls: 'O', mult: 0.85, refundable: false, name: 'Promo' },
    { cls: 'S', mult: 1.12, refundable: true, name: 'Business' },
  ];
  const isToday = date === nepalToday();
  const nowMin = nepalNow().getUTCHours() * 60 + nepalNow().getUTCMinutes();
  const out: PricedOffer[] = [];
  const used = [...starts].sort(() => r() - 0.5).slice(0, count).sort((a, b) => a - b);
  used.forEach((start, i) => {
    if (isToday && start < nowMin + 90) return;
    const c = classes[Math.floor(r() * 3)];
    const seats = Math.floor(r() * 14);
    if (seats < pax) return;
    const aircraft = r() > 0.35 ? 'ATR 72-500' : 'ATR 42-320';
    const dur = mins + (aircraft === 'ATR 42-320' ? 5 : 0);
    const bd = breakdownFor(Math.round((fare * c.mult * (0.95 + r() * 0.18)) / 10) * 10, p.nationality, p.adults, p.children);
    const total = round2(bd.reduce((s, b) => s + b.totalPerPax * b.count, 0));
    const offerId = `DEMO-${direction[0]}-${origin}${destination}-${date}-${i}-${c.cls}`;
    out.push({
      offerId,
      provider: 'buddha-air',
      airlineCode: 'U4',
      airlineName: 'Buddha Air',
      flightNumber: `U4 ${600 + ((hash(origin + destination) % 90) + i * 2)}`,
      origin,
      destination,
      departureDate: date,
      departureTime: hhmm(start),
      arrivalTime: hhmm(start + dur),
      durationMinutes: dur,
      aircraft,
      fareClass: c.cls,
      fareType: c.name,
      seatsAvailable: seats,
      refundable: c.refundable,
      baggage: '20 kg',
      currency: 'NPR',
      direction,
      breakdown: bd,
      totalAmount: total,
      conditions: ['Free baggage 20 kg', 'Hand baggage 5 kg', c.refundable ? 'Refundable with cancellation charge as per airline rules' : 'Non-refundable fare', 'Report 1 hour before departure'],
      expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
    });
  });
  return out;
}

/* --------------------------------------------------------------- booking */

function refreshTimeline(b: DemoBooking) {
  if (b.status === 'PAYMENT_SUCCESS' && b.ticketAt && Date.now() > b.ticketAt - 3000) setStatus(b, 'TICKET_ISSUANCE_PENDING');
  if (b.status === 'TICKET_ISSUANCE_PENDING' && b.ticketAt && Date.now() > b.ticketAt) {
    setStatus(b, 'TICKETED');
    b.ticketEmailSent = true;
    b.passengers.forEach((p, i) => {
      p.tickets = b.segments.map((s, j) => ({ segmentId: s.id, ticketNumber: `1092${String(Math.floor(Math.random() * 1e9) + i * 7 + j).padStart(9, '0')}`, status: 'ISSUED' }));
    });
  }
  if (['RESERVED', 'PAYMENT_FAILED'].includes(b.status) && b.holdExpiresAt && Date.parse(b.holdExpiresAt) < Date.now()) setStatus(b, 'EXPIRED');
}

function setStatus(b: DemoBooking, s: BookingStatus) {
  b.status = s;
  b.statusLabel = STATUS_LABELS[s];
}

function getBooking(st: DemoState, ref: string) {
  const b = st.bookings[ref.toUpperCase()];
  if (!b) throw new ApiError(404, 'NOT_FOUND', 'Booking not found');
  refreshTimeline(b);
  return b;
}

/* ---------------------------------------------------------------- router */

type Handler = (st: DemoState, m: RegExpMatchArray, body: any) => unknown;

const routes: [string, RegExp, Handler][] = [
  [
    'GET',
    /^\/meta$/,
    (): Meta => ({
      airlines: [{ code: 'buddha-air', airlineCode: 'U4', name: 'Buddha Air', configured: true, environment: 'demo', capabilities: CAPS }],
      paymentMethods: [
        { code: 'esewa', name: 'eSewa', environment: 'demo', currencies: ['NPR'] },
        { code: 'khalti', name: 'Khalti', environment: 'demo', currencies: ['NPR'] },
        { code: 'connectips', name: 'ConnectIPS', environment: 'demo', currencies: ['NPR'] },
        { code: 'stripe', name: 'Stripe', environment: 'demo', currencies: ['USD'] },
        { code: 'paypal', name: 'PayPal', environment: 'demo', currencies: ['USD'] },
        { code: 'bankcard', name: 'Bank Card', environment: 'demo', currencies: ['USD'], networks: ['visa', 'mastercard'] },
      ],
      nonProduction: true,
    }),
  ],
  ['GET', /^\/airports$/, () => ({ airports: AIRPORTS })],
  [
    'POST',
    /^\/flights\/search$/,
    (st, _m, p: SearchParams): SearchResponse => {
      if (!p.origin || !p.destination || p.origin === p.destination) throw new ApiError(400, 'VALIDATION_ERROR', 'Choose two different airports');
      const outbound = offersFor(p, p.origin, p.destination, p.departureDate, 'OUTBOUND');
      const inbound = p.tripType === 'ROUND_TRIP' && p.returnDate ? offersFor(p, p.destination, p.origin, p.returnDate, 'INBOUND') : [];
      for (const o of [...outbound, ...inbound]) st.offers[o.offerId] = o;
      return { searchId: `DEMO-${Date.now()}`, tripType: p.tripType, outbound, inbound, warnings: [], providerErrors: [] };
    },
  ],
  [
    'GET',
    /^\/flights\/status\/(\w+)\/(\w+)$/,
    (_st, m) => {
      const r = rng(`${m[1]}${m[2]}${nepalToday()}status`);
      const flights = [0, 1, 2, 3].map((i) => {
        const t = 6 * 60 + 30 + i * 150 + Math.floor(r() * 30);
        const delayed = r() > 0.72;
        return {
          flightNumber: `U4 ${600 + i * 2 + (hash(m[1] + m[2]) % 50)}`,
          status: delayed ? 'Delayed' : i === 0 ? 'Departed' : 'On time',
          scheduledDeparture: hhmm(t),
          estimatedDeparture: hhmm(t + (delayed ? 25 : 0)),
          remarks: delayed ? 'Weather at destination' : null,
        };
      });
      return { results: [{ airline: 'Buddha Air', flights }] };
    },
  ],
  [
    'POST',
    /^\/bookings$/,
    (st, _m, body) => {
      const out = st.offers[body.outboundOfferId];
      const inb = body.inboundOfferId ? st.offers[body.inboundOfferId] : null;
      if (!out || Date.parse(out.expiresAt) < Date.now()) throw new ApiError(409, 'OFFER_EXPIRED', 'This fare has expired. Please search again for current prices.');
      const reference = `EY${code(6)}`;
      const offers = [out, inb].filter(Boolean) as PricedOffer[];
      const segments = offers.map((o, i) => ({ id: `${reference}-S${i}`, direction: o.direction, airlineName: o.airlineName, flightNumber: o.flightNumber, origin: o.origin, destination: o.destination, departureDate: o.departureDate, departureTime: o.departureTime, arrivalTime: o.arrivalTime, fareClass: o.fareClass }));
      const fb = new Map<string, FareBreakdown>();
      for (const o of offers)
        for (const b of o.breakdown) {
          const x = fb.get(b.paxType);
          if (!x) fb.set(b.paxType, { ...b });
          else for (const k of ['fareCharge', 'surcharge', 'commission', 'vat', 'gst', 'psc', 'netFare', 'serviceFee', 'totalPerPax'] as const) x[k] = round2(x[k] + b[k]);
        }
      const b: DemoBooking = {
        reference,
        status: 'RESERVED',
        statusLabel: STATUS_LABELS.RESERVED,
        tripType: inb ? 'ROUND_TRIP' : 'ONE_WAY',
        pnr: code(6),
        totalAmount: round2(offers.reduce((s, o) => s + o.totalAmount, 0)),
        currency: 'NPR',
        holdExpiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
        createdAt: new Date().toISOString(),
        segments,
        passengers: body.passengers.map((p: any, i: number) => ({ id: `${reference}-P${i}`, paxType: p.paxType, title: p.title, firstName: p.firstName, lastName: p.lastName, gender: p.gender, nationality: p.nationality, tickets: [] })),
        contact: body.contact,
        payments: [],
        fareBreakdown: [...fb.values()],
        cancellation: null,
        refund: null,
        capabilities: CAPS,
        ticketEmailSent: false,
      };
      st.bookings[reference] = b;
      st.recent = [reference, ...st.recent.filter((r) => r !== reference)].slice(0, 10);
      return { booking: b, reservationError: null };
    },
  ],
  [
    'POST',
    /^\/bookings\/lookup$/,
    (st, _m, body) => {
      const q = String(body.reference ?? '').trim().toUpperCase();
      const b = Object.values(st.bookings).find((x) => (x.reference === q || x.pnr === q) && x.contact.email.toLowerCase() === String(body.email ?? '').trim().toLowerCase());
      if (!b) throw new ApiError(404, 'NOT_FOUND', 'No booking matches that reference and email. Demo hint: try EYDEMO01 or PNR K7Q2XP with demo@eyatra.test');
      st.recent = [b.reference, ...st.recent.filter((r) => r !== b.reference)];
      return { booking: getBooking(st, b.reference) };
    },
  ],
  ['GET', /^\/bookings\/(\w+)$/, (st, m) => ({ booking: getBooking(st, m[1]) })],
  [
    'POST',
    /^\/bookings\/(\w+)\/reserve$/,
    (st, m) => {
      const b = getBooking(st, m[1]);
      setStatus(b, 'RESERVED');
      b.holdExpiresAt = new Date(Date.now() + 20 * 60_000).toISOString();
      b.pnr ??= code(6);
      return { booking: b };
    },
  ],
  [
    'POST',
    /^\/bookings\/(\w+)\/payments$/,
    (st, m, body) => {
      const b = getBooking(st, m[1]);
      if (!['RESERVED', 'PAYMENT_FAILED', 'PAYMENT_PENDING'].includes(b.status)) throw new ApiError(409, 'INVALID_STATE_TRANSITION', 'This booking cannot be paid now');
      const id = `${b.reference}-PAY${b.payments.length + 1}`;
      b.payments.unshift({ id, gateway: body.gateway, status: 'PENDING', currency: 'NPR', amount: b.totalAmount, reference: `DEMO-${code(8)}`, createdAt: new Date().toISOString(), verifiedAt: null });
      setStatus(b, 'PAYMENT_PENDING');
      return { paymentId: id, initiation: { kind: 'redirect', url: `${CUSTOMER_PREVIEW_BASE}/pay/${b.reference}?gateway=${encodeURIComponent(body.gateway)}` } };
    },
  ],
  [
    'POST',
    /^\/demo\/payments\/(\w+)\/complete$/,
    (st, m, body: { outcome: 'success' | 'failed' }) => {
      const b = getBooking(st, m[1]);
      const p = b.payments.find((x) => x.status === 'PENDING');
      if (!p) throw new ApiError(409, 'CONFLICT', 'No pending payment');
      if (body.outcome === 'success') {
        p.status = 'SUCCESS';
        p.verifiedAt = new Date().toISOString();
        setStatus(b, 'PAYMENT_SUCCESS');
        b.holdExpiresAt = null;
        b.ticketAt = Date.now() + 7000;
      } else {
        p.status = 'FAILED';
        setStatus(b, 'PAYMENT_FAILED');
      }
      return { booking: b };
    },
  ],
  ['POST', /^\/bookings\/(\w+)\/payments\/verify$/, (st, m) => ({ booking: getBooking(st, m[1]) })],
  [
    'POST',
    /^\/bookings\/(\w+)\/cancel$/,
    (st, m, body) => {
      const b = getBooking(st, m[1]);
      if (b.status === 'TICKETED') {
        setStatus(b, 'CANCELLATION_REQUESTED');
        b.cancellation = { status: 'REQUESTED', reason: body.reason || null, createdAt: new Date().toISOString() };
      } else {
        setStatus(b, 'CANCELLED');
        b.holdExpiresAt = null;
      }
      return { booking: b };
    },
  ],
  ['GET', /^\/me\/recent-bookings$/, (st) => ({ bookings: st.recent.map((r) => st.bookings[r]).filter(Boolean).map((b) => (refreshTimeline(b), b)) })],
  ['GET', /^\/me\/bookings$/, (st) => ({ bookings: Object.values(st.bookings).filter((b) => b.contact.email === st.user?.email || b.reference.startsWith('EYDEMO')) })],
  ['GET', /^\/auth\/me$/, (st) => ({ user: st.user })],
  // Password reset: no email is sent in the preview; the code is always 246810.
  ['POST', /^\/auth\/password\/forgot$/, () => ({ ok: true, expiresInMinutes: 15 })],
  [
    'POST',
    /^\/auth\/password\/(verify|reset)$/,
    (_st, m, body) => {
      if (String(body.code ?? '') !== DEMO_OTP) throw new ApiError(400, 'VALIDATION_ERROR', `That code is incorrect or has expired. Demo code: ${DEMO_OTP}`);
      if (m[1] === 'reset' && String(body.password ?? '').length < 10) throw new ApiError(400, 'VALIDATION_ERROR', 'Password must be at least 10 characters');
      return { ok: true };
    },
  ],
  [
    'POST',
    /^\/auth\/login$/,
    (st, _m, body) => {
      if (!body.email || !body.password) throw new ApiError(400, 'VALIDATION_ERROR', 'Enter your email and password');
      st.user = { id: 'demo-user', email: body.email, fullName: body.email === 'demo@eyatra.test' ? 'Aasha Gurung' : body.email.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase()), phone: '9800000001' };
      return { user: { fullName: st.user.fullName } };
    },
  ],
  [
    'POST',
    /^\/auth\/register$/,
    (st, _m, body) => {
      if (!body.email || String(body.password ?? '').length < 10) throw new ApiError(400, 'VALIDATION_ERROR', 'Password must be at least 10 characters');
      st.user = { id: 'demo-user', email: body.email, fullName: body.fullName, phone: body.phone ?? null };
      return { user: { fullName: body.fullName } };
    },
  ],
  [
    'POST',
    /^\/auth\/logout$/,
    (st) => {
      st.user = null;
      return {};
    },
  ],
];

export async function handleDemoRequest<T>(method: string, url: string, body?: unknown): Promise<T> {
  await sleep(url.startsWith('/flights/search') ? LATENCY * 2 : LATENCY / 3);
  const path = url.split('?')[0];
  const st = load();
  for (const [m, re, h] of routes) {
    const match = method === m ? path.match(re) : null;
    if (match) {
      try {
        const out = h(st, match, body);
        return clone(out) as T;
      } finally {
        save(st);
      }
    }
  }
  throw new ApiError(404, 'NOT_FOUND', `Demo API has no handler for ${method} ${path}`);
}

/** Used by the demo payment page (preview only). */
export const completeDemoPayment = (ref: string, outcome: 'success' | 'failed') => handleDemoRequest<{ booking: BookingSummary }>('POST', `/demo/payments/${ref}/complete`, { outcome });
