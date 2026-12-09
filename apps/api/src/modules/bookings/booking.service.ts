import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { BookingStatus, FareBreakdown } from '@eyatra/shared';
import type { AppContext } from '../../context';
import { db, schema } from '../../db/client';
import { AppError, isAppError } from '../../core/errors';
import { logger } from '../../core/logger';
import { recordCreated, transition, type Actor } from '../../core/state-machine';
import type { FlightOffer, SearchQuery } from '../../integrations/airlines/types';
import { priceOffer, sumMoney } from '../fares/fare-calculator';
import { getStoredOffer, pricingPolicy, type StoredOffer } from '../search/search.service';
import { getBookingById, getBookingByRef, type BookingRow } from './booking-view';
import { validatePassengers, type PassengerIn } from './passenger-validation';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newReference(): string {
  const bytes = randomBytes(6);
  return 'EY' + Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

export interface CreateBookingInput {
  outboundOfferId: string;
  inboundOfferId?: string | null;
  passengers: PassengerIn[];
  contact: { name: string; email: string; phone: string };
  idempotencyKey: string;
  userId?: string | null;
}

function combinePricing(offers: FlightOffer[], q: SearchQuery, ctx: AppContext) {
  if (new Set(offers.map((o) => o.currency)).size > 1) {
    throw new AppError('VALIDATION_ERROR', 'Outbound and return flights are quoted in different currencies. Please search again.');
  }
  const priced = offers.map((o) => priceOffer(o, { adults: q.adults, children: q.children }, pricingPolicy(ctx, o.currency)));
  // Merge per-pax breakdown across segments.
  const merged = new Map<string, FareBreakdown>();
  for (const p of priced) {
    for (const b of p.breakdown) {
      const m = merged.get(b.paxType);
      if (!m) merged.set(b.paxType, { ...b });
      else {
        for (const k of ['fareCharge', 'surcharge', 'commission', 'vat', 'gst', 'psc', 'netFare', 'serviceFee', 'totalPerPax'] as const) {
          m[k] = sumMoney(m[k], b[k]);
        }
      }
    }
  }
  return {
    breakdown: [...merged.values()],
    netTotal: sumMoney(...priced.map((p) => p.netTotal)),
    serviceFeeTotal: sumMoney(...priced.map((p) => p.serviceFeeTotal)),
    total: sumMoney(...priced.map((p) => p.total)),
  };
}

export async function createBooking(ctx: AppContext, input: CreateBookingInput, actor: Actor): Promise<BookingRow> {
  const existing = await db().select().from(schema.bookings).where(eq(schema.bookings.idempotencyKey, input.idempotencyKey));
  if (existing[0]) return existing[0];

  const outbound = await getStoredOffer(input.outboundOfferId);
  const q = outbound.query;
  let inbound: (StoredOffer & { searchId: string; provider: string }) | null = null;
  if (q.tripType === 'ROUND_TRIP') {
    if (!input.inboundOfferId) throw new AppError('VALIDATION_ERROR', 'Please choose a return flight.');
    inbound = await getStoredOffer(input.inboundOfferId);
    if (inbound.searchId !== outbound.searchId || inbound.offer.direction !== 'INBOUND') {
      throw new AppError('VALIDATION_ERROR', 'Return flight does not belong to this search.');
    }
  } else if (input.inboundOfferId) {
    throw new AppError('VALIDATION_ERROR', 'A one-way search cannot include a return flight.');
  }
  if (outbound.offer.direction !== 'OUTBOUND') throw new AppError('VALIDATION_ERROR', 'Invalid outbound flight.');
  if (inbound && inbound.provider !== outbound.provider) {
    throw new AppError('VALIDATION_ERROR', 'Outbound and return flights must be with the same airline.');
  }
  const provider = ctx.airlines.get(outbound.provider);

  const errors = validatePassengers(input.passengers, {
    adults: q.adults,
    children: q.children,
    nationality: q.nationality,
    travelDate: outbound.offer.departureDate,
    lastTravelDate: inbound?.offer.departureDate ?? outbound.offer.departureDate,
  });
  if (errors.length) throw new AppError('VALIDATION_ERROR', errors[0], { errors });

  const offers = [outbound.offer, ...(inbound ? [inbound.offer] : [])];
  // Same flight already booked by this contact and still active → prevent duplicates.
  const activeDup = await db()
    .select({ ref: schema.bookings.reference })
    .from(schema.bookings)
    .innerJoin(schema.bookingSegments, eq(schema.bookingSegments.bookingId, schema.bookings.id))
    .where(
      and(
        eq(schema.bookings.contactEmail, input.contact.email),
        eq(schema.bookingSegments.flightNumber, outbound.offer.flightNumber),
        eq(schema.bookingSegments.departureDate, outbound.offer.departureDate),
        inArray(schema.bookings.status, ['RESERVATION_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING']),
      ),
    )
    .limit(1);
  if (activeDup[0]) {
    throw new AppError('CONFLICT', `You already have an active booking ${activeDup[0].ref} on this flight.`, { reference: activeDup[0].ref });
  }

  const pricing = combinePricing(offers, q, ctx);
  await ensureAirline(provider.airlineCode, provider.airlineName, provider.code);

  return db().transaction(async (tx) => {
    const [b] = await tx
      .insert(schema.bookings)
      .values({
        reference: newReference(),
        idempotencyKey: input.idempotencyKey,
        userId: input.userId ?? null,
        provider: provider.code,
        airlineCode: provider.airlineCode,
        providerTransactionId: randomUUID().replace(/-/g, '').slice(0, 24).toUpperCase(),
        status: 'PASSENGER_DETAILS_SUBMITTED',
        tripType: q.tripType,
        nationality: q.nationality,
        adults: q.adults,
        children: q.children,
        contactName: input.contact.name,
        contactEmail: input.contact.email,
        contactPhone: input.contact.phone,
        currency: outbound.offer.currency,
        netFareTotal: pricing.netTotal,
        serviceFeeTotal: pricing.serviceFeeTotal,
        totalAmount: pricing.total,
        fareBreakdown: pricing.breakdown,
      })
      .returning();
    for (const o of offers) {
      await tx.insert(schema.bookingSegments).values({
        bookingId: b.id,
        direction: o.direction,
        providerOfferId: o.providerOfferId,
        airlineCode: o.airlineCode,
        airlineName: o.airlineName,
        flightNumber: o.flightNumber,
        origin: o.origin,
        destination: o.destination,
        departureDate: o.departureDate,
        departureTime: o.departureTime,
        arrivalTime: o.arrivalTime,
        fareClass: o.fareClass,
        offerSnapshot: { offer: o, query: q },
      });
    }
    let pos = 0;
    for (const p of input.passengers) {
      await tx.insert(schema.bookingPassengers).values({
        bookingId: b.id,
        position: pos++,
        paxType: p.paxType,
        title: p.title,
        firstName: p.firstName.toUpperCase(),
        lastName: p.lastName.toUpperCase(),
        gender: p.gender,
        nationality: p.nationality,
        dateOfBirth: p.dateOfBirth ?? null,
        royalClubCardNumber: p.royalClubCardNumber || null,
      });
    }
    await recordCreated(tx, b.id, 'PASSENGER_DETAILS_SUBMITTED', actor);
    return b;
  });
}

async function ensureAirline(code: string, name: string, providerCode: string) {
  await db().insert(schema.airlines).values({ code, name, providerCode }).onConflictDoNothing();
}

const sameFlight = (a: FlightOffer, b: FlightOffer) =>
  a.flightNumber === b.flightNumber &&
  a.departureDate === b.departureDate &&
  a.direction === b.direction &&
  (a.departureTime ?? '') === (b.departureTime ?? '') &&
  (a.fareClass ?? '') === (b.fareClass ?? '');

/**
 * Revalidate (fresh search — Buddha Air has no fare-quote endpoint) and hold the seat(s).
 * On a fare change the booking returns to PASSENGER_DETAILS_SUBMITTED with the new price and
 * FARE_CHANGED is thrown; calling again after the customer accepts proceeds.
 */
export async function reserveBooking(ctx: AppContext, bookingId: string, actor: Actor): Promise<BookingRow> {
  await transition(db(), bookingId, 'PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING', actor, 'Revalidating fare');
  const booking = await getBookingById(bookingId);
  const provider = ctx.airlines.get(booking.provider);
  const segments = await db().select().from(schema.bookingSegments).where(eq(schema.bookingSegments.bookingId, bookingId));
  const snap = segments[0].offerSnapshot as { query: SearchQuery };
  const q = snap.query;

  // 1. Revalidate
  let fresh: FlightOffer[];
  try {
    const res = await provider.search(q);
    fresh = res.offers;
  } catch (e) {
    await transition(db(), bookingId, 'RESERVATION_PENDING', 'PASSENGER_DETAILS_SUBMITTED', { type: 'system' }, `Revalidation failed: ${(e as Error).message}`);
    throw e;
  }
  const matched: FlightOffer[] = [];
  for (const s of segments) {
    const old = (s.offerSnapshot as { offer: FlightOffer }).offer;
    const m = fresh.find((f) => sameFlight(f, old));
    if (!m) {
      await transition(db(), bookingId, 'RESERVATION_PENDING', 'FAILED', { type: 'system' }, `Flight ${old.flightNumber} no longer available`, {
        lastError: 'FLIGHT_UNAVAILABLE',
      });
      throw new AppError('FLIGHT_UNAVAILABLE', `Flight ${old.flightNumber} on ${old.departureDate} is no longer available. Please search again.`);
    }
    matched.push(m);
  }
  matched.sort((a, b) => (a.direction === b.direction ? 0 : a.direction === 'OUTBOUND' ? -1 : 1));
  const pricing = combinePricing(matched, q, ctx);

  // Refresh offer IDs (and snapshots) — new search returns new flight_search_ids.
  await db().transaction(async (tx) => {
    for (const s of segments) {
      const m = matched.find((x) => x.direction === s.direction)!;
      await tx
        .update(schema.bookingSegments)
        .set({ providerOfferId: m.providerOfferId, offerSnapshot: { offer: m, query: q } })
        .where(eq(schema.bookingSegments.id, s.id));
    }
  });

  if (pricing.total !== booking.totalAmount) {
    await transition(db(), bookingId, 'RESERVATION_PENDING', 'PASSENGER_DETAILS_SUBMITTED', { type: 'system' }, `Fare changed ${booking.totalAmount} → ${pricing.total}`, {
      netFareTotal: pricing.netTotal,
      serviceFeeTotal: pricing.serviceFeeTotal,
      totalAmount: pricing.total,
      fareBreakdown: pricing.breakdown,
    });
    throw new AppError('FARE_CHANGED', 'The airline has changed the fare for this flight.', {
      previousTotal: booking.totalAmount,
      newTotal: pricing.total,
      reference: booking.reference,
    });
  }

  // 2. Hold
  try {
    const held = await provider.reserve({
      bookingId,
      providerOfferIds: matched.map((m) => m.providerOfferId),
      contact: { name: booking.contactName, email: booking.contactEmail, phone: booking.contactPhone },
      remarks: `eYatra ${booking.reference}`,
    });
    const expiresAt = held.holdExpiresAt ?? new Date(Date.now() + ctx.env.BUDDHA_AIR_HOLD_MINUTES * 60_000);
    await db().transaction(async (tx) => {
      await tx.insert(schema.reservations).values({
        bookingId,
        provider: provider.code,
        status: 'HELD',
        providerReference: held.providerReference,
        pnr: held.pnr,
        holdExpiresAt: expiresAt,
        expirySource: held.holdExpiresAt ? 'provider' : 'configured',
      });
      await transition(tx, bookingId, 'RESERVATION_PENDING', 'RESERVED', { type: 'system' }, held.pnr ? `Held, PNR ${held.pnr}` : 'Held', {
        pnr: held.pnr,
        holdExpiresAt: expiresAt,
      });
    });
  } catch (e) {
    const msg = isAppError(e) ? e.message : 'Reservation failed';
    if (!isAppError(e)) logger.error({ err: e }, 'Reserve failed');
    await db().insert(schema.reservations).values({ bookingId, provider: provider.code, status: 'FAILED' });
    await transition(db(), bookingId, 'RESERVATION_PENDING', 'FAILED', { type: 'system' }, msg, { lastError: msg });
    throw isAppError(e) ? e : new AppError('FLIGHT_UNAVAILABLE', msg);
  }
  return getBookingById(bookingId);
}

/** Customer cancellation. Unpaid → cancelled at once. Ticketed → request (no airline cancel API). */
export async function cancelBooking(ctx: AppContext, reference: string, reason: string | null, actor: Actor): Promise<BookingRow> {
  const b = await getBookingByRef(reference);
  const status = b.status as BookingStatus;
  if (['PASSENGER_DETAILS_SUBMITTED', 'RESERVED', 'PAYMENT_FAILED'].includes(status)) {
    await db().transaction(async (tx) => {
      await transition(tx, b.id, status, 'CANCELLED', actor, reason ?? 'Cancelled by customer before payment');
      await tx.update(schema.reservations).set({ status: 'RELEASED' }).where(and(eq(schema.reservations.bookingId, b.id), eq(schema.reservations.status, 'HELD')));
    });
    return getBookingById(b.id);
  }
  if (status === 'TICKETED') {
    await db().transaction(async (tx) => {
      await tx.insert(schema.cancellations).values({ bookingId: b.id, status: 'REQUESTED', reason, requestedBy: actor.type });
      await transition(tx, b.id, 'TICKETED', 'CANCELLATION_REQUESTED', actor, reason ?? 'Cancellation requested');
    });
    return getBookingById(b.id);
  }
  throw new AppError('INVALID_STATE_TRANSITION', `A booking that is "${status}" cannot be cancelled online. Please contact support.`);
}

export async function expireHolds(): Promise<number> {
  const now = new Date();
  const candidates = await db()
    .select({ id: schema.bookings.id, status: schema.bookings.status, holdExpiresAt: schema.bookings.holdExpiresAt })
    .from(schema.bookings)
    .where(inArray(schema.bookings.status, ['RESERVED', 'PAYMENT_FAILED', 'PAYMENT_PENDING']));
  let n = 0;
  for (const c of candidates) {
    if (!c.holdExpiresAt || c.holdExpiresAt > now) continue;
    // A PAYMENT_PENDING booking with a pending payment is re-verified first by the payment job.
    if (c.status === 'PAYMENT_PENDING') {
      const pending = await db()
        .select({ id: schema.payments.id })
        .from(schema.payments)
        .where(and(eq(schema.payments.bookingId, c.id), eq(schema.payments.status, 'PENDING')));
      // Give gateways a grace period of 15 min after hold expiry to report.
      if (pending.length && now.getTime() - c.holdExpiresAt.getTime() < 15 * 60_000) continue;
    }
    try {
      await db().transaction(async (tx) => {
        await transition(tx, c.id, c.status as BookingStatus, 'EXPIRED', { type: 'system' }, 'Hold expired');
        await tx.update(schema.reservations).set({ status: 'EXPIRED' }).where(and(eq(schema.reservations.bookingId, c.id), eq(schema.reservations.status, 'HELD')));
      });
      n++;
    } catch (e) {
      if (!isAppError(e)) throw e;
    }
  }
  return n;
}
