/**
 * DEMO DATA — design preview only (/preview/admin).
 *
 * Generates a realistic-looking but entirely invented operations dataset and
 * answers the admin API's routes with the same response shapes (including
 * /customers and /reports). Nothing here talks to
 * eYatra, Buddha Air or any payment provider. Actions only change this
 * in-memory copy and are reset on reload.
 */
import { STATUS_LABELS, type BookingStatus, type BookingSummary, type FareBreakdown } from '@eyatra/shared';
import { ApiError } from '../api';

/* ------------------------------------------------------------- utilities */

let seed = 20261129;
const rand = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return ((seed >>> 0) % 1_000_000) / 1_000_000;
};
const pick = <T>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
const weighted = <T>(pairs: [T, number][]) => {
  const t = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * t;
  for (const [v, w] of pairs) if ((r -= w) <= 0) return v;
  return pairs[0][0];
};
const code = (n: number, a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') => Array.from({ length: n }, () => a[Math.floor(rand() * a.length)]).join('');
const r2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');
const NPT = 5.75 * 3600_000;
const nptDay = (ms: number) => new Date(ms + NPT).toISOString().slice(0, 10);
const uuid = () => `${code(8, '0123456789abcdef')}-${code(4, '0123456789abcdef')}-4${code(3, '0123456789abcdef')}-a${code(3, '0123456789abcdef')}-${code(12, '0123456789abcdef')}`;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const NOW = Date.now();
const DAY = 86400_000;

/* ----------------------------------------------------------- reference */

const ROUTES: [string, string, number, number][] = [
  ['KTM', 'PKR', 3650, 25],
  ['KTM', 'BWA', 4300, 35],
  ['KTM', 'BIR', 5150, 40],
  ['KTM', 'BHR', 2950, 20],
  ['KTM', 'KEP', 6900, 55],
  ['KTM', 'BDP', 6300, 50],
  ['KTM', 'DHI', 8800, 75],
  ['KTM', 'TMI', 4800, 35],
  ['KTM', 'JKR', 3400, 25],
  ['PKR', 'BWA', 3300, 25],
];
const ROUTE_WEIGHT = [30, 14, 13, 9, 8, 7, 6, 5, 5, 3];
const FIRST = ['Aasha', 'Bikash', 'Sita', 'Ramesh', 'Anita', 'Suman', 'Pooja', 'Rajan', 'Nisha', 'Prakash', 'Sarita', 'Dipesh', 'Kabita', 'Sanjay', 'Mina', 'Arjun', 'Sunita', 'Kiran', 'Laxmi', 'Hari', 'Bina', 'Sagar', 'Rita', 'Nabin', 'Gita', 'Rohan', 'Sabina', 'Manoj', 'Asmita', 'Bishnu'];
const LAST = ['Gurung', 'Shrestha', 'Thapa', 'Sharma', 'Adhikari', 'Rai', 'Tamang', 'Karki', 'Maharjan', 'Magar', 'Poudel', 'Bhandari', 'Limbu', 'Joshi', 'KC', 'Bajracharya', 'Pandey', 'Sherpa', 'Khadka', 'Basnet'];
const GATEWAYS: [string, number][] = [
  ['esewa', 50],
  ['khalti', 35],
  ['connectips', 15],
];

/* -------------------------------------------------------------- dataset */

interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  registered: boolean;
  createdAt: string;
  city: string;
}

interface PaymentRec {
  id: string;
  bookingId: string;
  gateway: string;
  merchantReference: string;
  gatewayReference: string | null;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
  amount: number;
  verifiedAmount: number | null;
  failureReason: string | null;
  createdAt: string;
  verifiedAt: string | null;
}

interface Rec {
  id: string;
  reference: string;
  status: BookingStatus;
  pnr: string | null;
  customer: Customer;
  adults: number;
  children: number;
  tripType: 'ONE_WAY' | 'ROUND_TRIP';
  route: (typeof ROUTES)[number];
  segments: { id: string; direction: 'OUTBOUND' | 'INBOUND'; flightNumber: string; origin: string; destination: string; departureDate: string; departureTime: string; arrivalTime: string; fareClass: string }[];
  fare: FareBreakdown[];
  totalAmount: number;
  netFareTotal: number;
  serviceFeeTotal: number;
  createdAt: string;
  holdExpiresAt: string | null;
  passengers: { id: string; paxType: 'ADULT' | 'CHILD'; title: string; firstName: string; lastName: string; gender: string; nationality: string }[];
  payments: PaymentRec[];
  tickets: { passengerId: string; segmentId: string; ticketNumber: string; status: string }[];
  ticketedAt: string | null;
  lastError: string | null;
  cancellation: { id: string; status: string; reason: string | null; resolutionNote: string | null; createdAt: string } | null;
  refund: { id: string; status: 'PENDING' | 'PROCESSED'; amount: number; reason: string; gatewayReference: string | null; createdAt: string } | null;
}

function fareFor(base: number, adults: number, children: number): FareBreakdown[] {
  const mk = (paxType: 'ADULT' | 'CHILD', count: number): FareBreakdown => {
    const fareCharge = r2(base * (paxType === 'CHILD' ? 0.67 : 1));
    const surcharge = 950;
    const commission = paxType === 'ADULT' ? 125 : 85;
    const vat = r2((fareCharge + surcharge - commission) * 0.13);
    const psc = 200;
    const netFare = r2(fareCharge + surcharge - commission + vat + psc);
    return { paxType, count, fareCharge, surcharge, commission, vat, gst: 0, psc, netFare, serviceFee: 150, totalPerPax: r2(netFare + 150) };
  };
  return [mk('ADULT', adults), ...(children ? [mk('CHILD', children)] : [])];
}

const customers: Customer[] = Array.from({ length: 140 }, (_, i) => {
  const f = pick(FIRST);
  const l = pick(LAST);
  return {
    id: `CUS-${String(1001 + i)}`,
    name: `${f} ${l}`,
    email: `${f}.${l}${i % 7 === 0 ? i : ''}`.toLowerCase().replace(/\s/g, '') + '@example.com',
    phone: `98${Math.floor(10000000 + rand() * 89999999)}`,
    registered: rand() > 0.35,
    createdAt: new Date(NOW - (40 + rand() * 300) * DAY).toISOString(),
    city: pick(['Kathmandu', 'Lalitpur', 'Pokhara', 'Biratnagar', 'Butwal', 'Chitwan', 'Dharan', 'Nepalgunj']),
  };
});

