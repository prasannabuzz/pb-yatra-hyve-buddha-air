import { randomBytes } from 'node:crypto';
import { and, desc, eq, lt } from 'drizzle-orm';
import type { BookingStatus } from '@eyatra/shared';
import type { AppContext } from '../../context';
import { db, schema } from '../../db/client';
import { AppError, isAppError } from '../../core/errors';
import { logger } from '../../core/logger';
import { transition, type Actor } from '../../core/state-machine';
import type { PaymentInitiation } from '../../integrations/payments/types';
import { getBookingById, getBookingByRef } from '../bookings/booking-view';
import { issueTickets } from '../tickets/ticketing.service';

type PaymentRow = typeof schema.payments.$inferSelect;

const PAYABLE: BookingStatus[] = ['RESERVED', 'PAYMENT_PENDING', 'PAYMENT_FAILED'];

function callbackUrls(ctx: AppContext, gateway: string, merchantReference: string) {
  // Reference in the path: eSewa appends "?data=…" to success_url.
  const base = `${ctx.env.PUBLIC_API_URL}/api/payments/callback/${gateway}/${encodeURIComponent(merchantReference)}`;
  return { successUrl: base, failureUrl: `${base}?result=failure`, cancelUrl: `${base}?result=cancel` };
}

export async function initiatePayment(
  ctx: AppContext,
  reference: string,
  gatewayCode: string,
  actor: Actor,
): Promise<{ paymentId: string; initiation: PaymentInitiation }> {
  await ctx.payments.refresh();
  const gateway = ctx.payments.get(gatewayCode);
  const booking = await getBookingByRef(reference);
  if (!gateway.currencies.includes(booking.currency.toUpperCase())) {
    throw new AppError('PAYMENT_GATEWAY_NOT_CONFIGURED', `${gateway.displayName} cannot take ${booking.currency} payments. Please choose another payment method.`);
  }
  const status = booking.status as BookingStatus;
  if (!PAYABLE.includes(status)) {
    throw new AppError('INVALID_STATE_TRANSITION', `This booking cannot be paid now (${status}).`);
  }
  if (booking.holdExpiresAt && booking.holdExpiresAt.getTime() < Date.now() + 60_000) {
    if (status !== 'PAYMENT_PENDING') {
      await transition(db(), booking.id, status, 'EXPIRED', { type: 'system' }, 'Hold expired before payment').catch(() => undefined);
    }
    throw new AppError('HOLD_EXPIRED', 'Your seat hold has expired. Please search again.');
  }

  // Already paid (e.g. verified in another tab)?
  const [success] = await db()
    .select()
    .from(schema.payments)
    .where(and(eq(schema.payments.bookingId, booking.id), eq(schema.payments.status, 'SUCCESS')));
  if (success) throw new AppError('CONFLICT', 'This booking has already been paid.');

  // Reuse a pending payment on the same gateway; otherwise check the old one before replacing it.
  const [pending] = await db()
    .select()
    .from(schema.payments)
    .where(and(eq(schema.payments.bookingId, booking.id), eq(schema.payments.status, 'PENDING')));
  if (pending) {
    const verified = await verifyPayment(ctx, pending.id, { type: 'system' });
    if (verified.status === 'SUCCESS') throw new AppError('CONFLICT', 'This booking has already been paid.');
    if (verified.status === 'PENDING') {
      if (pending.gateway === gatewayCode) {
        const [ev] = await db()
          .select()
          .from(schema.paymentEvents)
          .where(and(eq(schema.paymentEvents.paymentId, pending.id), eq(schema.paymentEvents.type, 'INITIATED')))
          .orderBy(desc(schema.paymentEvents.createdAt))
          .limit(1);
        if (ev?.payload) return { paymentId: pending.id, initiation: ev.payload as PaymentInitiation };
      }
      // Switching gateway — supersede old attempt. If it later turns out paid, reconciliation flags a refund.
      await db()
        .update(schema.payments)
        .set({ status: 'CANCELLED', failureReason: 'Superseded by new payment attempt', updatedAt: new Date() })
        .where(and(eq(schema.payments.id, pending.id), eq(schema.payments.status, 'PENDING')));
    }
  }

  const merchantReference = `${booking.reference}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const fresh = await getBookingById(booking.id);
  const payment = await db().transaction(async (tx) => {
    const [p] = await tx
      .insert(schema.payments)
      .values({ bookingId: booking.id, gateway: gatewayCode, merchantReference, status: 'PENDING', amount: booking.totalAmount, currency: booking.currency })
      .returning();
    if (fresh.status !== 'PAYMENT_PENDING') {
      await transition(tx, booking.id, fresh.status as BookingStatus, 'PAYMENT_PENDING', actor, `Payment started via ${gatewayCode}`);
    }
    return p;
  });

  let initiation: PaymentInitiation;
  try {
    initiation = await gateway.initiate({
      merchantReference,
      amount: payment.amount,
      currency: payment.currency,
      bookingReference: booking.reference,
      contact: { name: booking.contactName, email: booking.contactEmail, phone: booking.contactPhone },
      bookingId: booking.id,
      ...callbackUrls(ctx, gatewayCode, merchantReference),
    });
  } catch (e) {
    await db().transaction(async (tx) => {
      await tx.update(schema.payments).set({ status: 'FAILED', failureReason: (e as Error).message, updatedAt: new Date() }).where(eq(schema.payments.id, payment.id));
      await transition(tx, booking.id, 'PAYMENT_PENDING', 'PAYMENT_FAILED', { type: 'system' }, 'Gateway initiation failed');
    });
    throw e;
  }
  await db().transaction(async (tx) => {
    if (initiation.gatewayReference) {
      await tx.update(schema.payments).set({ gatewayReference: initiation.gatewayReference }).where(eq(schema.payments.id, payment.id));
    }
    await tx.insert(schema.paymentEvents).values({ paymentId: payment.id, type: 'INITIATED', payload: initiation });
  });
  return { paymentId: payment.id, initiation };
}

/** Gateway redirect back to us. The browser's claims are recorded but never trusted. */
export async function handleCallback(
  ctx: AppContext,
  gatewayCode: string,
  merchantReference: string,
  query: Record<string, unknown>,
): Promise<{ bookingReference: string; status: PaymentRow['status'] }> {
  await ctx.payments.refresh();
  const gateway = ctx.payments.getAny(gatewayCode);
  const [payment] = await db().select().from(schema.payments).where(eq(schema.payments.merchantReference, merchantReference));
  if (!payment || payment.gateway !== gatewayCode) throw new AppError('NOT_FOUND', 'Payment not found');
  const cb = gateway.parseCallback(query);
  await db().insert(schema.paymentEvents).values({
    paymentId: payment.id,
    type: 'CALLBACK',
    payload: { claimedStatus: cb.claimedStatus, signatureValid: cb.signatureValid, gatewayReference: cb.gatewayReference },
  });
  if (cb.signatureValid === false) logger.warn({ paymentId: payment.id }, 'Payment callback signature invalid — ignoring claims');
  if (cb.gatewayReference && !payment.gatewayReference && cb.signatureValid !== false) {
    await db().update(schema.payments).set({ gatewayReference: cb.gatewayReference }).where(eq(schema.payments.id, payment.id));
  }
  let verified = await verifyPayment(ctx, payment.id, { type: 'system' });
  // The customer backed out of the hosted page. We verified with the provider first, so a payment that
  // actually went through is never mislabelled; only a still-unpaid attempt is cancelled (they can retry).
  const backedOut = String(query.result) === 'cancel' || /cancel/i.test(cb.claimedStatus ?? '');
  if (backedOut && verified.status === 'PENDING') {
    verified = await markPaymentFailed(verified, 'Cancelled by customer', { type: 'system' }, 'CANCELLED');
  }
  const booking = await getBookingById(payment.bookingId);
  return { bookingReference: booking.reference, status: verified.status };
}

/**
 * Return to a fixed URL registered with the provider (ConnectIPS): the transaction is identified by what the
 * provider sends back rather than by our URL path.
 */
export async function handleFixedReturn(
  ctx: AppContext,
  gatewayCode: string,
  outcome: 'success' | 'failure',
  query: Record<string, unknown>,
): Promise<{ bookingReference: string; status: PaymentRow['status'] }> {
  const ref = ctx.payments.getAny(gatewayCode).parseCallback(query).merchantReference;
  if (!ref) throw new AppError('NOT_FOUND', 'Payment not found');
  return handleCallback(ctx, gatewayCode, ref, outcome === 'failure' ? { ...query, result: 'failure' } : query);
}

/** Provider-to-server notification. The signature is checked by the gateway; status still comes from `verify`. */
export async function handleWebhook(ctx: AppContext, gatewayCode: string, rawBody: string, headers: Record<string, string | string[] | undefined>): Promise<{ handled: boolean }> {
  await ctx.payments.refresh();
  const gateway = ctx.payments.getAny(gatewayCode);
  if (!gateway.parseWebhook || !gateway.hasCredentials()) throw new AppError('NOT_FOUND', 'Not found');
  const event = await gateway.parseWebhook(rawBody, headers);
  if (!event?.merchantReference) return { handled: false };
  const [payment] = await db().select().from(schema.payments).where(eq(schema.payments.merchantReference, event.merchantReference));
  if (!payment) return { handled: false };
  // Stripe and Bank Card share one Stripe account (and webhook); PayPal only ever carries its own payments.
  const family = (g: string) => (g === 'bankcard' ? 'stripe' : g);
  if (family(payment.gateway) !== family(gatewayCode)) return { handled: false };
  await db().insert(schema.paymentEvents).values({ paymentId: payment.id, type: 'WEBHOOK', payload: { eventType: event.eventType } });
  // A paid superseded/cancelled attempt must still be recorded: reconciliation re-opens it.
  if (payment.status === 'CANCELLED') await reconcileSupersededOne(ctx, payment);
  else await verifyPayment(ctx, payment.id, { type: 'system' });
  return { handled: true };
}

/**
 * Server-to-server verification. Idempotent: an already-final payment is returned as is.
 * On success the booking moves to PAYMENT_SUCCESS and ticket issuance is triggered.
 */
export async function verifyPayment(ctx: AppContext, paymentId: string, actor: Actor): Promise<PaymentRow> {
  const [payment] = await db().select().from(schema.payments).where(eq(schema.payments.id, paymentId));
  if (!payment) throw new AppError('NOT_FOUND', 'Payment not found');
  if (payment.status === 'SUCCESS' || payment.status === 'FAILED' || payment.status === 'REFUNDED') return payment;

  const gateway = ctx.payments.getAny(payment.gateway);
  let result;
  try {
    result = await gateway.verify({
      merchantReference: payment.merchantReference,
      gatewayReference: payment.gatewayReference,
      amount: payment.amount,
      currency: payment.currency,
      bookingId: payment.bookingId,
    });
  } catch (e) {
    await db()
      .update(schema.payments)
      .set({ verificationAttempts: payment.verificationAttempts + 1, updatedAt: new Date() })
      .where(eq(schema.payments.id, payment.id));
    await db().insert(schema.paymentEvents).values({ paymentId: payment.id, type: 'VERIFY_ERROR', payload: { message: (e as Error).message } });
    if (isAppError(e)) return { ...payment, verificationAttempts: payment.verificationAttempts + 1 };
    throw e;
  }
  await db().insert(schema.paymentEvents).values({ paymentId: payment.id, type: 'VERIFIED', payload: { status: result.status, amount: result.amount, message: result.message } });

  if (result.status === 'PENDING') {
    await db()
      .update(schema.payments)
      .set({ verificationAttempts: payment.verificationAttempts + 1, updatedAt: new Date() })
      .where(eq(schema.payments.id, payment.id));
    return (await db().select().from(schema.payments).where(eq(schema.payments.id, payment.id)))[0];
  }

  if (result.status === 'SUCCESS') {
    if (result.amount === null || Math.round(result.amount * 100) < Math.round(payment.amount * 100)) {
      logger.error({ paymentId: payment.id, expected: payment.amount, got: result.amount }, 'Payment amount mismatch');
      return markPaymentFailed(payment, `Amount mismatch: expected ${payment.amount}, gateway reported ${result.amount}`, actor);
    }
    const outcome = await db().transaction(async (tx) => {
      const [already] = await tx
        .select({ id: schema.payments.id })
        .from(schema.payments)
        .where(and(eq(schema.payments.bookingId, payment.bookingId), eq(schema.payments.status, 'SUCCESS')));
      if (already) {
        // Customer paid twice — record and queue a refund for this one.
        await tx
          .update(schema.payments)
          .set({ status: 'REFUNDED', verifiedAmount: result.amount, gatewayReference: result.gatewayReference ?? payment.gatewayReference, verifiedAt: new Date(), failureReason: 'Duplicate payment — refund required', updatedAt: new Date() })
          .where(eq(schema.payments.id, payment.id));
        await tx.insert(schema.refunds).values({ bookingId: payment.bookingId, paymentId: payment.id, status: 'PENDING', amount: result.amount!, reason: 'Duplicate payment' });
        return 'duplicate' as const;
      }
      await tx
        .update(schema.payments)
        .set({ status: 'SUCCESS', verifiedAmount: result.amount, gatewayReference: result.gatewayReference ?? payment.gatewayReference, verifiedAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.payments.id, payment.id));
      const [b] = await tx.select({ status: schema.bookings.status }).from(schema.bookings).where(eq(schema.bookings.id, payment.bookingId));
      const from = b.status as BookingStatus;
      if (['PAYMENT_PENDING', 'PAYMENT_FAILED', 'EXPIRED', 'RESERVED'].includes(from)) {
        if (from === 'RESERVED') {
          await transition(tx, payment.bookingId, 'RESERVED', 'PAYMENT_PENDING', actor, 'Late payment verification');
          await transition(tx, payment.bookingId, 'PAYMENT_PENDING', 'PAYMENT_SUCCESS', actor, `Verified with ${payment.gateway}`);
        } else {
          await transition(tx, payment.bookingId, from, 'PAYMENT_SUCCESS', actor, `Verified with ${payment.gateway}`);
        }
        return 'paid' as const;
      }
      if (from === 'CANCELLED') {
        await transition(tx, payment.bookingId, 'CANCELLED', 'REFUND_PENDING', actor, 'Paid after cancellation');
        await tx.insert(schema.refunds).values({ bookingId: payment.bookingId, paymentId: payment.id, status: 'PENDING', amount: result.amount!, reason: 'Payment received after cancellation' });
      }
      return 'recorded' as const;
    });
    if (outcome === 'paid') {
      // Fire-and-forget; reconciliation worker retries if this process dies.
      void issueTickets(ctx, payment.bookingId, { type: 'system' }).catch((e) => logger.error({ err: e, bookingId: payment.bookingId }, 'Issuance after payment failed'));
    }
    return (await db().select().from(schema.payments).where(eq(schema.payments.id, payment.id)))[0];
  }

  return markPaymentFailed(payment, result.message ?? 'Payment failed', actor);
}

async function markPaymentFailed(payment: PaymentRow, reason: string, actor: Actor, status: 'FAILED' | 'CANCELLED' = 'FAILED'): Promise<PaymentRow> {
  await db().transaction(async (tx) => {
    await tx
      .update(schema.payments)
      .set({ status, failureReason: reason, updatedAt: new Date() })
      .where(and(eq(schema.payments.id, payment.id), eq(schema.payments.status, 'PENDING')));
    const [b] = await tx.select({ status: schema.bookings.status }).from(schema.bookings).where(eq(schema.bookings.id, payment.bookingId));
    const [otherPending] = await tx
      .select({ id: schema.payments.id })
      .from(schema.payments)
      .where(and(eq(schema.payments.bookingId, payment.bookingId), eq(schema.payments.status, 'PENDING')));
    if (b.status === 'PAYMENT_PENDING' && !otherPending) {
      await transition(tx, payment.bookingId, 'PAYMENT_PENDING', 'PAYMENT_FAILED', actor, reason);
    }
  });
  return (await db().select().from(schema.payments).where(eq(schema.payments.id, payment.id)))[0];
}

/** Re-verify the latest pending payment for a booking (customer "I've paid" / page poll). */
export async function verifyLatestForBooking(ctx: AppContext, reference: string) {
  const b = await getBookingByRef(reference);
  const pendings = await db()
    .select()
    .from(schema.payments)
    .where(and(eq(schema.payments.bookingId, b.id), eq(schema.payments.status, 'PENDING')));
  for (const p of pendings) await verifyPayment(ctx, p.id, { type: 'system' });
}

/** Reconciliation: verify pending payments older than `olderThanMs`; also re-check superseded ones. */
export async function reconcilePayments(ctx: AppContext, olderThanMs = 2 * 60_000): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMs);
  const rows = await db()
    .select({ id: schema.payments.id, status: schema.payments.status })
    .from(schema.payments)
    .where(and(eq(schema.payments.status, 'PENDING'), lt(schema.payments.createdAt, cutoff)));
  for (const r of rows) {
    try {
      await verifyPayment(ctx, r.id, { type: 'system' });
    } catch (e) {
      logger.warn({ err: e, paymentId: r.id }, 'Payment reconciliation failed');
    }
  }
  // Superseded (CANCELLED) attempts from the last 2h: did the customer pay anyway?
  const superseded = await db()
    .select()
    .from(schema.payments)
    .where(and(eq(schema.payments.status, 'CANCELLED'), lt(schema.payments.createdAt, cutoff)));
  for (const p of superseded) {
    if (Date.now() - p.createdAt.getTime() > 2 * 3600_000) continue;
    try {
      await reconcileSupersededOne(ctx, p);
    } catch (e) {
      logger.warn({ err: e, paymentId: p.id }, 'Superseded payment check failed');
    }
  }
  return rows.length;
}

/** A cancelled/superseded attempt: did the customer pay anyway? If so re-open it so verification records it. */
async function reconcileSupersededOne(ctx: AppContext, p: PaymentRow) {
  const r = await ctx.payments.getAny(p.gateway).verify({ merchantReference: p.merchantReference, gatewayReference: p.gatewayReference, amount: p.amount, currency: p.currency, bookingId: p.bookingId });
  if (r.status !== 'SUCCESS') return;
  await db().update(schema.payments).set({ status: 'PENDING' }).where(and(eq(schema.payments.id, p.id), eq(schema.payments.status, 'CANCELLED'))).catch(async () => {
    // A pending payment already exists — treat as duplicate requiring refund.
    await db().update(schema.payments).set({ status: 'REFUNDED', failureReason: 'Paid superseded attempt — refund required', verifiedAmount: r.amount }).where(eq(schema.payments.id, p.id));
    await db().insert(schema.refunds).values({ bookingId: p.bookingId, paymentId: p.id, status: 'PENDING', amount: r.amount ?? p.amount, reason: 'Paid superseded payment attempt' });
  });
  await verifyPayment(ctx, p.id, { type: 'system' });
}
