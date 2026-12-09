import { formatMoney } from '@eyatra/shared';
/**
 * Read-only queries behind the admin console's list, customer and report screens.
 * Response shapes match what apps/admin expects (and what its demo mock returns).
 */
import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { db, schema } from '../../db/client';

const DAY = 86_400_000;
const NPT_OFFSET = 5.75 * 3600_000;
/** Calendar day in Nepal time (YYYY-MM-DD). */
export const nptDay = (d: Date | number | string) => new Date(new Date(d).getTime() + NPT_OFFSET).toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

const PAID = ['SUCCESS', 'REFUNDED'];
const ISSUING = ['PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING'];

/* ------------------------------------------------------------ customer ids */

/** Customers are keyed by contact email (guests have no account), encoded so it's URL-safe. */
export const customerIdFor = (email: string) => Buffer.from(email.trim().toLowerCase(), 'utf8').toString('base64url');
export function emailFromCustomerId(id: string): string | null {
  if (!/^[A-Za-z0-9_-]{4,400}$/.test(id)) return null;
  const email = Buffer.from(id, 'base64url').toString('utf8');
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null;
}

/* ------------------------------------------------------------ booking rows */

export type PaymentStatusFilter = 'SUCCESS' | 'PENDING' | 'FAILED' | 'CANCELLED' | 'REFUNDED' | 'NONE';
export type TicketStatusFilter = 'ISSUED' | 'PENDING' | 'FAILED' | 'VOID' | 'NONE';

const B = schema.bookings;
const hasPayment = (status?: string[]) =>
  sql`exists (select 1 from ${schema.payments} p where p.booking_id = ${B.id}${status ? sql` and p.status in (${sql.join(status.map((s) => sql`${s}`), sql`, `)})` : sql``})`;
const hasTicket = (status?: string) =>
  sql`exists (select 1 from ${schema.tickets} t where t.booking_id = ${B.id}${status ? sql` and t.status = ${status}` : sql``})`;

/** SQL filter matching the payment status shown on a booking row (see `paymentStatusOf`). */
export function paymentStatusCondition(s: PaymentStatusFilter): SQL {
  if (s === 'NONE') return sql`not ${hasPayment()}`;
  if (PAID.includes(s)) return hasPayment([s]);
  return sql`(${hasPayment([s])} and not ${hasPayment(PAID)})`;
}

/** SQL filter matching the ticket status shown on a booking row (see `ticketStatusOf`). */
export function ticketStatusCondition(s: TicketStatusFilter): SQL {
  switch (s) {
    case 'ISSUED':
      return hasTicket('ISSUED');
    case 'FAILED':
      return sql`(${B.status} = 'TICKETING_FAILED' and not ${hasTicket('ISSUED')})`;
    case 'PENDING':
      return sql`(${inArray(B.status, ISSUING)} and not ${hasTicket('ISSUED')})`;
    case 'VOID':
      return sql`(${hasTicket()} and not ${hasTicket('ISSUED')} and ${B.status} <> 'TICKETING_FAILED' and ${B.status} not in ('PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING'))`;
    case 'NONE':
      return sql`(not ${hasTicket()} and ${B.status} not in ('TICKETING_FAILED', 'PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING'))`;
  }
}

type PayLite = { bookingId: string; status: string; gateway: string; createdAt: Date };
type TicketLite = { bookingId: string; status: string; ticketNumber: string | null };

function paymentStatusOf(ps: PayLite[]): string {
  const sorted = [...ps].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return (sorted.find((p) => PAID.includes(p.status)) ?? sorted[0])?.status ?? 'NONE';
}
function ticketStatusOf(status: string, ts: TicketLite[]): string {
  if (ts.some((t) => t.status === 'ISSUED')) return 'ISSUED';
  if (status === 'TICKETING_FAILED') return 'FAILED';
  if (ISSUING.includes(status)) return 'PENDING';
  return ts.length ? 'VOID' : 'NONE';
}