function statusFor(ageDays: number): BookingStatus {
  if (ageDays < 0.45)
    return weighted<BookingStatus>([
      ['RESERVED', 18],
      ['PAYMENT_PENDING', 10],
      ['TICKET_ISSUANCE_PENDING', 4],
      ['PASSENGER_DETAILS_SUBMITTED', 3],
      ['RESERVATION_PENDING', 3],
      ['TICKETED', 50],
      ['PAYMENT_FAILED', 6],
      ['TICKETING_FAILED', 2],
    ]);
  return weighted<BookingStatus>([
    ['TICKETED', 66],
    ['EXPIRED', 9],
    ['CANCELLED', 5],
    ['FAILED', 3],
    ['TICKETING_FAILED', 1.5],
    ['CANCELLATION_REQUESTED', 2],
    ['REFUND_PENDING', 2],
    ['REFUNDED', 3.5],
    ['PAYMENT_FAILED', 1],
  ]);
}

function makeBooking(createdMs: number): Rec {
  const id = uuid();
  const reference = `EY${code(6)}`;
  const route = weighted(ROUTES.map((r, i) => [r, ROUTE_WEIGHT[i]] as [(typeof ROUTES)[number], number]));
  const reverse = rand() < 0.4;
  const [o, dest] = reverse ? [route[1], route[0]] : [route[0], route[1]];
  const customer = customers[Math.floor(Math.pow(rand(), 1.6) * customers.length)];
  const adults = weighted([
    [1, 55],
    [2, 30],
    [3, 9],
    [4, 6],
  ]);
  const children = rand() < 0.15 ? 1 : 0;
  const tripType = rand() < 0.22 ? 'ROUND_TRIP' : 'ONE_WAY';
  const ageDays = (NOW - createdMs) / DAY;
  const status = statusFor(ageDays);
  const depMs = createdMs + (1 + Math.floor(rand() * 20)) * DAY;
  const depMin = pick([390, 435, 520, 605, 700, 800, 890, 975]);
  const mk = (dir: 'OUTBOUND' | 'INBOUND', from: string, to: string, ms: number, min: number, i: number) => ({
    id: `${id}-S${i}`,
    direction: dir,
    flightNumber: `U4 ${600 + Math.floor(rand() * 60) * 2 + (dir === 'INBOUND' ? 1 : 0)}`,
    origin: from,
    destination: to,
    departureDate: nptDay(ms),
    departureTime: `${pad(Math.floor(min / 60))}:${pad(min % 60)}`,
    arrivalTime: `${pad(Math.floor((min + route[3]) / 60))}:${pad((min + route[3]) % 60)}`,
    fareClass: pick(['Y', 'M', 'O']),
  });
  const segments = [mk('OUTBOUND', o, dest, depMs, depMin, 0), ...(tripType === 'ROUND_TRIP' ? [mk('INBOUND', dest, o, depMs + (2 + Math.floor(rand() * 5)) * DAY, pick([610, 820, 940]), 1)] : [])];
  const base = Math.round((route[2] * (0.9 + rand() * 0.25)) / 10) * 10;
  const one = fareFor(base, adults, children);
  const fare = tripType === 'ROUND_TRIP' ? one.map((b) => ({ ...b, fareCharge: b.fareCharge * 2, surcharge: b.surcharge * 2, commission: b.commission * 2, vat: r2(b.vat * 2), psc: b.psc * 2, netFare: r2(b.netFare * 2), serviceFee: b.serviceFee * 2, totalPerPax: r2(b.totalPerPax * 2) })) : one;
  const totalAmount = r2(fare.reduce((s, b) => s + b.totalPerPax * b.count, 0));
  const netFareTotal = r2(fare.reduce((s, b) => s + b.netFare * b.count, 0));
  const passengers = [
    ...Array.from({ length: adults }, (_, i) => {
      const first = i === 0 ? customer.name.split(' ')[0] : pick(FIRST);
      const female = /a$|i$|ta$/.test(first);
      return { id: `${id}-P${i}`, paxType: 'ADULT' as const, title: female ? pick(['Ms', 'Mrs']) : 'Mr', firstName: first, lastName: customer.name.split(' ')[1], gender: female ? 'FEMALE' : 'MALE', nationality: 'NP' };
    }),
    ...Array.from({ length: children }, (_, i) => ({ id: `${id}-C${i}`, paxType: 'CHILD' as const, title: 'Mstr', firstName: pick(FIRST), lastName: customer.name.split(' ')[1], gender: 'MALE', nationality: 'NP' })),
  ];
  const paidStatuses: BookingStatus[] = ['PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING', 'TICKETED', 'TICKETING_FAILED', 'CANCELLATION_REQUESTED', 'REFUND_PENDING', 'REFUNDED'];
  const created = new Date(createdMs).toISOString();
  const payments: PaymentRec[] = [];
  const gw = weighted(GATEWAYS);
  if (status === 'PAYMENT_FAILED' || (paidStatuses.includes(status) && rand() < 0.08)) {
    payments.push({ id: uuid(), bookingId: id, gateway: weighted(GATEWAYS), merchantReference: `EYP-${code(10)}`, gatewayReference: null, status: 'FAILED', amount: totalAmount, verifiedAmount: null, failureReason: pick(['User cancelled at gateway', 'Insufficient wallet balance', 'Gateway verification failed']), createdAt: new Date(createdMs + 3 * 60_000).toISOString(), verifiedAt: null });
  }
  if (paidStatuses.includes(status)) {
    const at = createdMs + 6 * 60_000 + rand() * 6 * 60_000;
    payments.push({ id: uuid(), bookingId: id, gateway: gw, merchantReference: `EYP-${code(10)}`, gatewayReference: `${gw.toUpperCase().slice(0, 3)}${code(9, '0123456789')}`, status: status === 'REFUNDED' ? 'REFUNDED' : 'SUCCESS', amount: totalAmount, verifiedAmount: totalAmount, failureReason: null, createdAt: new Date(at).toISOString(), verifiedAt: new Date(at + 20_000).toISOString() });
  }
  if (status === 'PAYMENT_PENDING') payments.push({ id: uuid(), bookingId: id, gateway: gw, merchantReference: `EYP-${code(10)}`, gatewayReference: null, status: 'PENDING', amount: totalAmount, verifiedAmount: null, failureReason: null, createdAt: new Date(NOW - rand() * 8 * 60_000).toISOString(), verifiedAt: null });

  const issued = ['TICKETED', 'CANCELLATION_REQUESTED'].includes(status) || (status === 'REFUNDED' && rand() < 0.6) || status === 'REFUND_PENDING';
  const tickets = issued ? passengers.flatMap((p) => segments.map((s) => ({ passengerId: p.id, segmentId: s.id, ticketNumber: `109${code(10, '0123456789')}`, status: ['TICKETED', 'CANCELLATION_REQUESTED'].includes(status) ? 'ISSUED' : 'VOID' }))) : [];
  const hasPnr = !['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'FAILED'].includes(status);
  return {
    id,
    reference,
    status,
    pnr: hasPnr ? code(6) : null,
    customer,
    adults,
    children,
    tripType,
    route,
    segments,
    fare,
    totalAmount,
    netFareTotal,
    serviceFeeTotal: r2(totalAmount - netFareTotal),
    createdAt: created,
    holdExpiresAt: ['RESERVED', 'PAYMENT_PENDING', 'PAYMENT_FAILED'].includes(status) ? new Date(Math.max(NOW + 2 * 60_000, createdMs + 20 * 60_000) + rand() * 15 * 60_000).toISOString() : status === 'EXPIRED' ? new Date(createdMs + 20 * 60_000).toISOString() : null,
    passengers,
    payments,
    tickets,
    ticketedAt: issued ? new Date(createdMs + 14 * 60_000).toISOString() : null,
    lastError: status === 'TICKETING_FAILED' ? 'issue_ticket: TIMEOUT after 30000ms — transaction lookup returned no ticket' : status === 'FAILED' ? 'hold: Seat not available (fare class closed)' : null,
    cancellation: ['CANCELLATION_REQUESTED', 'REFUND_PENDING', 'REFUNDED', 'CANCELLED'].includes(status) && issued ? { id: uuid(), status: status === 'CANCELLATION_REQUESTED' ? 'REQUESTED' : 'APPROVED', reason: pick(['Change of travel plans', 'Medical reason', 'Flight rescheduled by airline', 'Booked wrong date']), resolutionNote: status === 'CANCELLATION_REQUESTED' ? null : 'Cancelled with Buddha Air reservations desk; 10% cancellation charge applied', createdAt: new Date(createdMs + 2 * DAY).toISOString() } : null,
    refund: ['REFUND_PENDING', 'REFUNDED'].includes(status) ? { id: uuid(), status: status === 'REFUNDED' ? 'PROCESSED' : 'PENDING', amount: r2(totalAmount * 0.9), reason: issued ? 'Customer cancellation' : 'Ticketing failed — full refund', gatewayReference: status === 'REFUNDED' ? `RF${code(8, '0123456789')}` : null, createdAt: new Date(createdMs + 2.2 * DAY).toISOString() } : null,
  };
}

// ~55 days of history, busier recently and at weekends; a handful created in the last hours.
const bookings: Rec[] = [];
for (let dayAgo = 55; dayAgo >= 0; dayAgo--) {
  const dow = new Date(NOW - dayAgo * DAY).getDay();
  const trend = 1 + (55 - dayAgo) / 90;
  const n = Math.round((6 + rand() * 5) * trend * (dow === 5 || dow === 6 ? 1.35 : 1));
  for (let i = 0; i < n; i++) {
    const ms = dayAgo === 0 ? NOW - rand() * Math.min(10, ((NOW + NPT) % DAY) / 3600_000) * 3600_000 : NOW - dayAgo * DAY - rand() * 12 * 3600_000;
    bookings.push(makeBooking(ms));
  }
}
bookings.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
const byRef = new Map(bookings.map((b) => [b.reference, b]));

/* --------------------------------------------------------------- views */

const paymentStatusOf = (b: Rec) => (b.payments.find((p) => p.status === 'SUCCESS' || p.status === 'REFUNDED') ?? b.payments[0])?.status ?? 'NONE';
const ticketStatusOf = (b: Rec) =>
  b.tickets.some((t) => t.status === 'ISSUED') ? 'ISSUED' : b.status === 'TICKETING_FAILED' ? 'FAILED' : ['PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING'].includes(b.status) ? 'PENDING' : b.tickets.length ? 'VOID' : 'NONE';

function row(b: Rec) {
  return {
    id: b.id,
    reference: b.reference,
    status: b.status,
    pnr: b.pnr,
    contactName: b.customer.name,
    totalAmount: b.totalAmount,
    tripType: b.tripType,
    createdAt: b.createdAt,
    adults: b.adults,
    children: b.children,
    segments: b.segments.map((s) => ({ flightNumber: s.flightNumber, origin: s.origin, destination: s.destination, departureDate: s.departureDate, departureTime: s.departureTime })),
    // Same extended row fields as the live GET /api/admin/bookings.
    airline: 'Buddha Air',
    contactEmail: b.customer.email,
    customerId: b.customer.id,
    paymentStatus: paymentStatusOf(b),
    ticketStatus: ticketStatusOf(b),
    holdExpiresAt: b.holdExpiresAt,
    ticketNumbers: b.tickets.filter((t) => t.status === 'ISSUED').map((t) => t.ticketNumber),
    gateway: b.payments.find((p) => p.status === 'SUCCESS')?.gateway ?? b.payments[0]?.gateway ?? null,
  };
}

function summary(b: Rec): BookingSummary {
  return {
    reference: b.reference,
    status: b.status,
    statusLabel: STATUS_LABELS[b.status],
    tripType: b.tripType,
    pnr: b.pnr,
    totalAmount: b.totalAmount,
    currency: 'NPR',
    holdExpiresAt: b.holdExpiresAt,
    createdAt: b.createdAt,
    segments: b.segments.map((s) => ({ ...s, airlineName: 'Buddha Air' })),
    passengers: b.passengers.map((p) => ({ ...p, tickets: b.tickets.filter((t) => t.passengerId === p.id).map((t) => ({ segmentId: t.segmentId, ticketNumber: t.ticketNumber, status: t.status })) })),
    contact: { name: b.customer.name, email: b.customer.email, phone: b.customer.phone },
    payments: b.payments.map((p) => ({ id: p.id, gateway: p.gateway, status: p.status, amount: p.amount, currency: 'NPR', reference: p.merchantReference, createdAt: p.createdAt, verifiedAt: p.verifiedAt })),
    fareBreakdown: b.fare,
    cancellation: b.cancellation ? { status: b.cancellation.status, reason: b.cancellation.reason, createdAt: b.cancellation.createdAt } : null,
    refund: b.refund ? { status: b.refund.status, amount: b.refund.amount, createdAt: b.refund.createdAt } : null,
    capabilities: { roundTrip: true, infants: false, holds: true, fareRevalidation: 'research', cancellation: false, refund: false, invoiceDownload: true, flightStatus: true, transactionLookup: true },
    ticketEmailSent: b.tickets.length > 0,
  };
}

const PATHS: Partial<Record<BookingStatus, BookingStatus[]>> = {
  RESERVATION_PENDING: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING'],
  RESERVED: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED'],
  PAYMENT_PENDING: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED', 'PAYMENT_PENDING'],
  PAYMENT_FAILED: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'PAYMENT_FAILED'],
  TICKET_ISSUANCE_PENDING: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING'],
  TICKETED: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING', 'TICKETED'],
  TICKETING_FAILED: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING', 'TICKETING_FAILED'],
  CANCELLATION_REQUESTED: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING', 'TICKETED', 'CANCELLATION_REQUESTED'],
  REFUND_PENDING: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING', 'TICKETED', 'CANCELLATION_REQUESTED', 'CANCELLED', 'REFUND_PENDING'],
  REFUNDED: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING', 'TICKETED', 'CANCELLATION_REQUESTED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED'],
  EXPIRED: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED', 'EXPIRED'],
  CANCELLED: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'RESERVED', 'CANCELLED'],
  FAILED: ['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', 'FAILED'],
};

