import { and, asc, desc, eq } from 'drizzle-orm';
import { STATUS_LABELS, type BookingStatus, type BookingSummary, type FareBreakdown, type PaymentStatus } from '@eyatra/shared';
import type { AppContext } from '../../context';
import { db, schema } from '../../db/client';
import { AppError } from '../../core/errors';

export type BookingRow = typeof schema.bookings.$inferSelect;

export async function getBookingByRef(reference: string): Promise<BookingRow> {
  const [b] = await db().select().from(schema.bookings).where(eq(schema.bookings.reference, reference.toUpperCase()));
  if (!b) throw new AppError('NOT_FOUND', 'Booking not found');
  return b;
}

export async function getBookingById(id: string): Promise<BookingRow> {
  const [b] = await db().select().from(schema.bookings).where(eq(schema.bookings.id, id));
  if (!b) throw new AppError('NOT_FOUND', 'Booking not found');
  return b;
}

export async function loadBookingParts(bookingId: string) {
  const [segments, passengers, tickets, payments, cancellations, refunds] = await Promise.all([
    db().select().from(schema.bookingSegments).where(eq(schema.bookingSegments.bookingId, bookingId)).orderBy(asc(schema.bookingSegments.direction)),
    db().select().from(schema.bookingPassengers).where(eq(schema.bookingPassengers.bookingId, bookingId)).orderBy(asc(schema.bookingPassengers.position)),
    db().select().from(schema.tickets).where(eq(schema.tickets.bookingId, bookingId)),
    db().select().from(schema.payments).where(eq(schema.payments.bookingId, bookingId)).orderBy(desc(schema.payments.createdAt)),
    db().select().from(schema.cancellations).where(eq(schema.cancellations.bookingId, bookingId)).orderBy(desc(schema.cancellations.createdAt)),
    db().select().from(schema.refunds).where(eq(schema.refunds.bookingId, bookingId)).orderBy(desc(schema.refunds.createdAt)),
  ]);
  // OUTBOUND before INBOUND
  segments.sort((a, b) => (a.direction === b.direction ? 0 : a.direction === 'OUTBOUND' ? -1 : 1));
  return { segments, passengers, tickets, payments, cancellations, refunds };
}

export async function toSummary(ctx: AppContext, b: BookingRow): Promise<BookingSummary> {
  const parts = await loadBookingParts(b.id);
  const status = b.status as BookingStatus;
  const [sent] = await db()
    .select({ id: schema.notifications.id })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.bookingId, b.id), eq(schema.notifications.template, 'TICKET_ISSUED'), eq(schema.notifications.status, 'SENT')))
    .limit(1);
  const provider = ctx.airlines.all().find((p) => p.code === b.provider);
  return {
    reference: b.reference,
    status,
    statusLabel: STATUS_LABELS[status],
    tripType: b.tripType as BookingSummary['tripType'],
    // PNR is shown, but stage/ticket status is driven by `status`, never by PNR presence.
    pnr: b.pnr,
    totalAmount: b.totalAmount,
    currency: b.currency,
    holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
    createdAt: b.createdAt.toISOString(),
    segments: parts.segments.map((s) => ({
      id: s.id,
      direction: s.direction as 'OUTBOUND' | 'INBOUND',
      airlineName: s.airlineName,
      flightNumber: s.flightNumber,
      origin: s.origin,
      destination: s.destination,
      departureDate: s.departureDate,
      departureTime: s.departureTime,
      arrivalTime: s.arrivalTime,
      fareClass: s.fareClass,
    })),
    passengers: parts.passengers.map((p) => ({
      id: p.id,
      paxType: p.paxType,
      title: p.title,
      firstName: p.firstName,
      lastName: p.lastName,
      gender: p.gender,
      nationality: p.nationality,
      tickets: parts.tickets
        .filter((t) => t.passengerId === p.id)
        .map((t) => ({ segmentId: t.segmentId, ticketNumber: t.ticketNumber, status: t.status })),
    })),
    contact: { name: b.contactName, email: b.contactEmail, phone: b.contactPhone },
    payments: parts.payments.map((p) => ({
      id: p.id,
      gateway: p.gateway,
      status: p.status as PaymentStatus,
      amount: p.amount,
      currency: p.currency,
      reference: p.merchantReference,
      createdAt: p.createdAt.toISOString(),
      verifiedAt: p.verifiedAt?.toISOString() ?? null,
    })),
    fareBreakdown: b.fareBreakdown as FareBreakdown[],
    cancellation: parts.cancellations[0]
      ? { status: parts.cancellations[0].status, reason: parts.cancellations[0].reason, createdAt: parts.cancellations[0].createdAt.toISOString() }
      : null,
    refund: parts.refunds[0]
      ? { status: parts.refunds[0].status, amount: parts.refunds[0].amount, createdAt: parts.refunds[0].createdAt.toISOString() }
      : null,
    ticketEmailSent: Boolean(sent),
    capabilities: provider?.capabilities ?? {
      roundTrip: false,
      infants: false,
      holds: false,
      fareRevalidation: 'none',
      cancellation: false,
      refund: false,
      invoiceDownload: false,
      flightStatus: false,
      transactionLookup: false,
    },
  };
}