/** Booking list rows (the /bookings shape) for the given condition, already paged by the caller. */
export async function bookingRows(opts: { where?: SQL; orderBy?: 'created' | 'departure'; limit: number; offset: number }) {
  const outboundDeparture = sql`(select s.departure_date::text || ' ' || coalesce(s.departure_time, '') from ${schema.bookingSegments} s where s.booking_id = ${B.id} and s.direction = 'OUTBOUND' limit 1)`;
  const rows = await db()
    .select({
      id: B.id,
      reference: B.reference,
      status: B.status,
      pnr: B.pnr,
      contactName: B.contactName,
      contactEmail: B.contactEmail,
      totalAmount: B.totalAmount,
      currency: B.currency,
      tripType: B.tripType,
      createdAt: B.createdAt,
      adults: B.adults,
      children: B.children,
      holdExpiresAt: B.holdExpiresAt,
    })
    .from(B)
    .where(opts.where)
    .orderBy(...(opts.orderBy === 'departure' ? [asc(outboundDeparture), asc(B.createdAt)] : [desc(B.createdAt)]))
    .limit(opts.limit)
    .offset(opts.offset);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [segs, pays, tks] = await Promise.all([
    db().select().from(schema.bookingSegments).where(inArray(schema.bookingSegments.bookingId, ids)),
    db()
      .select({ bookingId: schema.payments.bookingId, status: schema.payments.status, gateway: schema.payments.gateway, createdAt: schema.payments.createdAt })
      .from(schema.payments)
      .where(inArray(schema.payments.bookingId, ids)),
    db()
      .select({ bookingId: schema.tickets.bookingId, status: schema.tickets.status, ticketNumber: schema.tickets.ticketNumber })
      .from(schema.tickets)
      .where(inArray(schema.tickets.bookingId, ids)),
  ]);
  return rows.map((b) => {
    const s = segs.filter((x) => x.bookingId === b.id).sort((x, y) => (x.direction === y.direction ? 0 : x.direction === 'OUTBOUND' ? -1 : 1));
    const p = pays.filter((x) => x.bookingId === b.id);
    const t = tks.filter((x) => x.bookingId === b.id);
    const paidVia = p.find((x) => x.status === 'SUCCESS') ?? [...p].sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime())[0];
    return {
      ...b,
      segments: s.map((x) => ({ flightNumber: x.flightNumber, origin: x.origin, destination: x.destination, departureDate: x.departureDate, departureTime: x.departureTime })),
      airline: s[0]?.airlineName ?? null,
      customerId: customerIdFor(b.contactEmail),
      paymentStatus: paymentStatusOf(p),
      ticketStatus: ticketStatusOf(b.status, t),
      ticketNumbers: [...new Set(t.filter((x) => x.status === 'ISSUED' && x.ticketNumber).map((x) => x.ticketNumber!))],
      gateway: paidVia?.gateway ?? null,
    };
  });
}

/* ------------------------------------------------------------ customers */

type Rows<T> = { rows: T[] };
const rowsOf = <T>(r: unknown) => ((r as Rows<T>).rows ?? (r as T[])) as T[];

interface CustomerRow {
  email: string;
  name: string;
  phone: string | null;
  user_id: string | null;
  created_at: Date | string;
  bookings: number;
  ticketed: number;
  total_spent: number;
  total_spent_usd: number;
  last_booking_at: Date | string | null;
  favourite_route: string | null;
}