function detail(b: Rec) {
  const path = PATHS[b.status] ?? [b.status];
  const t0 = Date.parse(b.createdAt);
  const history = path.map((s, i) => ({ id: `${b.id}-H${i}`, fromStatus: i ? path[i - 1] : null, toStatus: s, actorType: ['TICKETED', 'TICKET_ISSUANCE_PENDING', 'EXPIRED'].includes(s) ? 'system' : ['CANCELLED', 'REFUNDED'].includes(s) ? 'admin' : 'customer', actorId: null, reason: s === 'EXPIRED' ? 'Hold expired before payment' : s === 'TICKETING_FAILED' ? 'Airline did not confirm ticket' : null, createdAt: new Date(t0 + i * 90_000).toISOString() }));
  const ops = [['search', 1400], ['hold', 2100], ...(b.payments.some((p) => p.status === 'SUCCESS') ? [['issue_ticket', 3200], ['transaction_lookup', 900]] : [])] as [string, number][];
  const apiCalls = ops.map(([op, ms], i) => ({
    id: `${b.id}-A${i}`,
    provider: 'buddha-air',
    operation: op,
    outcome: b.status === 'TICKETING_FAILED' && op === 'issue_ticket' ? 'TIMEOUT' : b.status === 'FAILED' && op === 'hold' ? 'HTTP_ERROR' : 'SUCCESS',
    responseStatus: b.status === 'TICKETING_FAILED' && op === 'issue_ticket' ? null : b.status === 'FAILED' && op === 'hold' ? 422 : 200,
    durationMs: Math.round(ms * (0.7 + rand() * 0.6)),
    createdAt: new Date(t0 + i * 60_000).toISOString(),
    requestBody: { agency_id: '****', sector_from: b.segments[0].origin, sector_to: b.segments[0].destination, flight_date: b.segments[0].departureDate, '…': 'masked' },
    responseBody: { status: 'OK', pnr: b.pnr ? `${b.pnr.slice(0, 2)}****` : null, '…': 'truncated in demo' },
    errorMessage: b.status === 'TICKETING_FAILED' && op === 'issue_ticket' ? 'Request timed out after 30000ms' : null,
  }));
  return {
    booking: summary(b),
    internal: { id: b.id, provider: 'buddha-air', providerTransactionId: `BA-TXN-${b.id.slice(0, 8).toUpperCase()}`, netFareTotal: b.netFareTotal, serviceFeeTotal: b.serviceFeeTotal, ticketingAttempts: b.status === 'TICKETING_FAILED' ? 2 : b.tickets.length ? 1 : 0, reconcileAttempts: b.status === 'TICKETING_FAILED' ? 1 : 0, lastError: b.lastError, updatedAt: history.at(-1)!.createdAt },
    history,
    payments: b.payments.map((p) => ({ ...p, events: [{ id: `${p.id}-E1`, type: 'initiated', payload: { gateway: p.gateway }, createdAt: p.createdAt }, ...(p.verifiedAt ? [{ id: `${p.id}-E2`, type: 'verified', payload: { amount: p.verifiedAmount }, createdAt: p.verifiedAt }] : []), ...(p.status === 'FAILED' ? [{ id: `${p.id}-E3`, type: 'failed', payload: { reason: p.failureReason }, createdAt: p.createdAt }] : [])] })),
    reservations: b.pnr ? [{ id: `${b.id}-R`, status: ['RESERVED', 'PAYMENT_PENDING', 'PAYMENT_FAILED'].includes(b.status) ? 'HELD' : b.status === 'EXPIRED' || b.status === 'CANCELLED' ? 'RELEASED' : 'CONFIRMED', pnr: b.pnr, providerReference: `BA-${b.pnr}`, holdExpiresAt: b.holdExpiresAt ?? new Date(t0 + 20 * 60_000).toISOString(), expirySource: 'airline', createdAt: new Date(t0 + 90_000).toISOString() }] : [],
    apiCalls,
    notifications: b.tickets.length ? [{ id: `${b.id}-N`, template: 'eticket', status: 'SENT', recipient: b.customer.email, createdAt: b.ticketedAt!, error: null }] : [],
    cancellations: b.cancellation ? [b.cancellation] : [],
    refunds: b.refund ? [{ ...b.refund }] : [],
  };
}

