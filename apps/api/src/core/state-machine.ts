import { and, eq, sql } from 'drizzle-orm';
import { canTransition, type BookingStatus } from '@eyatra/shared';
import { schema, type Tx } from '../db/client';
import { AppError } from './errors';

export interface Actor {
  type: 'customer' | 'admin' | 'system';
  id?: string | null;
}

/**
 * Compare-and-set state transition. Succeeds for exactly one concurrent caller:
 * the row is locked (FOR UPDATE) and the UPDATE only matches while it is still in the observed status.
 * Writes booking_status_history in the same transaction.
 */
export async function transition(
  tx: Tx,
  bookingId: string,
  from: BookingStatus | BookingStatus[],
  to: BookingStatus,
  actor: Actor,
  reason?: string | null,
  extra: Partial<typeof schema.bookings.$inferInsert> = {},
): Promise<{ from: BookingStatus }> {
  const froms = Array.isArray(from) ? from : [from];
  const [current] = await tx
    .select({ status: schema.bookings.status })
    .from(schema.bookings)
    .where(eq(schema.bookings.id, bookingId))
    .for('update');
  if (!current) throw new AppError('NOT_FOUND', 'Booking not found');
  const cur = current.status as BookingStatus;
  if (!froms.includes(cur) || !canTransition(cur, to)) {
    throw new AppError('INVALID_STATE_TRANSITION', `Booking is ${cur}; cannot move to ${to}`, { current: cur });
  }
  const updated = await tx
    .update(schema.bookings)
    .set({ ...extra, status: to, updatedAt: new Date(), version: sql`${schema.bookings.version} + 1` })
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.status, cur)))
    .returning({ id: schema.bookings.id });
  if (updated.length === 0) {
    throw new AppError('INVALID_STATE_TRANSITION', `Booking changed concurrently; cannot move to ${to}`);
  }
  await tx.insert(schema.bookingStatusHistory).values({
    bookingId,
    fromStatus: cur,
    toStatus: to,
    actorType: actor.type,
    actorId: actor.id ?? null,
    reason: reason ?? null,
    createdAt: sql`clock_timestamp()` as unknown as Date,
  });
  return { from: cur };
}

/** Initial history row when a booking is created. */
export async function recordCreated(tx: Tx, bookingId: string, status: BookingStatus, actor: Actor) {
  await tx.insert(schema.bookingStatusHistory).values({
    bookingId,
    fromStatus: null,
    toStatus: status,
    actorType: actor.type,
    actorId: actor.id ?? null,
    reason: 'Booking created',
    createdAt: sql`clock_timestamp()` as unknown as Date,
  });
}
