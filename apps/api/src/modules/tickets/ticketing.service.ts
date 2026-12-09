import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { db, schema } from '../../db/client';
import { AppError, isAppError } from '../../core/errors';
import { logger } from '../../core/logger';
import { transition, type Actor } from '../../core/state-machine';
import type { IssueResult } from '../../integrations/airlines/types';
import { getBookingById, loadBookingParts } from '../bookings/booking-view';
import { sendTicketEmail } from '../notifications/notification.service';

/**
 * Issue tickets for a paid booking. Safe to call concurrently / repeatedly:
 * only the caller that wins the PAYMENT_SUCCESS → TICKET_ISSUANCE_PENDING CAS calls the airline.
 */
export async function issueTickets(ctx: AppContext, bookingId: string, actor: Actor): Promise<void> {
  const booking = await getBookingById(bookingId);
  const provider = ctx.airlines.get(booking.provider);

  // Retrying after a failure: ask the airline first — it may have issued after all.
  if (booking.status === 'TICKETING_FAILED') {
    const looked = await safeLookup(ctx, booking.provider, booking.providerTransactionId, booking.id);
    if (looked?.outcome === 'ISSUED') {
      await recordIssued(ctx, bookingId, looked, 'TICKETING_FAILED', actor);
      return;
    }
  }

  await db().transaction(async (tx) => {
    const [paid] = await tx
      .select()
      .from(schema.payments)
      .where(and(eq(schema.payments.bookingId, bookingId), eq(schema.payments.status, 'SUCCESS')));
    if (!paid || paid.verifiedAmount === null || Math.round(paid.verifiedAmount * 100) < Math.round(booking.totalAmount * 100)) {
      throw new AppError('PAYMENT_VERIFICATION_FAILED', 'Ticket cannot be issued without a verified payment.');
    }
    await transition(tx, bookingId, ['PAYMENT_SUCCESS', 'TICKETING_FAILED'], 'TICKET_ISSUANCE_PENDING', actor, 'Issuing ticket', {
      ticketingAttempts: sql`${schema.bookings.ticketingAttempts} + 1` as unknown as number,
      reconcileAttempts: 0,
    });
  });

  const parts = await loadBookingParts(bookingId);
  const [paid] = parts.payments.filter((p) => p.status === 'SUCCESS');
  let result: IssueResult;
  try {
    result = await provider.issueTicket({
      bookingId,
      providerOfferIds: parts.segments.map((s) => s.providerOfferId),
      passengers: parts.passengers.map((p) => ({
        paxType: p.paxType as 'ADULT' | 'CHILD',
        title: p.title,
        gender: p.gender as 'MALE' | 'FEMALE',
        firstName: p.firstName,
        lastName: p.lastName,
        nationality: p.nationality,
        royalClubCardNumber: p.royalClubCardNumber,
      })),
      transactionId: booking.providerTransactionId,
      contact: { name: booking.contactName, email: booking.contactEmail, phone: booking.contactPhone },
      invoiceParty: ctx.env.BUDDHA_AIR_INVOICE_PARTY,
      panNo: ctx.env.BUDDHA_AIR_PAN_NO ?? null,
      gatewayId: paid?.gateway ?? null,
    });
  } catch (e) {
    // Configuration/validation errors before the airline processed anything.
    const msg = isAppError(e) ? e.message : 'Unexpected issuance error';
    logger.error({ err: e, bookingId }, 'Issue ticket threw');
    await markPendingOrFailed(bookingId, { outcome: 'PENDING', pnr: null, tickets: [], message: msg }, actor);
    return;
  }
  await applyIssueResult(ctx, bookingId, result, actor);
}

async function safeLookup(ctx: AppContext, providerCode: string, txId: string, bookingId: string): Promise<IssueResult | null> {
  try {
    return await ctx.airlines.get(providerCode).lookupTransaction(txId, bookingId);
  } catch (e) {
    logger.warn({ err: e, bookingId }, 'Transaction lookup failed');
    return null;
  }
}

async function applyIssueResult(ctx: AppContext, bookingId: string, result: IssueResult, actor: Actor) {
  if (result.outcome === 'ISSUED') return recordIssued(ctx, bookingId, result, 'TICKET_ISSUANCE_PENDING', actor);
  return markPendingOrFailed(bookingId, result, actor);
}