/* ---------------------------------------------------------- API logs */

const OPS: [string, number, number][] = [
  ['search', 60, 1300],
  ['hold', 14, 2100],
  ['issue_ticket', 8, 3400],
  ['transaction_lookup', 7, 850],
  ['sectors', 4, 500],
  ['flight_status', 7, 700],
];
const logs = Array.from({ length: 420 }, (_, i) => {
  const [operation, , ms] = weighted(OPS.map((o) => [o, o[1]] as [(typeof OPS)[number], number]));
  const outcome = weighted<string>([
    ['SUCCESS', 98.3],
    ['TIMEOUT', 0.6],
    ['HTTP_ERROR', 0.6],
    ['INVALID_RESPONSE', 0.3],
    ['NETWORK_ERROR', 0.2],
  ]);
  const at = NOW - (i / 420) * 2 * DAY - rand() * 120_000;
  return {
    id: uuid(),
    provider: 'buddha-air',
    operation,
    outcome,
    responseStatus: outcome === 'SUCCESS' ? 200 : outcome === 'HTTP_ERROR' ? pick([500, 502, 503, 422]) : outcome === 'INVALID_RESPONSE' ? 200 : null,
    durationMs: outcome === 'TIMEOUT' ? 30000 : Math.round(ms * (0.6 + rand() * 0.9)),
    createdAt: new Date(at).toISOString(),
    errorMessage: outcome === 'SUCCESS' ? null : outcome === 'TIMEOUT' ? 'Request timed out after 30000ms' : outcome === 'HTTP_ERROR' ? 'Upstream returned an error status' : outcome === 'INVALID_RESPONSE' ? 'Response did not match expected shape (missing flight_list)' : 'ECONNRESET',
    requestBody: { agency_id: '****', operation, '…': 'masked' },
    responseBody: outcome === 'SUCCESS' ? { status: 'OK', '…': 'truncated in demo' } : null,
  };
});

