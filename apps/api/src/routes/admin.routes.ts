import { Router, type Request } from 'express';
import { and, asc, desc, eq, gte, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { limiter } from '../core/rate-limit';
import { ADMIN_ROLES, BOOKING_STATUSES, type BookingStatus } from '@eyatra/shared';
import { db, schema } from '../db/client';
import { AppError } from '../core/errors';
import { asyncHandler, audit, parse } from '../core/http';
import { maskValue } from '../core/mask';
import { transition } from '../core/state-machine';
import { ADMIN_COOKIE, hashPassword, issueAdminSession, requireAdmin, verifyPassword } from '../modules/auth/auth';
import { syncAirports } from '../modules/airports/airports.service';
import { getBookingByRef, toSummary } from '../modules/bookings/booking-view';
import { GATEWAY_DEFS, GATEWAY_ORDER } from '../integrations/payments/settings';
import { verifyPayment } from '../modules/payments/payment.service';
import { issueTickets, reconcileIssuance } from '../modules/tickets/ticketing.service';
import { runJobsOnce } from '../modules/jobs/reconciliation.job';
import { bookingRows, bookingsDaily, emailFromCustomerId, getCustomer, listCustomers, paymentStatusCondition, report, ticketStatusCondition } from '../modules/admin/admin-queries';

const page = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) });