/** Everyone who has booked (by contact email) plus registered accounts that haven't booked yet. */
const customersCte = sql`
  with b as (
    select lower(bk.contact_email) as email,
           count(*)::int as bookings,
           max(bk.created_at) as last_booking_at,
           min(bk.created_at) as first_booking_at,
           (array_agg(bk.contact_name order by bk.created_at desc))[1] as name,
           (array_agg(bk.contact_phone order by bk.created_at desc))[1] as phone,
           sum(case when exists (select 1 from tickets t where t.booking_id = bk.id) then 1 else 0 end)::int as ticketed,
           mode() within group (order by s.origin || '–' || s.destination) as favourite_route
      from bookings bk
      left join booking_segments s on s.booking_id = bk.id and s.direction = 'OUTBOUND'
     group by 1
  ),
  spent as (
    select lower(bk.contact_email) as email,
           (sum(coalesce(p.verified_amount, p.amount)) filter (where p.currency = 'NPR'))::float as total,
           (sum(coalesce(p.verified_amount, p.amount)) filter (where p.currency = 'USD'))::float as total_usd
      from payments p join bookings bk on bk.id = p.booking_id
     where p.status = 'SUCCESS'
     group by 1
  ),
  c as (
    select coalesce(b.email, lower(u.email)) as email,
           coalesce(u.full_name, b.name) as name,
           coalesce(u.phone, b.phone) as phone,
           u.id as user_id,
           coalesce(least(u.created_at, b.first_booking_at), u.created_at, b.first_booking_at) as created_at,
           coalesce(b.bookings, 0) as bookings,
           coalesce(b.ticketed, 0) as ticketed,
           coalesce(spent.total, 0)::float as total_spent,
           coalesce(spent.total_usd, 0)::float as total_spent_usd,
           b.last_booking_at,
           b.favourite_route
      from b
      full outer join users u on lower(u.email) = b.email
      left join spent on spent.email = coalesce(b.email, lower(u.email))
  )`;

const iso = (d: Date | string | null) => (d == null ? null : new Date(d).toISOString());
const toCustomer = (r: CustomerRow) => ({
  id: customerIdFor(r.email),
  name: r.name,
  email: r.email,
  phone: r.phone ?? '',
  registered: r.user_id != null,
  createdAt: iso(r.created_at),
  city: null as string | null,
  bookings: Number(r.bookings),
  ticketed: Number(r.ticketed),
  totalSpent: r2(Number(r.total_spent)),
  totalSpentUsd: r2(Number(r.total_spent_usd ?? 0)),
  lastBookingAt: iso(r.last_booking_at),
  favouriteRoute: r.favourite_route,
});

export async function listCustomers(q: { q?: string; segment?: 'registered' | 'guest' | 'frequent'; page: number; pageSize: number }) {
  const where: SQL[] = [];
  if (q.q) {
    const like = `%${q.q.replace(/[%_\\]/g, '')}%`;
    where.push(sql`(c.name ilike ${like} or c.email ilike ${like} or c.phone ilike ${like})`);
  }
  if (q.segment === 'registered') where.push(sql`c.user_id is not null`);
  if (q.segment === 'guest') where.push(sql`c.user_id is null`);
  if (q.segment === 'frequent') where.push(sql`c.bookings >= 5`);
  const cond = where.length ? sql`where ${sql.join(where, sql` and `)}` : sql``;
  const [statsRes, pageRes] = await Promise.all([
    db().execute(sql`${customersCte} select count(*)::int as total, count(c.user_id)::int as registered, (count(*) filter (where c.bookings > 1))::int as repeat from c ${cond}`),
    db().execute(sql`${customersCte} select * from c ${cond} order by c.last_booking_at desc nulls last, c.created_at desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`),
  ]);
  const stats = rowsOf<{ total: number; registered: number; repeat: number }>(statsRes)[0];
  return {
    total: Number(stats.total),
    customers: rowsOf<CustomerRow>(pageRes).map(toCustomer),
    stats: { total: Number(stats.total), registered: Number(stats.registered), repeat: Number(stats.repeat) },
  };
}