/* ------------------------------------------------------------- staff */

const staff = [
  { id: uuid(), email: 'ops.lead@eyatra.test', fullName: 'Pratik Maharjan', role: 'SUPER_ADMIN', isActive: true, lastLoginAt: new Date(NOW - 20 * 60_000).toISOString() },
  { id: uuid(), email: 'ops1@eyatra.test', fullName: 'Sabina Thapa', role: 'OPERATIONS', isActive: true, lastLoginAt: new Date(NOW - 2 * 3600_000).toISOString() },
  { id: uuid(), email: 'finance@eyatra.test', fullName: 'Rajan Shrestha', role: 'FINANCE', isActive: true, lastLoginAt: new Date(NOW - 5 * 3600_000).toISOString() },
  { id: uuid(), email: 'support1@eyatra.test', fullName: 'Nisha Rai', role: 'SUPPORT', isActive: true, lastLoginAt: new Date(NOW - DAY).toISOString() },
  { id: uuid(), email: 'support2@eyatra.test', fullName: 'Kiran Adhikari', role: 'SUPPORT', isActive: false, lastLoginAt: new Date(NOW - 21 * DAY).toISOString() },
];
const demoAdmin = { id: staff[0].id, email: staff[0].email, fullName: staff[0].fullName, role: 'SUPER_ADMIN' as const };

/* ----------------------------------------------------------- routing */

const toast = (msg: string) => window.dispatchEvent(new CustomEvent('demo:action', { detail: msg }));
const paginate = <T>(arr: T[], q: URLSearchParams) => {
  const page = Math.max(1, Number(q.get('page') ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(q.get('pageSize') ?? 25)));
  return { total: arr.length, page, pageSize, slice: arr.slice((page - 1) * pageSize, page * pageSize) };
};
const sum = (statuses: BookingStatus[]) => bookings.filter((b) => statuses.includes(b.status)).length;
const todayStart = () => Date.parse(`${nptDay(NOW)}T00:00:00+05:45`);

function dashboard() {
  const byStatus: Record<string, number> = {};
  for (const b of bookings) byStatus[b.status] = (byStatus[b.status] ?? 0) + 1;
  const paid = bookings.flatMap((b) => b.payments.filter((p) => p.status === 'SUCCESS' || p.status === 'REFUNDED'));
  const rev = (since: number) => {
    const ps = paid.filter((p) => Date.parse(p.verifiedAt!) >= since);
    return { gross: r2(ps.reduce((s, p) => s + (p.verifiedAmount ?? 0), 0)), count: ps.length };
  };
  const d30 = NOW - 30 * DAY;
  const ticketed30 = bookings.filter((b) => b.status === 'TICKETED' && Date.parse(b.createdAt) >= d30);
  const daily = Array.from({ length: 14 }, (_, i) => {
    const day = nptDay(NOW - (13 - i) * DAY);
    const ps = paid.filter((p) => nptDay(Date.parse(p.verifiedAt!)) === day);
    return { day, amount: r2(ps.reduce((s, p) => s + (p.verifiedAmount ?? 0), 0)), count: ps.length };
  });
  const bookingsDaily = Array.from({ length: 30 }, (_, i) => {
    const day = nptDay(NOW - (29 - i) * DAY);
    const bs = bookings.filter((b) => nptDay(Date.parse(b.createdAt)) === day);
    return { day, count: bs.length, ticketed: bs.filter((b) => b.tickets.length).length };
  });
  return {
    totals: {
      bookings: bookings.length,
      today: bookings.filter((b) => Date.parse(b.createdAt) >= todayStart()).length,
      pendingReservations: sum(['PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING']),
      confirmedReservations: sum(['RESERVED', 'PAYMENT_PENDING', 'PAYMENT_FAILED']),
      paidAwaitingTicket: sum(['PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING']),
      ticketed: sum(['TICKETED']),
      failed: sum(['FAILED', 'TICKETING_FAILED']),
      needsAttention: sum(['TICKETING_FAILED', 'CANCELLATION_REQUESTED', 'REFUND_PENDING']),
      pendingPayments: bookings.flatMap((b) => b.payments).filter((p) => p.status === 'PENDING').length,
      apiFailures24h: logs.filter((l) => l.outcome !== 'SUCCESS' && Date.parse(l.createdAt) > NOW - DAY).length,
      cancelled: sum(['CANCELLED', 'CANCELLATION_REQUESTED', 'REFUND_PENDING', 'REFUNDED']),
    },
    byStatus,
    revenue: {
      today: rev(todayStart()),
      last30Days: rev(d30),
      ticketedNetFare30d: r2(ticketed30.reduce((s, b) => s + b.netFareTotal, 0)),
      serviceFees30d: r2(ticketed30.reduce((s, b) => s + b.serviceFeeTotal, 0)),
      daily,
    },
    bookingsDaily,
  };
}

function customersView() {
  const map = new Map<string, { c: Customer; bs: Rec[] }>();
  for (const b of bookings) {
    const e = map.get(b.customer.id) ?? { c: b.customer, bs: [] };
    e.bs.push(b);
    map.set(b.customer.id, e);
  }
  return [...map.values()].map(({ c, bs }) => ({
    ...c,
    bookings: bs.length,
    ticketed: bs.filter((b) => b.tickets.length).length,
    totalSpent: r2(bs.flatMap((b) => b.payments).filter((p) => p.status === 'SUCCESS').reduce((s, p) => s + p.amount, 0)),
    lastBookingAt: bs[0].createdAt,
    favouriteRoute: (() => {
      const counts = new Map<string, number>();
      bs.forEach((b) => counts.set(`${b.segments[0].origin}–${b.segments[0].destination}`, (counts.get(`${b.segments[0].origin}–${b.segments[0].destination}`) ?? 0) + 1));
      return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    })(),
  }));
}