export function adminRoutes(): Router {
  const r = Router();
  const loginLimiter = limiter(15 * 60_000, 10);

  // ---------------- auth
  r.post(
    '/auth/login',
    loginLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(128) }), req.body);
      const [a] = await db().select().from(schema.adminUsers).where(eq(schema.adminUsers.email, body.email));
      if (a?.lockedUntil && a.lockedUntil > new Date()) throw new AppError('UNAUTHORIZED', 'Account temporarily locked. Try again later.');
      if (!a || !a.isActive || !(await verifyPassword(body.password, a.passwordHash))) {
        if (a) {
          const failed = a.failedLogins + 1;
          await db()
            .update(schema.adminUsers)
            .set({ failedLogins: failed, lockedUntil: failed >= 5 ? new Date(Date.now() + 15 * 60_000) : null })
            .where(eq(schema.adminUsers.id, a.id));
        }
        await audit(req, 'admin.login_failed', undefined, { email: maskValue(body.email) });
        throw new AppError('UNAUTHORIZED', 'Incorrect email or password');
      }
      await db().update(schema.adminUsers).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(schema.adminUsers.id, a.id));
      issueAdminSession(res, req.ctx, { id: a.id, email: a.email, role: a.role as (typeof ADMIN_ROLES)[number] });
      req.admin = { sub: a.id, email: a.email, role: a.role as never, kind: 'admin' };
      await audit(req, 'admin.login');
      res.json({ admin: { id: a.id, email: a.email, fullName: a.fullName, role: a.role } });
    }),
  );

  r.post('/auth/logout', (req, res) => {
    res.clearCookie(ADMIN_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  r.get(
    '/auth/me',
    requireAdmin(),
    asyncHandler(async (req, res) => {
      const [a] = await db().select().from(schema.adminUsers).where(eq(schema.adminUsers.id, req.admin!.sub));
      res.json({ admin: { id: a.id, email: a.email, fullName: a.fullName, role: a.role } });
    }),
  );

  // Everything below requires an admin session.
  r.use(requireAdmin());

  // ---------------- dashboard
  r.get(
    '/dashboard',
    asyncHandler(async (req, res) => {
      const startOfDay = new Date(new Date(Date.now() + 5.75 * 3600_000).toISOString().slice(0, 10) + 'T00:00:00+05:45');
      const d30 = new Date(Date.now() - 30 * 86400_000);
      const byStatus = await db()
        .select({ status: schema.bookings.status, count: sql<number>`count(*)::int` })
        .from(schema.bookings)
        .groupBy(schema.bookings.status);
      const counts = Object.fromEntries(byStatus.map((s) => [s.status, s.count])) as Record<string, number>;
      const total = byStatus.reduce((s, x) => s + x.count, 0);
      const [today] = await db()
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.bookings)
        .where(gte(schema.bookings.createdAt, startOfDay));
      // NPR and USD are never summed together.
      const revenue = async (since: Date, currency = 'NPR') =>
        (
          await db()
            .select({
              gross: sql<number>`coalesce(sum(${schema.payments.verifiedAmount}),0)::float`,
              count: sql<number>`count(*)::int`,
            })
            .from(schema.payments)
            .where(and(eq(schema.payments.status, 'SUCCESS'), eq(schema.payments.currency, currency), gte(schema.payments.verifiedAt, since)))
        )[0];
      const [netOwed] = await db()
        .select({
          net: sql<number>`coalesce(sum(${schema.bookings.netFareTotal}),0)::float`,
          fees: sql<number>`coalesce(sum(${schema.bookings.serviceFeeTotal}),0)::float`,
        })
        .from(schema.bookings)
        .where(and(eq(schema.bookings.status, 'TICKETED'), eq(schema.bookings.currency, 'NPR'), gte(schema.bookings.createdAt, d30)));
      const [pendingPayments] = await db()
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.payments)
        .where(eq(schema.payments.status, 'PENDING'));
      const [apiFailures] = await db()
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.apiTransactions)
        .where(and(sql`${schema.apiTransactions.outcome} <> 'SUCCESS'`, gte(schema.apiTransactions.createdAt, new Date(Date.now() - 86400_000))));
      const daily = await db()
        .select({
          day: sql<string>`to_char(${schema.payments.verifiedAt} at time zone 'Asia/Kathmandu', 'YYYY-MM-DD')`,
          amount: sql<number>`sum(${schema.payments.verifiedAmount})::float`,
          count: sql<number>`count(*)::int`,
        })
        .from(schema.payments)
        .where(and(eq(schema.payments.status, 'SUCCESS'), eq(schema.payments.currency, 'NPR'), gte(schema.payments.verifiedAt, new Date(Date.now() - 14 * 86400_000))))
        .groupBy(sql`1`)
        .orderBy(sql`1`);
      const sum = (...k: BookingStatus[]) => k.reduce((s, x) => s + (counts[x] ?? 0), 0);
      res.json({
        totals: {
          bookings: total,
          today: today.count,
          pendingReservations: sum('PASSENGER_DETAILS_SUBMITTED', 'RESERVATION_PENDING'),
          confirmedReservations: sum('RESERVED', 'PAYMENT_PENDING', 'PAYMENT_FAILED'),
          paidAwaitingTicket: sum('PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING'),
          ticketed: sum('TICKETED'),
          failed: sum('FAILED', 'TICKETING_FAILED'),
          needsAttention: sum('TICKETING_FAILED', 'CANCELLATION_REQUESTED', 'REFUND_PENDING'),
          pendingPayments: pendingPayments.count,
          apiFailures24h: apiFailures.count,
          cancelled: sum('CANCELLATION_REQUESTED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED'),
        },
        byStatus: counts,
        revenue: {
          today: await revenue(startOfDay),
          last30Days: await revenue(d30),
          usdToday: await revenue(startOfDay, 'USD'),
          usd30Days: await revenue(d30, 'USD'),
          ticketedNetFare30d: netOwed.net,
          serviceFees30d: netOwed.fees,
          daily,
        },
        bookingsDaily: await bookingsDaily(30),
      });
    }),
  );

  // ---------------- bookings
  r.get(
    '/bookings',
    asyncHandler(async (req, res) => {
      const q = parse(
        page.extend({
          q: z.string().trim().max(80).optional(),
          /** One status or a comma-separated list. */
          status: z
            .string()
            .optional()
            .transform((v) => (v ? v.split(',').filter(Boolean) : []))
            .pipe(z.array(z.enum(BOOKING_STATUSES)).max(BOOKING_STATUSES.length)),
          travelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          departFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          paymentStatus: z.enum(['SUCCESS', 'PENDING', 'FAILED', 'CANCELLED', 'REFUNDED', 'NONE']).optional(),
          ticketStatus: z.enum(['ISSUED', 'PENDING', 'FAILED', 'VOID', 'NONE']).optional(),
          sort: z.enum(['created', 'departure']).default('created'),
        }),
        req.query,
      );
      const where: SQL[] = [];
      if (q.status.length) where.push(inArray(schema.bookings.status, q.status));
      const segmentsWhere = (c: SQL) => inArray(schema.bookings.id, db().select({ id: schema.bookingSegments.bookingId }).from(schema.bookingSegments).where(c));
      if (q.travelDate) where.push(segmentsWhere(eq(schema.bookingSegments.departureDate, q.travelDate)));
      if (q.departFrom) where.push(segmentsWhere(and(eq(schema.bookingSegments.direction, 'OUTBOUND'), gte(schema.bookingSegments.departureDate, q.departFrom))!));
      if (q.paymentStatus) where.push(paymentStatusCondition(q.paymentStatus));
      if (q.ticketStatus) where.push(ticketStatusCondition(q.ticketStatus));
      if (q.q) {
        const term = q.q.toUpperCase();
        const like = `%${q.q.replace(/[%_]/g, '')}%`;
        where.push(
          or(
            eq(schema.bookings.reference, term),
            eq(schema.bookings.pnr, term),
            ilike(schema.bookings.contactEmail, like),
            ilike(schema.bookings.contactName, like),
            inArray(
              schema.bookings.id,
              db()
                .select({ id: schema.bookingPassengers.bookingId })
                .from(schema.bookingPassengers)
                .where(or(ilike(schema.bookingPassengers.firstName, like), ilike(schema.bookingPassengers.lastName, like), ilike(sql`${schema.bookingPassengers.firstName} || ' ' || ${schema.bookingPassengers.lastName}`, like))),
            ),
            inArray(schema.bookings.id, db().select({ id: schema.tickets.bookingId }).from(schema.tickets).where(eq(schema.tickets.ticketNumber, term))),
          )!,
        );
      }
      const cond = where.length ? and(...where) : undefined;
      const [{ count }] = await db().select({ count: sql<number>`count(*)::int` }).from(schema.bookings).where(cond);
      const bookings = await bookingRows({ where: cond, orderBy: q.sort, limit: q.pageSize, offset: (q.page - 1) * q.pageSize });
      res.json({ total: count, page: q.page, pageSize: q.pageSize, bookings });
    }),
  );

  r.get(
    '/bookings/:ref',
    asyncHandler(async (req, res) => {
      const b = await getBookingByRef(String(req.params.ref));
      const [history, apiCalls, paymentEvents, reservations, notifications, cancellations, refunds] = await Promise.all([
        db().select().from(schema.bookingStatusHistory).where(eq(schema.bookingStatusHistory.bookingId, b.id)).orderBy(asc(schema.bookingStatusHistory.createdAt)),
        db().select().from(schema.apiTransactions).where(eq(schema.apiTransactions.bookingId, b.id)).orderBy(desc(schema.apiTransactions.createdAt)).limit(100),
        db()
          .select({ e: schema.paymentEvents })
          .from(schema.paymentEvents)
          .innerJoin(schema.payments, eq(schema.payments.id, schema.paymentEvents.paymentId))
          .where(eq(schema.payments.bookingId, b.id))
          .orderBy(asc(schema.paymentEvents.createdAt)),
        db().select().from(schema.reservations).where(eq(schema.reservations.bookingId, b.id)),
        db().select().from(schema.notifications).where(eq(schema.notifications.bookingId, b.id)),
        db().select().from(schema.cancellations).where(eq(schema.cancellations.bookingId, b.id)),
        db().select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id)),
      ]);
      const payments = await db().select().from(schema.payments).where(eq(schema.payments.bookingId, b.id)).orderBy(desc(schema.payments.createdAt));
      await audit(req, 'admin.booking.view', { type: 'booking', id: b.id });
      res.json({
        booking: await toSummary(req.ctx, b),
        internal: {
          id: b.id,
          provider: b.provider,
          providerTransactionId: b.providerTransactionId,
          netFareTotal: b.netFareTotal,
          serviceFeeTotal: b.serviceFeeTotal,
          ticketingAttempts: b.ticketingAttempts,
          reconcileAttempts: b.reconcileAttempts,
          lastError: b.lastError,
          updatedAt: b.updatedAt,
        },
        history,
        payments: payments.map((p) => ({ ...p, events: paymentEvents.filter((x) => x.e.paymentId === p.id).map((x) => x.e) })),
        reservations,
        apiCalls,
        notifications,
        cancellations,
        refunds,
      });
    }),
  );

  r.post(
    '/bookings/:ref/reconcile',
    requireAdmin('OPERATIONS', 'FINANCE'),
    asyncHandler(async (req, res) => {
      const b = await getBookingByRef(String(req.params.ref));
      const actor = { type: 'admin' as const, id: req.admin!.sub };
      const pending = await db().select().from(schema.payments).where(and(eq(schema.payments.bookingId, b.id), eq(schema.payments.status, 'PENDING')));
      for (const p of pending) await verifyPayment(req.ctx, p.id, actor);
      const status = await reconcileIssuance(req.ctx, b.id, actor);
      await audit(req, 'admin.booking.reconcile', { type: 'booking', id: b.id }, { status });
      res.json({ booking: await toSummary(req.ctx, await getBookingByRef(b.reference)) });
    }),
  );

  r.post(
    '/bookings/:ref/retry-ticketing',
    requireAdmin('OPERATIONS'),
    asyncHandler(async (req, res) => {
      const b = await getBookingByRef(String(req.params.ref));
      if (b.status !== 'TICKETING_FAILED') throw new AppError('INVALID_STATE_TRANSITION', 'Only failed ticketing can be retried');
      await issueTickets(req.ctx, b.id, { type: 'admin', id: req.admin!.sub });
      await audit(req, 'admin.booking.retry_ticketing', { type: 'booking', id: b.id });
      res.json({ booking: await toSummary(req.ctx, await getBookingByRef(b.reference)) });
    }),
  );

  /** Ticketing failed and won't be retried → refund the customer. */
  r.post(
    '/bookings/:ref/start-refund',
    requireAdmin('OPERATIONS', 'FINANCE'),
    asyncHandler(async (req, res) => {
      const b = await getBookingByRef(String(req.params.ref));
      const { amount, reason } = parse(z.object({ amount: z.number().positive().optional(), reason: z.string().trim().min(3).max(500) }), req.body);
      const [paid] = await db().select().from(schema.payments).where(and(eq(schema.payments.bookingId, b.id), eq(schema.payments.status, 'SUCCESS')));
      if (!paid) throw new AppError('CONFLICT', 'No successful payment to refund');
      const refundAmount = amount ?? paid.verifiedAmount ?? paid.amount;
      if (refundAmount > (paid.verifiedAmount ?? paid.amount)) throw new AppError('VALIDATION_ERROR', 'Refund cannot exceed amount paid');
      await db().transaction(async (tx) => {
        await transition(tx, b.id, ['TICKETING_FAILED', 'CANCELLED', 'EXPIRED'], 'REFUND_PENDING', { type: 'admin', id: req.admin!.sub }, reason);
        await tx.insert(schema.refunds).values({ bookingId: b.id, paymentId: paid.id, status: 'PENDING', amount: refundAmount, reason });
      });
      await audit(req, 'admin.refund.start', { type: 'booking', id: b.id }, { amount: refundAmount });
      res.json({ booking: await toSummary(req.ctx, await getBookingByRef(b.reference)) });
    }),
  );

  /** Resolve a customer cancellation request after handling it with the airline offline. */
  r.post(
    '/bookings/:ref/cancellation',
    requireAdmin('OPERATIONS'),
    asyncHandler(async (req, res) => {
      const b = await getBookingByRef(String(req.params.ref));
      const body = parse(
        z.object({ approve: z.boolean(), note: z.string().trim().min(3).max(1000), refundAmount: z.number().min(0).optional() }),
        req.body,
      );
      const [open] = await db().select().from(schema.cancellations).where(and(eq(schema.cancellations.bookingId, b.id), eq(schema.cancellations.status, 'REQUESTED')));
      if (!open) throw new AppError('CONFLICT', 'No open cancellation request');
      const actor = { type: 'admin' as const, id: req.admin!.sub };
      await db().transaction(async (tx) => {
        await tx
          .update(schema.cancellations)
          .set({ status: body.approve ? 'APPROVED' : 'REJECTED', resolutionNote: body.note, resolvedBy: req.admin!.sub, resolvedAt: new Date() })
          .where(eq(schema.cancellations.id, open.id));
        if (!body.approve) {
          await transition(tx, b.id, 'CANCELLATION_REQUESTED', 'TICKETED', actor, `Cancellation rejected: ${body.note}`);
          return;
        }
        await transition(tx, b.id, 'CANCELLATION_REQUESTED', 'CANCELLED', actor, `Cancelled with airline: ${body.note}`);
        await tx.update(schema.tickets).set({ status: 'VOID' }).where(eq(schema.tickets.bookingId, b.id));
        if (body.refundAmount && body.refundAmount > 0) {
          const [paid] = await tx.select().from(schema.payments).where(and(eq(schema.payments.bookingId, b.id), eq(schema.payments.status, 'SUCCESS')));
          if (!paid || body.refundAmount > (paid.verifiedAmount ?? paid.amount)) throw new AppError('VALIDATION_ERROR', 'Refund exceeds amount paid');
          await transition(tx, b.id, 'CANCELLED', 'REFUND_PENDING', actor, 'Refund due after cancellation');
          await tx.insert(schema.refunds).values({ bookingId: b.id, paymentId: paid.id, status: 'PENDING', amount: body.refundAmount, reason: 'Customer cancellation' });
        }
      });
      await audit(req, 'admin.cancellation.resolve', { type: 'booking', id: b.id }, { approve: body.approve });
      res.json({ booking: await toSummary(req.ctx, await getBookingByRef(b.reference)) });
    }),
  );

  // ---------------- refunds (finance)
  r.get(
    '/refunds',
    asyncHandler(async (req, res) => {
      const rows = await db()
        .select({ refund: schema.refunds, reference: schema.bookings.reference, gateway: schema.payments.gateway, merchantReference: schema.payments.merchantReference })
        .from(schema.refunds)
        .innerJoin(schema.bookings, eq(schema.bookings.id, schema.refunds.bookingId))
        .leftJoin(schema.payments, eq(schema.payments.id, schema.refunds.paymentId))
        .orderBy(desc(schema.refunds.createdAt))
        .limit(200);
      res.json({ refunds: rows });
    }),
  );

  r.post(
    '/refunds/:id/process',
    requireAdmin('FINANCE'),
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ gatewayReference: z.string().trim().min(3).max(100) }), req.body);
      const id = parse(z.string().uuid(), req.params.id);
      const [rf] = await db().select().from(schema.refunds).where(eq(schema.refunds.id, id));
      if (!rf || rf.status !== 'PENDING') throw new AppError('CONFLICT', 'Refund is not pending');
      await db().transaction(async (tx) => {
        await tx
          .update(schema.refunds)
          .set({ status: 'PROCESSED', gatewayReference: body.gatewayReference, processedBy: req.admin!.sub, processedAt: new Date() })
          .where(and(eq(schema.refunds.id, id), eq(schema.refunds.status, 'PENDING')));
        const [b] = await tx.select().from(schema.bookings).where(eq(schema.bookings.id, rf.bookingId));
        if (b.status === 'REFUND_PENDING') {
          await transition(tx, b.id, 'REFUND_PENDING', 'REFUNDED', { type: 'admin', id: req.admin!.sub }, `Refund processed (${body.gatewayReference})`);
        }
      });
      await audit(req, 'admin.refund.process', { type: 'refund', id }, { gatewayReference: body.gatewayReference });
      res.json({ ok: true });
    }),
  );

  // ---------------- payment gateway management
  // Reads are open to any admin; writes (which handle credentials) are Super Admin only. Secrets are write-only:
  // responses say whether a secret is set, never what it is.
  const gatewayView = (req: Request, code: string) => req.ctx.payments.settings.view(code, req.ctx.env.PUBLIC_API_URL);
  r.get(
    '/payment-gateways',
    asyncHandler(async (req, res) => {
      await req.ctx.payments.settings.load();
      res.json({ gateways: GATEWAY_ORDER.map((c) => gatewayView(req, c)), simulatedGateway: req.ctx.payments.all().some((g) => g.code === 'dev') });
    }),
  );
  const gatewayEnvValues = z.record(z.string().max(60), z.string().max(8000).nullable());
  r.put(
    '/payment-gateways/:code',
    requireAdmin('SUPER_ADMIN'),
    asyncHandler(async (req, res) => {
      const code = String(req.params.code);
      if (!GATEWAY_DEFS[code]) throw new AppError('NOT_FOUND', 'Unknown payment gateway');
      const body = parse(
        z.object({
          enabled: z.boolean().optional(),
          environment: z.enum(['sandbox', 'production']).optional(),
          common: z.record(z.string().max(60), z.union([z.string().max(200), z.array(z.string().max(40)).max(20)])).optional(),
          sandbox: gatewayEnvValues.optional(),
          production: gatewayEnvValues.optional(),
        }),
        req.body,
      );
      const { changed } = await req.ctx.payments.settings.save(code, body, req.admin!.sub);
      // Field names only — never values.
      await audit(req, 'admin.payment_gateway.update', { type: 'payment_gateway', id: code }, { changed, enabled: body.enabled, environment: body.environment });
      res.json({ gateway: gatewayView(req, code) });
    }),
  );

  // ---------------- payments
  r.get(
    '/payments',
    asyncHandler(async (req, res) => {
      const q = parse(
        page.extend({
          status: z.enum(['PENDING', 'SUCCESS', 'FAILED', 'CANCELLED', 'REFUNDED']).optional(),
          gateway: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,20}$/).optional(),
          q: z.string().trim().max(80).optional(),
        }),
        req.query,
      );
      const where: SQL[] = [];
      if (q.status) where.push(eq(schema.payments.status, q.status));
      if (q.gateway) where.push(eq(schema.payments.gateway, q.gateway));
      if (q.q) {
        const like = `%${q.q.replace(/[%_]/g, '')}%`;
        where.push(
          or(
            eq(schema.bookings.reference, q.q.toUpperCase()),
            ilike(schema.payments.merchantReference, like),
            ilike(schema.payments.gatewayReference, like),
            ilike(schema.bookings.contactName, like),
            ilike(schema.bookings.contactEmail, like),
          )!,
        );
      }
      const cond = where.length ? and(...where) : undefined;
      const [{ count }] = await db()
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.payments)
        .innerJoin(schema.bookings, eq(schema.bookings.id, schema.payments.bookingId))
        .where(cond);
      const rows = await db()
        .select({ payment: schema.payments, reference: schema.bookings.reference, customer: schema.bookings.contactName })
        .from(schema.payments)
        .innerJoin(schema.bookings, eq(schema.bookings.id, schema.payments.bookingId))
        .where(cond)
        .orderBy(desc(schema.payments.createdAt))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      const refunds = rows.length
        ? await db()
            .select({ paymentId: schema.refunds.paymentId, status: schema.refunds.status, amount: schema.refunds.amount, createdAt: schema.refunds.createdAt })
            .from(schema.refunds)
            .where(inArray(schema.refunds.paymentId, rows.map((x) => x.payment.id)))
            .orderBy(desc(schema.refunds.createdAt))
        : [];
      res.json({
        total: count,
        payments: rows.map((x) => {
          const rf = refunds.find((r) => r.paymentId === x.payment.id);
          return { ...x, refund: rf ? { status: rf.status, amount: rf.amount } : null };
        }),
      });
    }),
  );

  // ---------------- customers
  r.get(
    '/customers',
    asyncHandler(async (req, res) => {
      const q = parse(page.extend({ q: z.string().trim().max(80).optional(), segment: z.enum(['registered', 'guest', 'frequent']).optional() }), req.query);
      res.json(await listCustomers(q));
    }),
  );

  r.get(
    '/customers/:id',
    asyncHandler(async (req, res) => {
      const email = emailFromCustomerId(String(req.params.id));
      const out = email ? await getCustomer(email) : null;
      if (!out) throw new AppError('NOT_FOUND', 'Customer not found');
      await audit(req, 'admin.customer.view', { type: 'customer', id: String(req.params.id).slice(0, 60) });
      res.json(out);
    }),
  );

  // ---------------- reports
  r.get(
    '/reports',
    requireAdmin('SUPER_ADMIN', 'OPERATIONS', 'FINANCE'),
    asyncHandler(async (req, res) => {
      const { days } = parse(z.object({ days: z.coerce.number().int().min(7).max(90).default(30) }), req.query);
      res.json(await report(days));
    }),
  );

  // ---------------- integration monitoring
  r.get(
    '/api-logs',
    asyncHandler(async (req, res) => {
      const q = parse(
        page.extend({
          provider: z.string().max(40).optional(),
          operation: z.string().max(40).optional(),
          outcome: z.enum(['SUCCESS', 'HTTP_ERROR', 'TIMEOUT', 'NETWORK_ERROR', 'INVALID_RESPONSE', 'AUTH_FAILED', 'FAILED']).optional(),
        }),
        req.query,
      );
      const where: SQL[] = [];
      if (q.provider) where.push(eq(schema.apiTransactions.provider, q.provider));
      if (q.operation) where.push(eq(schema.apiTransactions.operation, q.operation));
      if (q.outcome === 'FAILED') where.push(sql`${schema.apiTransactions.outcome} <> 'SUCCESS'`);
      else if (q.outcome) where.push(eq(schema.apiTransactions.outcome, q.outcome));
      const cond = where.length ? and(...where) : undefined;
      const [{ count }] = await db().select({ count: sql<number>`count(*)::int` }).from(schema.apiTransactions).where(cond);
      const rows = await db()
        .select()
        .from(schema.apiTransactions)
        .where(cond)
        .orderBy(desc(schema.apiTransactions.createdAt))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      const summary = await db()
        .select({
          provider: schema.apiTransactions.provider,
          operation: schema.apiTransactions.operation,
          outcome: schema.apiTransactions.outcome,
          count: sql<number>`count(*)::int`,
          avgMs: sql<number>`coalesce(avg(${schema.apiTransactions.durationMs}),0)::int`,
        })
        .from(schema.apiTransactions)
        .where(gte(schema.apiTransactions.createdAt, new Date(Date.now() - 86400_000)))
        .groupBy(schema.apiTransactions.provider, schema.apiTransactions.operation, schema.apiTransactions.outcome);
      res.json({ total: count, logs: rows, summary24h: summary });
    }),
  );

  r.get(
    '/audit-logs',
    requireAdmin('SUPER_ADMIN'),
    asyncHandler(async (req, res) => {
      const q = parse(page, req.query);
      const rows = await db().select().from(schema.auditLogs).orderBy(desc(schema.auditLogs.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
      res.json({ logs: rows });
    }),
  );

  // ---------------- system
  r.get('/system', (req, res) => {
    const ctx = req.ctx;
    res.json({
      nodeEnv: ctx.env.NODE_ENV,
      airlines: ctx.airlines.all().map((p) => ({ code: p.code, name: p.airlineName, configured: p.isConfigured(), environment: p.environment(), capabilities: p.capabilities })),
      paymentGateways: ctx.payments.all().map((g) => ({ code: g.code, name: g.displayName, configured: g.isConfigured(), environment: g.environment() })),
      email: { configured: ctx.mailer.isConfigured() },
      jobs: { enabled: ctx.env.JOBS_ENABLED, intervalSeconds: ctx.env.JOBS_INTERVAL_SECONDS },
      pricing: {
        commissionAdult: ctx.env.FARE_COMMISSION_ADULT_NPR,
        commissionChild: ctx.env.FARE_COMMISSION_CHILD_NPR,
        serviceFeePerPax: ctx.env.PLATFORM_SERVICE_FEE_NPR,
        commissionAdultUsd: ctx.env.FARE_COMMISSION_ADULT_USD,
        commissionChildUsd: ctx.env.FARE_COMMISSION_CHILD_USD,
        serviceFeePerPaxUsd: ctx.env.PLATFORM_SERVICE_FEE_USD,
        gstSectors: ctx.env.BUDDHA_AIR_GST_SECTORS,
      },
    });
  });

  r.post(
    '/system/sync-airports',
    requireAdmin('OPERATIONS'),
    asyncHandler(async (req, res) => {
      const out = await syncAirports(req.ctx);
      await audit(req, 'admin.airports.sync', undefined, out);
      res.json(out);
    }),
  );

  r.post(
    '/system/run-jobs',
    requireAdmin('OPERATIONS'),
    asyncHandler(async (req, res) => {
      const out = await runJobsOnce(req.ctx);
      await audit(req, 'admin.jobs.run', undefined, out);
      res.json(out);
    }),
  );

  // ---------------- admin users
  r.get(
    '/users',
    requireAdmin('SUPER_ADMIN'),
    asyncHandler(async (req, res) => {
      const rows = await db()
        .select({ id: schema.adminUsers.id, email: schema.adminUsers.email, fullName: schema.adminUsers.fullName, role: schema.adminUsers.role, isActive: schema.adminUsers.isActive, lastLoginAt: schema.adminUsers.lastLoginAt })
        .from(schema.adminUsers)
        .orderBy(asc(schema.adminUsers.email));
      res.json({ users: rows });
    }),
  );

  r.post(
    '/users',
    requireAdmin('SUPER_ADMIN'),
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({ email: z.string().trim().toLowerCase().email(), fullName: z.string().trim().min(2).max(120), role: z.enum(ADMIN_ROLES), password: z.string().min(12).max(128) }),
        req.body,
      );
      const [exists] = await db().select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(eq(schema.adminUsers.email, body.email));
      if (exists) throw new AppError('CONFLICT', 'Admin with this email exists');
      const [a] = await db()
        .insert(schema.adminUsers)
        .values({ email: body.email, fullName: body.fullName, role: body.role, passwordHash: await hashPassword(body.password) })
        .returning({ id: schema.adminUsers.id });
      await audit(req, 'admin.user.create', { type: 'admin_user', id: a.id }, { role: body.role });
      res.status(201).json({ id: a.id });
    }),
  );

  r.patch(
    '/users/:id',
    requireAdmin('SUPER_ADMIN'),
    asyncHandler(async (req, res) => {
      const id = parse(z.string().uuid(), req.params.id);
      const body = parse(z.object({ role: z.enum(ADMIN_ROLES).optional(), isActive: z.boolean().optional() }), req.body);
      if (id === req.admin!.sub) throw new AppError('CONFLICT', 'You cannot change your own role or status');
      await db().update(schema.adminUsers).set({ ...body, updatedAt: new Date() }).where(eq(schema.adminUsers.id, id));
      await audit(req, 'admin.user.update', { type: 'admin_user', id }, body);
      res.json({ ok: true });
    }),
  );

  return r;
}