async function markPendingOrFailed(bookingId: string, result: IssueResult, actor: Actor) {
  if (result.outcome === 'FAILED') {
    await transition(db(), bookingId, 'TICKET_ISSUANCE_PENDING', 'TICKETING_FAILED', actor, result.message ?? 'Airline rejected issuance', {
      lastError: result.message,
      pnr: result.pnr ?? undefined,
    });
    return;
  }
  // PENDING: outcome unknown — leave for reconciliation. Never re-issue blindly.
  await db()
    .update(schema.bookings)
    .set({ lastError: result.message ?? 'Awaiting airline confirmation', pnr: result.pnr ?? undefined, updatedAt: new Date() })
    .where(eq(schema.bookings.id, bookingId));
}

async function recordIssued(ctx: AppContext, bookingId: string, result: IssueResult, from: 'TICKET_ISSUANCE_PENDING' | 'TICKETING_FAILED', actor: Actor) {
  const parts = await loadBookingParts(bookingId);
  await db().transaction(async (tx) => {
    // Assign ticket numbers: by name when the airline returns names, otherwise in order.
    const pool = [...result.tickets];
    for (const seg of parts.segments) {
      for (const pax of parts.passengers) {
        // Buddha Air returns one full `name` per ticket and a bare flight number ("601" vs "U4 601"),
        // so compare names with spacing ignored and flight numbers by their digits.
        const key = (s: string | null) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        const flightDigits = (s: string | null) => (s ?? '').replace(/\D/g, '');
        let idx = pool.findIndex(
          (t) =>
            key(`${t.firstName ?? ''}${t.lastName ?? ''}`) === key(`${pax.firstName}${pax.lastName}`) &&
            (!t.flightNumber || flightDigits(t.flightNumber) === flightDigits(seg.flightNumber)),
        );
        if (idx < 0 && pool.every((t) => !t.firstName)) idx = 0;
        const t = idx >= 0 ? pool.splice(idx, 1)[0] : null;
        await tx
          .insert(schema.tickets)
          .values({ bookingId, passengerId: pax.id, segmentId: seg.id, ticketNumber: t?.ticketNumber ?? null, pnr: result.pnr, status: 'ISSUED' })
          .onConflictDoNothing();
      }
    }
    await tx.update(schema.reservations).set({ status: 'CONSUMED' }).where(and(eq(schema.reservations.bookingId, bookingId), eq(schema.reservations.status, 'HELD')));
    await transition(tx, bookingId, from, 'TICKETED', actor, `Ticket issued, PNR ${result.pnr}`, { pnr: result.pnr, lastError: null });
  });
  try {
    await sendTicketEmail(ctx, bookingId);
  } catch (e) {
    logger.error({ err: e, bookingId }, 'Ticket email failed');
  }
}

/** Resolve a TICKET_ISSUANCE_PENDING booking via Transaction Lookup. */
export async function reconcileIssuance(ctx: AppContext, bookingId: string, actor: Actor = { type: 'system' }): Promise<string> {
  const booking = await getBookingById(bookingId);
  if (booking.status === 'PAYMENT_SUCCESS') {
    await issueTickets(ctx, bookingId, actor);
    return (await getBookingById(bookingId)).status;
  }
  if (booking.status !== 'TICKET_ISSUANCE_PENDING') return booking.status;
  const looked = await safeLookup(ctx, booking.provider, booking.providerTransactionId, bookingId);
  await db()
    .update(schema.bookings)
    .set({ reconcileAttempts: sql`${schema.bookings.reconcileAttempts} + 1` })
    .where(eq(schema.bookings.id, bookingId));
  if (looked && looked.outcome !== 'PENDING') {
    await applyIssueResult(ctx, bookingId, looked, actor);
  } else if (booking.reconcileAttempts + 1 >= ctx.env.TICKETING_MAX_LOOKUPS) {
    await transition(db(), bookingId, 'TICKET_ISSUANCE_PENDING', 'TICKETING_FAILED', actor, 'Airline did not confirm issuance — manual check required', {
      lastError: 'UNCONFIRMED_ISSUANCE',
    });
  }
  return (await getBookingById(bookingId)).status;
}

export async function reconcileTicketing(ctx: AppContext): Promise<number> {
  const cutoff = new Date(Date.now() - 60_000);
  const rows = await db()
    .select({ id: schema.bookings.id })
    .from(schema.bookings)
    .where(and(inArray(schema.bookings.status, ['PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING']), lt(schema.bookings.updatedAt, cutoff)));
  for (const r of rows) {
    try {
      await reconcileIssuance(ctx, r.id);
    } catch (e) {
      logger.warn({ err: e, bookingId: r.id }, 'Ticket reconciliation failed');
    }
  }
  return rows.length;
}