function reports(days: number) {
  const since = NOW - days * DAY;
  const bs = bookings.filter((b) => Date.parse(b.createdAt) >= since);
  const prev = bookings.filter((b) => Date.parse(b.createdAt) >= since - days * DAY && Date.parse(b.createdAt) < since);
  const paidOf = (b: Rec) => b.payments.filter((p) => p.status === 'SUCCESS' || p.status === 'REFUNDED').reduce((s, p) => s + p.amount, 0);
  const daily = Array.from({ length: days }, (_, i) => {
    const day = nptDay(NOW - (days - 1 - i) * DAY);
    const d = bs.filter((b) => nptDay(Date.parse(b.createdAt)) === day);
    return { day, bookings: d.length, revenue: r2(d.reduce((s, b) => s + paidOf(b), 0)), cancellations: d.filter((b) => b.cancellation || b.status === 'CANCELLED').length };
  });
  const routes = new Map<string, { route: string; bookings: number; revenue: number; pax: number; ticketed: number }>();
  for (const b of bs) {
    const k = `${b.segments[0].origin}–${b.segments[0].destination}`;
    const r = routes.get(k) ?? { route: k, bookings: 0, revenue: 0, pax: 0, ticketed: 0 };
    r.bookings++;
    r.revenue += paidOf(b);
    r.pax += b.adults + b.children;
    if (b.tickets.length) r.ticketed++;
    routes.set(k, r);
  }
  const allPays = bs.flatMap((b) => b.payments);
  const payments = GATEWAYS.map(([g]) => {
    const ps = allPays.filter((p) => p.gateway === g);
    const ok = ps.filter((p) => p.status === 'SUCCESS' || p.status === 'REFUNDED');
    return { gateway: g, attempts: ps.length, success: ok.length, amount: r2(ok.reduce((s, p) => s + p.amount, 0)), failed: ps.filter((p) => p.status === 'FAILED').length };
  });
  const canc = bs.filter((b) => b.cancellation);
  const issueTries = bs.filter((b) => b.payments.some((p) => p.status === 'SUCCESS' || p.status === 'REFUNDED'));
  return {
    days,
    totals: { bookings: bs.length, prevBookings: prev.length, revenue: r2(bs.reduce((s, b) => s + paidOf(b), 0)), prevRevenue: r2(prev.reduce((s, b) => s + paidOf(b), 0)), pax: bs.reduce((s, b) => s + b.adults + b.children, 0), avgFare: bs.length ? r2(bs.reduce((s, b) => s + b.totalAmount, 0) / bs.length) : 0 },
    daily,
    routes: [...routes.values()].map((r) => ({ ...r, revenue: r2(r.revenue), avgFare: r.bookings ? r2(r.revenue / Math.max(1, r.ticketed)) : 0 })).sort((a, b) => b.revenue - a.revenue),
    payments,
    cancellations: { requested: canc.filter((b) => b.cancellation!.status === 'REQUESTED').length, approved: canc.filter((b) => b.cancellation!.status === 'APPROVED').length, rejected: 0, refunds: bs.filter((b) => b.refund).length, refundAmount: r2(bs.filter((b) => b.refund).reduce((s, b) => s + b.refund!.amount, 0)), reasons: Object.entries(canc.reduce<Record<string, number>>((m, b) => ((m[b.cancellation!.reason ?? 'Other'] = (m[b.cancellation!.reason ?? 'Other'] ?? 0) + 1), m), {})).map(([reason, count]) => ({ reason, count })) },
    airlines: [
      {
        airline: 'Buddha Air',
        code: 'U4',
        bookings: bs.length,
        revenue: r2(bs.reduce((s, b) => s + paidOf(b), 0)),
        ticketingSuccessRate: issueTries.length ? issueTries.filter((b) => b.tickets.length).length / issueTries.length : 1,
        holdSuccessRate: bs.length ? bs.filter((b) => b.pnr).length / bs.length : 1,
        avgIssueSeconds: 38,
        apiSuccessRate: logs.filter((l) => l.outcome === 'SUCCESS').length / logs.length,
      },
    ],
  };
}

type H = (m: RegExpMatchArray, q: URLSearchParams, body: any) => unknown;
interface DemoGateway {
  code: string;
  name: string;
  region: 'nepal' | 'international';
  currencies: string[];
  description: string;
  enabled: boolean;
  environment: 'sandbox' | 'production';
  ready: boolean;
  fields: { key: string; label: string; scope: 'env' | 'common'; kind: string; required?: boolean; options?: { value: string; label: string }[] }[];
}
const secretField = (key: string, label: string, required = true) => ({ key, label, scope: 'env' as const, kind: 'secret', required });
const demoGateways: DemoGateway[] = [
  { code: 'esewa', name: 'eSewa', region: 'nepal', currencies: ['NPR'], description: 'eSewa wallet — ePay v2.', enabled: true, environment: 'sandbox', ready: true, fields: [{ key: 'productCode', label: 'Merchant / product code', scope: 'env', kind: 'text', required: true }, secretField('secretKey', 'Secret key')] },
  { code: 'khalti', name: 'Khalti', region: 'nepal', currencies: ['NPR'], description: 'Khalti ePayment (KPG-2).', enabled: true, environment: 'sandbox', ready: true, fields: [{ key: 'publicKey', label: 'Public key', scope: 'env', kind: 'text' }, secretField('secretKey', 'Secret key')] },
  { code: 'connectips', name: 'ConnectIPS', region: 'nepal', currencies: ['NPR'], description: 'NCHL ConnectIPS — direct bank debit.', enabled: false, environment: 'sandbox', ready: false, fields: [{ key: 'merchantId', label: 'Merchant ID', scope: 'env', kind: 'text', required: true }, { key: 'appId', label: 'App ID', scope: 'env', kind: 'text', required: true }, { key: 'appName', label: 'App name', scope: 'env', kind: 'text', required: true }, secretField('password', 'API password'), secretField('privateKey', 'Signing private key (PEM)')] },
  { code: 'stripe', name: 'Stripe', region: 'international', currencies: ['USD'], description: 'Stripe Checkout — international cards and wallets.', enabled: false, environment: 'sandbox', ready: false, fields: [{ key: 'publishableKey', label: 'Publishable key', scope: 'env', kind: 'text' }, secretField('secretKey', 'Secret key'), secretField('webhookSecret', 'Webhook signing secret', false)] },
  { code: 'paypal', name: 'PayPal', region: 'international', currencies: ['USD'], description: 'PayPal Orders v2.', enabled: false, environment: 'sandbox', ready: false, fields: [{ key: 'clientId', label: 'Client ID', scope: 'env', kind: 'text', required: true }, secretField('clientSecret', 'Client secret'), { key: 'webhookId', label: 'Webhook ID', scope: 'env', kind: 'text' }] },
  { code: 'bankcard', name: 'Bank Card', region: 'international', currencies: ['USD'], description: 'Debit / credit card on a card-only hosted page.', enabled: false, environment: 'sandbox', ready: false, fields: [{ key: 'networks', label: 'Accepted card networks', scope: 'common', kind: 'multiselect', options: [{ value: 'visa', label: 'Visa' }, { value: 'mastercard', label: 'Mastercard' }] }] },
];
function gatewayView(g: DemoGateway) {
  const envView = () => ({ fields: Object.fromEntries(g.fields.filter((f) => f.scope === 'env').map((f) => [f.key, { value: f.kind === 'secret' ? null : g.ready ? 'DEMO' : '', set: g.ready }])), missing: g.ready ? [] : g.fields.filter((f) => f.required && f.scope === 'env').map((f) => f.key) });
  const missing = envView().missing;
  const state = !g.enabled ? 'DISABLED' : missing.length ? 'INCOMPLETE' : g.environment === 'production' ? 'LIVE' : 'TEST';
  return { ...g, envLabels: { sandbox: 'Sandbox', production: 'Production' }, state, warnings: [], source: 'db', sharesCredentialsWith: g.code === 'bankcard' ? 'stripe' : null, docsUrl: null, registerUrls: [], common: { networks: ['visa', 'mastercard'] }, sandbox: envView(), production: { fields: envView().fields, missing: envView().missing }, updatedAt: null, updatedBy: null };
}