export async function getCustomer(email: string) {
  const res = await db().execute(sql`${customersCte} select * from c where c.email = ${email} limit 1`);
  const row = rowsOf<CustomerRow>(res)[0];
  if (!row) return null;
  const customer = toCustomer(row);
  const byEmail = sql`lower(${B.contactEmail}) = ${email}`;
  const rows = await bookingRows({ where: row.user_id ? sql`(${byEmail} or ${B.userId} = ${row.user_id})` : byEmail, limit: 100, offset: 0 });
  const ids = rows.map((r) => r.id);
  const [pays, issued, cancels] = ids.length
    ? await Promise.all([
        db().select().from(schema.payments).where(inArray(schema.payments.bookingId, ids)),
        db()
          .select({ bookingId: schema.tickets.bookingId, at: sql<Date>`min(${schema.tickets.issuedAt})` })
          .from(schema.tickets)
          .where(inArray(schema.tickets.bookingId, ids))
          .groupBy(schema.tickets.bookingId),
        db().select().from(schema.cancellations).where(inArray(schema.cancellations.bookingId, ids)),
      ])
    : [[], [], []];
  const refOf = new Map(rows.map((r) => [r.id, r]));
  const amount = (n: number, cur: string) => formatMoney(n, cur);
  const activity = [
    ...rows.map((b) => ({ at: iso(b.createdAt)!, type: 'booking', text: `Created booking ${b.reference}${b.segments[0] ? ` · ${b.segments[0].origin}→${b.segments[0].destination}` : ''}` })),
    ...pays.map((p) => ({
      at: iso(p.createdAt)!,
      type: 'payment',
      text: `${p.status === 'SUCCESS' ? 'Paid' : p.status === 'FAILED' ? 'Payment failed' : p.status === 'REFUNDED' ? 'Refunded' : 'Payment'} ${amount(p.verifiedAmount ?? p.amount, p.currency)} via ${p.gateway}`,
    })),
    ...issued.map((t) => ({ at: iso(t.at)!, type: 'ticket', text: `E-ticket issued for ${refOf.get(t.bookingId)?.reference}` })),
    ...cancels.map((c) => ({ at: iso(c.createdAt)!, type: 'cancel', text: `Requested cancellation of ${refOf.get(c.bookingId)?.reference}` })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 25);
  if (customer.registered && customer.createdAt) activity.push({ at: customer.createdAt, type: 'account', text: 'Registered an eYatra account' });
  return { customer, bookings: rows, activity };
}

/* ------------------------------------------------------------ dashboard */

/** Bookings created per NPT day for the last `days` days, with how many of them got tickets. */
export async function bookingsDaily(days = 30) {
  const from = new Date(`${nptDay(Date.now() - (days - 1) * DAY)}T00:00:00+05:45`);
  const day = sql<string>`to_char(${B.createdAt} at time zone 'Asia/Kathmandu', 'YYYY-MM-DD')`;
  const rows = await db()
    .select({ day, count: sql<number>`count(*)::int`, ticketed: sql<number>`sum(case when ${hasTicket()} then 1 else 0 end)::int` })
    .from(B)
    .where(gte(B.createdAt, from))
    .groupBy(sql`1`);
  const by = new Map(rows.map((r) => [r.day, r]));
  return Array.from({ length: days }, (_, i) => {
    const d = nptDay(Date.now() - (days - 1 - i) * DAY);
    return { day: d, count: Number(by.get(d)?.count ?? 0), ticketed: Number(by.get(d)?.ticketed ?? 0) };
  });
}

/* ------------------------------------------------------------ reports */

export async function report(days: number) {
  const now = Date.now();
  const since = new Date(`${nptDay(now - (days - 1) * DAY)}T00:00:00+05:45`);
  const prevSince = new Date(since.getTime() - days * DAY);

  const bs = await db()
    .select({ id: B.id, createdAt: B.createdAt, status: B.status, adults: B.adults, children: B.children, totalAmount: B.totalAmount, currency: B.currency, pnr: B.pnr, airlineCode: B.airlineCode })
    .from(B)
    .where(gte(B.createdAt, prevSince));
  const cur = bs.filter((b) => b.createdAt >= since);
  const prev = bs.filter((b) => b.createdAt < since);
  const ids = cur.map((b) => b.id);
  const prevIds = prev.map((b) => b.id);
  const inIds = (col: Parameters<typeof inArray>[0], list: string[]) => (list.length ? inArray(col, list) : sql`false`);

  const [pays, prevPays, segs, tks, cancels, refunds, history, airlines, api] = await Promise.all([
    db().select({ bookingId: schema.payments.bookingId, status: schema.payments.status, gateway: schema.payments.gateway, amount: sql<number>`coalesce(${schema.payments.verifiedAmount}, ${schema.payments.amount})::float` }).from(schema.payments).where(inIds(schema.payments.bookingId, ids)),
    db().select({ bookingId: schema.payments.bookingId, status: schema.payments.status, amount: sql<number>`coalesce(${schema.payments.verifiedAmount}, ${schema.payments.amount})::float` }).from(schema.payments).where(inIds(schema.payments.bookingId, prevIds)),
    db().select({ bookingId: schema.bookingSegments.bookingId, origin: schema.bookingSegments.origin, destination: schema.bookingSegments.destination }).from(schema.bookingSegments).where(and(inIds(schema.bookingSegments.bookingId, ids), eq(schema.bookingSegments.direction, 'OUTBOUND'))),
    db().selectDistinct({ bookingId: schema.tickets.bookingId }).from(schema.tickets).where(inIds(schema.tickets.bookingId, ids)),
    db().select({ bookingId: schema.cancellations.bookingId, status: schema.cancellations.status, reason: schema.cancellations.reason }).from(schema.cancellations).where(inIds(schema.cancellations.bookingId, ids)),
    db().select({ bookingId: schema.refunds.bookingId, amount: schema.refunds.amount }).from(schema.refunds).where(inIds(schema.refunds.bookingId, ids)),
    db()
      .select({ bookingId: schema.bookingStatusHistory.bookingId, toStatus: schema.bookingStatusHistory.toStatus, createdAt: schema.bookingStatusHistory.createdAt })
      .from(schema.bookingStatusHistory)
      .where(and(inIds(schema.bookingStatusHistory.bookingId, ids), inArray(schema.bookingStatusHistory.toStatus, ['TICKET_ISSUANCE_PENDING', 'TICKETED']))),
    db().select().from(schema.airlines),
    db()
      .select({ provider: schema.apiTransactions.provider, total: sql<number>`count(*)::int`, ok: sql<number>`(count(*) filter (where ${schema.apiTransactions.outcome} = 'SUCCESS'))::int` })
      .from(schema.apiTransactions)
      .where(and(gte(schema.apiTransactions.createdAt, since), lt(schema.apiTransactions.createdAt, new Date(now + DAY))))
      .groupBy(schema.apiTransactions.provider),
  ]);

  const paidByBooking = new Map<string, number>();
  for (const p of pays) if (PAID.includes(p.status)) paidByBooking.set(p.bookingId, (paidByBooking.get(p.bookingId) ?? 0) + Number(p.amount));
  const prevRevenue = prevPays.filter((p) => PAID.includes(p.status) && prev.some((b) => b.id === p.bookingId && b.currency === 'NPR')).reduce((s, p) => s + Number(p.amount), 0);
  const ticketed = new Set(tks.map((t) => t.bookingId));
  const cancelled = new Set(cancels.map((c) => c.bookingId));
  const routeOf = new Map(segs.map((s) => [s.bookingId, `${s.origin}–${s.destination}`]));
  // Money figures are NPR only — USD bookings (foreign nationals) are never added to NPR totals; they are reported separately.
  const isNpr = new Map(bs.map((b) => [b.id, b.currency === 'NPR']));
  const paidOf = (id: string) => (isNpr.get(id) ? (paidByBooking.get(id) ?? 0) : 0);
  const usdCur = cur.filter((b) => b.currency === 'USD');
  const usdRevenue = usdCur.reduce((s, b) => s + (paidByBooking.get(b.id) ?? 0), 0);
  const revenue = cur.reduce((s, b) => s + paidOf(b.id), 0);

  const daily = Array.from({ length: days }, (_, i) => {
    const day = nptDay(now - (days - 1 - i) * DAY);
    const d = cur.filter((b) => nptDay(b.createdAt) === day);
    return { day, bookings: d.length, revenue: r2(d.reduce((s, b) => s + paidOf(b.id), 0)), cancellations: d.filter((b) => cancelled.has(b.id) || b.status === 'CANCELLED').length };
  });

  const routes = new Map<string, { route: string; bookings: number; revenue: number; pax: number; ticketed: number }>();
  for (const b of cur) {
    const k = routeOf.get(b.id) ?? '—';
    const r = routes.get(k) ?? { route: k, bookings: 0, revenue: 0, pax: 0, ticketed: 0 };
    r.bookings++;
    r.revenue += paidOf(b.id);
    r.pax += b.adults + b.children;
    if (ticketed.has(b.id)) r.ticketed++;
    routes.set(k, r);
  }

  const gateways = [...new Set(pays.map((p) => p.gateway))].sort();
  const payments = gateways.map((g) => {
    const ps = pays.filter((p) => p.gateway === g && isNpr.get(p.bookingId));
    const ok = ps.filter((p) => PAID.includes(p.status));
    return { gateway: g, attempts: ps.length, success: ok.length, amount: r2(ok.reduce((s, p) => s + Number(p.amount), 0)), failed: ps.filter((p) => p.status === 'FAILED').length };
  });

  const reasons = new Map<string, number>();
  for (const c of cancels) reasons.set(c.reason?.trim() || 'Other', (reasons.get(c.reason?.trim() || 'Other') ?? 0) + 1);

  // Seconds from "ticket issuance pending" to "ticketed", per booking.
  const issueSecs: number[] = [];
  const byBooking = new Map<string, { start?: Date; end?: Date }>();
  for (const h of history) {
    const e = byBooking.get(h.bookingId) ?? {};
    if (h.toStatus === 'TICKET_ISSUANCE_PENDING' && (!e.start || h.createdAt < e.start)) e.start = h.createdAt;
    if (h.toStatus === 'TICKETED' && (!e.end || h.createdAt > e.end)) e.end = h.createdAt;
    byBooking.set(h.bookingId, e);
  }
  for (const [id, e] of byBooking) if (e.start && e.end && cur.some((b) => b.id === id)) issueSecs.push((e.end.getTime() - e.start.getTime()) / 1000);

  const airlineRows = [...new Set(cur.map((b) => b.airlineCode))].map((code) => {
    const a = airlines.find((x) => x.code === code);
    const list = cur.filter((b) => b.airlineCode === code);
    const tried = list.filter((b) => paidOf(b.id) > 0);
    const calls = api.find((x) => x.provider === a?.providerCode);
    const secs = issueSecs.length ? Math.round(issueSecs.reduce((s, x) => s + x, 0) / issueSecs.length) : null;
    return {
      airline: a?.name ?? code,
      code,
      bookings: list.length,
      revenue: r2(list.reduce((s, b) => s + paidOf(b.id), 0)),
      ticketingSuccessRate: tried.length ? tried.filter((b) => ticketed.has(b.id)).length / tried.length : null,
      holdSuccessRate: list.length ? list.filter((b) => b.pnr).length / list.length : null,
      avgIssueSeconds: secs,
      apiSuccessRate: calls && Number(calls.total) ? Number(calls.ok) / Number(calls.total) : null,
    };
  });

  return {
    days,
    totals: {
      bookings: cur.length,
      prevBookings: prev.length,
      revenue: r2(revenue),
      prevRevenue: r2(prevRevenue),
      pax: cur.reduce((s, b) => s + b.adults + b.children, 0),
      avgFare: cur.some((b) => b.currency === 'NPR') ? r2(cur.filter((b) => b.currency === 'NPR').reduce((s, b) => s + b.totalAmount, 0) / cur.filter((b) => b.currency === 'NPR').length) : 0,
      usd: { bookings: usdCur.length, revenue: r2(usdRevenue) },
    },
    daily,
    routes: [...routes.values()].map((r) => ({ ...r, revenue: r2(r.revenue), avgFare: r.ticketed ? r2(r.revenue / r.ticketed) : 0 })).sort((a, b) => b.revenue - a.revenue || b.bookings - a.bookings),
    payments,
    cancellations: {
      requested: cancels.filter((c) => c.status === 'REQUESTED').length,
      approved: cancels.filter((c) => c.status === 'APPROVED').length,
      rejected: cancels.filter((c) => c.status === 'REJECTED').length,
      refunds: refunds.length,
      refundAmount: r2(refunds.filter((r) => isNpr.get(r.bookingId)).reduce((s, r) => s + r.amount, 0)),
      reasons: [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    },
    airlines: airlineRows,
  };
}