const routes: [string, RegExp, H][] = [
  ['GET', /^\/auth\/me$/, () => ({ admin: demoAdmin })],
  ['POST', /^\/auth\/login$/, () => ({ admin: demoAdmin })],
  ['POST', /^\/auth\/logout$/, () => (toast('Demo: sign-out is disabled in the preview'), {})],
  ['GET', /^\/dashboard$/, () => dashboard()],
  [
    'GET',
    /^\/bookings$/,
    (_m, q) => {
      const statuses = (q.get('status') ?? '').split(',').filter(Boolean);
      const term = (q.get('q') ?? '').trim().toLowerCase();
      const travel = q.get('travelDate');
      const pay = q.get('paymentStatus');
      const tk = q.get('ticketStatus');
      const from = q.get('departFrom');
      const list = bookings
        .filter((b) => !statuses.length || statuses.includes(b.status))
        .filter((b) => !travel || b.segments.some((s) => s.departureDate === travel))
        .filter((b) => !from || b.segments[0].departureDate >= from)
        .filter((b) => !pay || paymentStatusOf(b) === pay)
        .filter((b) => !tk || ticketStatusOf(b) === tk)
        .filter((b) => !term || b.reference.toLowerCase() === term || (b.pnr ?? '').toLowerCase() === term || b.customer.name.toLowerCase().includes(term) || b.customer.email.includes(term) || b.passengers.some((p) => `${p.firstName} ${p.lastName}`.toLowerCase().includes(term)) || b.tickets.some((t) => t.ticketNumber.includes(term)));
      if (q.get('sort') === 'departure') list.sort((a, b) => (a.segments[0].departureDate + a.segments[0].departureTime).localeCompare(b.segments[0].departureDate + b.segments[0].departureTime));
      const p = paginate(list, q);
      return { total: p.total, page: p.page, pageSize: p.pageSize, bookings: p.slice.map(row) };
    },
  ],
  [
    'GET',
    /^\/bookings\/(\w+)$/,
    (m) => {
      const b = byRef.get(m[1]);
      if (!b) throw new ApiError(404, 'NOT_FOUND', 'Booking not found');
      return detail(b);
    },
  ],
  [
    'POST',
    /^\/bookings\/(\w+)\/(reconcile|retry-ticketing|start-refund|cancellation)$/,
    (m, _q, body) => {
      const b = byRef.get(m[1]);
      if (!b) throw new ApiError(404, 'NOT_FOUND', 'Booking not found');
      if (m[2] === 'retry-ticketing' && b.status === 'TICKETING_FAILED') {
        b.status = 'TICKETED';
        b.lastError = null;
        b.tickets = b.passengers.flatMap((p) => b.segments.map((s) => ({ passengerId: p.id, segmentId: s.id, ticketNumber: `109${code(10, '0123456789')}`, status: 'ISSUED' })));
      }
      if (m[2] === 'start-refund') {
        b.status = 'REFUND_PENDING';
        b.refund = { id: uuid(), status: 'PENDING', amount: body.amount ?? b.totalAmount, reason: body.reason, gatewayReference: null, createdAt: new Date().toISOString() };
      }
      if (m[2] === 'cancellation' && b.cancellation) {
        b.cancellation.status = body.approve ? 'APPROVED' : 'REJECTED';
        b.cancellation.resolutionNote = body.note;
        b.status = body.approve ? (body.refundAmount ? 'REFUND_PENDING' : 'CANCELLED') : 'TICKETED';
        if (body.approve) b.tickets.forEach((t) => (t.status = 'VOID'));
        if (body.approve && body.refundAmount) b.refund = { id: uuid(), status: 'PENDING', amount: body.refundAmount, reason: 'Customer cancellation', gatewayReference: null, createdAt: new Date().toISOString() };
      }
      toast(`Demo: “${m[2].replace('-', ' ')}” applied to this preview copy only — nothing was sent to Buddha Air.`);
      return { booking: summary(b) };
    },
  ],
  [
    'GET',
    /^\/payments$/,
    (_m, q) => {
      const st = q.get('status');
      const gw = q.get('gateway');
      const term = (q.get('q') ?? '').toLowerCase();
      const all = bookings
        .flatMap((b) => b.payments.map((p) => ({ payment: p, reference: b.reference, customer: b.customer.name, refund: b.refund ? { status: b.refund.status, amount: b.refund.amount } : null })))
        .filter((x) => !st || x.payment.status === st)
        .filter((x) => !gw || x.payment.gateway === gw)
        .filter((x) => !term || x.reference.toLowerCase().includes(term) || x.payment.merchantReference.toLowerCase().includes(term) || x.customer.toLowerCase().includes(term))
        .sort((a, b) => b.payment.createdAt.localeCompare(a.payment.createdAt));
      const p = paginate(all, q);
      return { total: p.total, payments: p.slice };
    },
  ],
  ['GET', /^\/refunds$/, () => ({ refunds: bookings.filter((b) => b.refund).map((b) => ({ refund: b.refund, reference: b.reference, gateway: b.payments.find((p) => p.status !== 'FAILED')?.gateway ?? null, merchantReference: b.payments[0]?.merchantReference ?? null })) })],
  [
    'POST',
    /^\/refunds\/([\w-]+)\/process$/,
    (m, _q, body) => {
      const b = bookings.find((x) => x.refund?.id === m[1]);
      if (!b?.refund) throw new ApiError(409, 'CONFLICT', 'Refund is not pending');
      b.refund.status = 'PROCESSED';
      b.refund.gatewayReference = body.gatewayReference;
      b.status = 'REFUNDED';
      toast('Demo: refund marked processed in the preview copy only.');
      return { ok: true };
    },
  ],
  [
    'GET',
    /^\/api-logs$/,
    (_m, q) => {
      const outcome = q.get('outcome');
      const op = q.get('operation');
      const list = logs.filter((l) => (!outcome ? true : outcome === 'FAILED' ? l.outcome !== 'SUCCESS' : l.outcome === outcome)).filter((l) => !op || l.operation === op);
      const recent = logs.filter((l) => Date.parse(l.createdAt) > NOW - DAY);
      const groups = new Map<string, { provider: string; operation: string; outcome: string; count: number; avgMs: number }>();
      for (const l of recent) {
        const k = `${l.operation}|${l.outcome}`;
        const g = groups.get(k) ?? { provider: l.provider, operation: l.operation, outcome: l.outcome, count: 0, avgMs: 0 };
        g.avgMs = Math.round((g.avgMs * g.count + l.durationMs) / (g.count + 1));
        g.count++;
        groups.set(k, g);
      }
      const p = paginate(list, q);
      return { total: p.total, logs: p.slice, summary24h: [...groups.values()] };
    },
  ],
  [
    'GET',
    /^\/system$/,
    () => ({
      nodeEnv: 'demo',
      airlines: [{ code: 'buddha-air', name: 'Buddha Air', configured: true, environment: 'sandbox', capabilities: summary(bookings[0]).capabilities }],
      paymentGateways: [
        { code: 'esewa', name: 'eSewa', configured: true, environment: 'sandbox' },
        { code: 'khalti', name: 'Khalti', configured: true, environment: 'sandbox' },
        { code: 'connectips', name: 'ConnectIPS', configured: false, environment: 'sandbox' },
        { code: 'stripe', name: 'Stripe', configured: false, environment: 'sandbox' },
        { code: 'paypal', name: 'PayPal', configured: false, environment: 'sandbox' },
        { code: 'bankcard', name: 'Bank Card', configured: false, environment: 'sandbox' },
      ],
      email: { configured: true },
      jobs: { enabled: true, intervalSeconds: 60 },
      pricing: { commissionAdult: 125, commissionChild: 85, serviceFeePerPax: 150, gstSectors: '' },
    }),
  ],
  ['GET', /^\/payment-gateways$/, () => ({ gateways: demoGateways.map(gatewayView), simulatedGateway: false })],
  [
    'PUT',
    /^\/payment-gateways\/(\w+)$/,
    (m, _q, body) => {
      const g = demoGateways.find((x) => x.code === m[1]);
      if (!g) throw new ApiError(404, 'NOT_FOUND', 'Unknown payment gateway');
      const b = body as { enabled?: boolean; environment?: 'sandbox' | 'production' };
      if (b.enabled && !g.ready) throw new ApiError(400, 'VALIDATION_ERROR', `Cannot enable ${g.name} until sandbox credentials are complete`, { fields: { 'sandbox.secretKey': 'Required' } });
      if (b.enabled !== undefined) g.enabled = b.enabled;
      if (b.environment) g.environment = b.environment;
      toast('Demo: gateway settings change only this preview copy — no credentials are stored.');
      return { gateway: gatewayView(g) };
    },
  ],
  ['POST', /^\/system\/(sync-airports|run-jobs)$/, (m) => (toast(`Demo: “${m[1]}” simulated — no job was run.`), { ok: true, demo: true })],
  ['GET', /^\/users$/, () => ({ users: staff })],
  ['POST', /^\/users$/, () => (toast('Demo: staff accounts can’t be created in the preview.'), { ok: true })],
  ['PATCH', /^\/users\/([\w-]+)$/, () => (toast('Demo: staff changes are not saved in the preview.'), { ok: true })],
  ['GET', /^\/audit-logs$/, () => ({ logs: [] })],
  [
    'GET',
    /^\/customers$/,
    (_m, q) => {
      const term = (q.get('q') ?? '').toLowerCase();
      const seg = q.get('segment');
      const list = customersView()
        .filter((c) => !term || c.name.toLowerCase().includes(term) || c.email.includes(term) || c.phone.includes(term))
        .filter((c) => !seg || (seg === 'registered' ? c.registered : seg === 'guest' ? !c.registered : c.bookings >= 5))
        .sort((a, b) => b.lastBookingAt.localeCompare(a.lastBookingAt));
      const p = paginate(list, q);
      return { total: p.total, customers: p.slice, stats: { total: list.length, registered: list.filter((c) => c.registered).length, repeat: list.filter((c) => c.bookings > 1).length } };
    },
  ],
  [
    'GET',
    /^\/customers\/([\w-]+)$/,
    (m) => {
      const c = customersView().find((x) => x.id === m[1]);
      if (!c) throw new ApiError(404, 'NOT_FOUND', 'Customer not found');
      const bs = bookings.filter((b) => b.customer.id === c.id);
      const activity = bs
        .flatMap((b) => [
          { at: b.createdAt, type: 'booking', text: `Created booking ${b.reference} · ${b.segments[0].origin}→${b.segments[0].destination}` },
          ...b.payments.map((p) => ({ at: p.createdAt, type: 'payment', text: `${p.status === 'SUCCESS' ? 'Paid' : p.status === 'FAILED' ? 'Payment failed' : 'Payment'} ${p.amount.toLocaleString('en-IN')} via ${p.gateway}` })),
          ...(b.ticketedAt ? [{ at: b.ticketedAt, type: 'ticket', text: `E-ticket issued for ${b.reference}` }] : []),
          ...(b.cancellation ? [{ at: b.cancellation.createdAt, type: 'cancel', text: `Requested cancellation of ${b.reference}` }] : []),
        ])
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 25);
      if (c.registered) activity.push({ at: c.createdAt, type: 'account', text: 'Registered an eYatra account' });
      return { customer: c, bookings: bs.map(row), activity };
    },
  ],
  ['GET', /^\/reports$/, (_m, q) => reports(Math.min(90, Math.max(7, Number(q.get('days') ?? 30))))],
];

export async function handleAdminDemo<T>(method: string, url: string, body?: unknown): Promise<T> {
  await new Promise((r) => setTimeout(r, 160 + Math.random() * 180));
  const [path, qs = ''] = url.split('?');
  const q = new URLSearchParams(qs);
  for (const [m, re, h] of routes) {
    const match = m === method ? path.match(re) : null;
    if (match) return clone(h(match, q, body ?? {})) as T;
  }
  throw new ApiError(404, 'NOT_FOUND', `Demo API has no handler for ${method} ${path}`);
}
