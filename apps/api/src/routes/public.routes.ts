import { Router, type Request } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { limiter } from '../core/rate-limit';
import { db, schema } from '../db/client';
import { AppError } from '../core/errors';
import { asyncHandler, audit, parse } from '../core/http';
import {
  CUSTOMER_COOKIE,
  grantBookingAccess,
  hashPassword,
  issueCustomerSession,
  readBookingAccess,
  requireCustomer,
  verifyPassword,
} from '../modules/auth/auth';
import { requestPasswordReset, resetPassword, RESET_CODE_TTL_MIN, verifyResetCode } from '../modules/auth/password-reset';
import { listAirports } from '../modules/airports/airports.service';
import { cancelBooking, createBooking, reserveBooking } from '../modules/bookings/booking.service';
import { getBookingByRef, toSummary, type BookingRow } from '../modules/bookings/booking-view';
import { contactSchema, passengerSchema } from '../modules/bookings/passenger-validation';
import { handleCallback, handleFixedReturn, handleWebhook, initiatePayment, verifyLatestForBooking } from '../modules/payments/payment.service';
import { searchFlights } from '../modules/search/search.service';
import { renderETicket } from '../modules/tickets/eticket-pdf';
import { DevGateway } from '../integrations/payments/dev.gateway';
import { BankCardGateway } from '../integrations/payments/stripe.gateway';

const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const CODE = z.string().trim().toUpperCase().regex(/^[A-Z]{3,4}$/);

const searchSchema = z
  .object({
    origin: CODE,
    destination: CODE,
    departureDate: ISO_DATE,
    returnDate: ISO_DATE.nullish(),
    tripType: z.enum(['ONE_WAY', 'ROUND_TRIP']),
    nationality: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).default('NP'),
    adults: z.coerce.number().int().min(1).max(8),
    children: z.coerce.number().int().min(0).max(7).default(0),
    infants: z.coerce.number().int().min(0).max(9).default(0),
  })
  .superRefine((v, ctx) => {
    const today = new Date(Date.now() + 5.75 * 3600_000).toISOString().slice(0, 10); // Nepal time
    if (v.origin === v.destination) ctx.addIssue({ code: 'custom', path: ['destination'], message: 'Origin and destination must differ' });
    if (v.departureDate < today) ctx.addIssue({ code: 'custom', path: ['departureDate'], message: 'Departure date is in the past' });
    if (v.tripType === 'ROUND_TRIP') {
      if (!v.returnDate) ctx.addIssue({ code: 'custom', path: ['returnDate'], message: 'Return date is required' });
      else if (v.returnDate < v.departureDate) ctx.addIssue({ code: 'custom', path: ['returnDate'], message: 'Return must be after departure' });
    }
    // Buddha Air rejects more than 8 travellers per search ("Maximum number of travellers is 8").
    if (v.adults + v.children > 8) ctx.addIssue({ code: 'custom', path: ['adults'], message: 'Maximum 8 passengers per booking' });
    if (v.infants > v.adults) ctx.addIssue({ code: 'custom', path: ['infants'], message: 'Each infant must travel with an adult' });
  });

const createBookingSchema = z.object({
  outboundOfferId: z.string().uuid(),
  inboundOfferId: z.string().uuid().nullish(),
  passengers: z.array(passengerSchema).min(1).max(8),
  contact: contactSchema,
});

const REF = z.string().trim().toUpperCase().regex(/^EY[A-Z0-9]{6}$/, 'Invalid booking reference');

/** Customer may access a booking if they own it or hold a guest access grant. */
async function authorizedBooking(req: Request, reference: string): Promise<BookingRow> {
  const ref = parse(REF, reference);
  const b = await getBookingByRef(ref);
  const owns = req.customer && b.userId === req.customer.sub;
  const guest = readBookingAccess(req).includes(b.reference);
  if (!owns && !guest) throw new AppError('NOT_FOUND', 'Booking not found');
  return b;
}

export function publicRoutes(): Router {
  const r = Router();
  const searchLimiter = limiter(60_000, 20);
  const authLimiter = limiter(15 * 60_000, 20);
  const bookingLimiter = limiter(60_000, 15);
  const lookupLimiter = limiter(15 * 60_000, 30);

  r.get('/health', (req, res) => res.json({ ok: true }));

  r.get('/meta', asyncHandler(async (req, res) => {
    const ctx = req.ctx;
    await ctx.payments.refresh();
    res.json({
      airlines: ctx.airlines.all().map((p) => ({
        code: p.code,
        airlineCode: p.airlineCode,
        name: p.airlineName,
        configured: p.isConfigured(),
        environment: p.environment(),
        capabilities: p.capabilities,
      })),
      // Only enabled + fully configured gateways, with display data only — never credentials.
      paymentMethods: ctx.payments.available().map((g) => ({
        code: g.code,
        name: g.displayName,
        environment: g.environment(),
        currencies: g.currencies,
        ...(g instanceof BankCardGateway ? { networks: g.networks() } : {}),
      })),
      nonProduction: ctx.env.NODE_ENV !== 'production' || ctx.airlines.all().some((p) => p.environment() !== 'production'),
    });
  }));

  r.get(
    '/airports',
    asyncHandler(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 40) : undefined;
      res.json({ airports: await listAirports(req.ctx, q) });
    }),
  );

  r.post(
    '/flights/search',
    searchLimiter,
    asyncHandler(async (req, res) => {
      const q = parse(searchSchema, req.body);
      const result = await searchFlights(req.ctx, { ...q, returnDate: q.tripType === 'ROUND_TRIP' ? q.returnDate : null }, req.customer?.sub);
      res.json(result);
    }),
  );

  r.get(
    '/flights/status/:from/:to',
    asyncHandler(async (req, res) => {
      const from = parse(CODE, req.params.from);
      const to = parse(CODE, req.params.to);
      const providers = req.ctx.airlines.configured().filter((p) => p.capabilities.flightStatus);
      if (!providers.length) throw new AppError('PROVIDER_NOT_CONFIGURED', 'Flight status is unavailable');
      const results = await Promise.all(
        providers.map(async (p) => ({ airline: p.airlineName, flights: await p.getFlightStatus(from, to) })),
      );
      res.json({ from, to, results });
    }),
  );

  // ---------------- bookings
  r.post(
    '/bookings',
    bookingLimiter,
    asyncHandler(async (req, res) => {
      const key = req.get('idempotency-key');
      if (!key || !/^[A-Za-z0-9-]{16,80}$/.test(key)) throw new AppError('VALIDATION_ERROR', 'Idempotency-Key header is required');
      const body = parse(createBookingSchema, req.body);
      const actor = { type: 'customer' as const, id: req.customer?.sub ?? null };
      const booking = await createBooking(req.ctx, { ...body, idempotencyKey: key, userId: req.customer?.sub ?? null }, actor);
      grantBookingAccess(req, res, booking.reference);
      // Revalidate & hold straight away (only if still fresh — idempotent replays skip this).
      let reserveError: AppError | null = null;
      if (booking.status === 'PASSENGER_DETAILS_SUBMITTED') {
        try {
          await reserveBooking(req.ctx, booking.id, actor);
        } catch (e) {
          if (e instanceof AppError) reserveError = e;
          else throw e;
        }
      }
      const summary = await toSummary(req.ctx, await getBookingByRef(booking.reference));
      res.status(201).json({
        booking: summary,
        reservationError: reserveError ? { code: reserveError.code, message: reserveError.message, details: reserveError.details } : null,
      });
    }),
  );

  r.post(
    '/bookings/lookup',
    lookupLimiter,
    asyncHandler(async (req, res) => {
      const { reference, email } = parse(
        z.object({
          /** eYatra reference (EYxxxxxx) or the airline PNR. */
          reference: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{5,20}$/, 'Enter your eYatra reference or airline PNR'),
          email: z.string().trim().toLowerCase().email(),
        }),
        req.body,
      );
      const byRef = REF.safeParse(reference).success;
      const [b] = await db()
        .select()
        .from(schema.bookings)
        .where(and(byRef ? eq(schema.bookings.reference, reference) : eq(schema.bookings.pnr, reference), eq(schema.bookings.contactEmail, email)))
        .orderBy(desc(schema.bookings.createdAt))
        .limit(1);
      if (!b) throw new AppError('NOT_FOUND', 'No booking matches that reference or PNR and email');
      grantBookingAccess(req, res, b.reference);
      res.json({ booking: await toSummary(req.ctx, b) });
    }),
  );

  r.get(
    '/bookings/:ref',
    asyncHandler(async (req, res) => {
      const b = await authorizedBooking(req, String(req.params.ref));
      res.json({ booking: await toSummary(req.ctx, b) });
    }),
  );

  /** Re-attempt revalidation + hold (also used to accept a changed fare). */
  r.post(
    '/bookings/:ref/reserve',
    bookingLimiter,
    asyncHandler(async (req, res) => {
      const b = await authorizedBooking(req, String(req.params.ref));
      await reserveBooking(req.ctx, b.id, { type: 'customer', id: req.customer?.sub ?? null });
      res.json({ booking: await toSummary(req.ctx, await getBookingByRef(b.reference)) });
    }),
  );

  r.post(
    '/bookings/:ref/payments',
    bookingLimiter,
    asyncHandler(async (req, res) => {
      const b = await authorizedBooking(req, String(req.params.ref));
      const { gateway } = parse(z.object({ gateway: z.string().min(2).max(20) }), req.body);
      const result = await initiatePayment(req.ctx, b.reference, gateway, { type: 'customer', id: req.customer?.sub ?? null });
      res.json(result);
    }),
  );

  /** Ask the server to re-check pending payments with the gateway (never trusts the browser). */
  r.post(
    '/bookings/:ref/payments/verify',
    bookingLimiter,
    asyncHandler(async (req, res) => {
      const b = await authorizedBooking(req, String(req.params.ref));
      await verifyLatestForBooking(req.ctx, b.reference);
      res.json({ booking: await toSummary(req.ctx, await getBookingByRef(b.reference)) });
    }),
  );

  r.post(
    '/bookings/:ref/cancel',
    bookingLimiter,
    asyncHandler(async (req, res) => {
      const b = await authorizedBooking(req, String(req.params.ref));
      const { reason } = parse(z.object({ reason: z.string().trim().max(500).nullish() }), req.body ?? {});
      await cancelBooking(req.ctx, b.reference, reason ?? null, { type: 'customer', id: req.customer?.sub ?? null });
      await audit(req, 'booking.cancel', { type: 'booking', id: b.id });
      res.json({ booking: await toSummary(req.ctx, await getBookingByRef(b.reference)) });
    }),
  );

  r.get(
    '/bookings/:ref/eticket.pdf',
    asyncHandler(async (req, res) => {
      const b = await authorizedBooking(req, String(req.params.ref));
      if (b.status !== 'TICKETED' && b.status !== 'CANCELLATION_REQUESTED') {
        throw new AppError('CONFLICT', 'The e-ticket is available once the airline has issued your ticket.');
      }
      const pdf = await renderETicket(await toSummary(req.ctx, b));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="eYatra-${b.reference}.pdf"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(pdf);
    }),
  );

  r.get(
    '/bookings/:ref/invoice',
    asyncHandler(async (req, res) => {
      const b = await authorizedBooking(req, String(req.params.ref));
      if (!b.pnr || (b.status !== 'TICKETED' && b.status !== 'CANCELLATION_REQUESTED')) {
        throw new AppError('CONFLICT', 'The airline invoice is available after ticket issuance.');
      }
      const provider = req.ctx.airlines.get(b.provider);
      if (!provider.capabilities.invoiceDownload) throw new AppError('CAPABILITY_NOT_SUPPORTED', 'This airline does not provide invoices');
      const doc = await provider.downloadInvoice(b.pnr, b.id);
      res.setHeader('Content-Type', doc.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${doc.filename}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(doc.data);
    }),
  );

  // ---------------- payment callbacks (browser redirects from gateways)
  r.get(
    '/payments/callback/:gateway/:merchantRef',
    asyncHandler(async (req, res) => {
      const gateway = String(req.params.gateway);
      const merchantRef = String(req.params.merchantRef);
      let target: string;
      try {
        const out = await handleCallback(req.ctx, gateway, merchantRef, req.query as Record<string, unknown>);
        target = `${req.ctx.env.PUBLIC_WEB_URL}/booking/${out.bookingReference}?payment=${out.status.toLowerCase()}`;
      } catch (e) {
        const ref = merchantRef.split('-')[0];
        target = `${req.ctx.env.PUBLIC_WEB_URL}/booking/${encodeURIComponent(ref)}?payment=error`;
        if (!(e instanceof AppError)) throw e;
      }
      res.redirect(303, target);
    }),
  );

  // Gateways that return to a fixed URL registered with the provider (ConnectIPS success / failure URLs).
  r.get(
    '/payments/return/:gateway/:outcome',
    asyncHandler(async (req, res) => {
      const outcome = req.params.outcome === 'failure' ? 'failure' : 'success';
      let target: string;
      try {
        const out = await handleFixedReturn(req.ctx, String(req.params.gateway), outcome, req.query as Record<string, unknown>);
        target = `${req.ctx.env.PUBLIC_WEB_URL}/booking/${out.bookingReference}?payment=${out.status.toLowerCase()}`;
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        target = `${req.ctx.env.PUBLIC_WEB_URL}/manage?payment=error`;
      }
      res.redirect(303, target);
    }),
  );

  // Provider webhooks (Stripe, PayPal). Signature-checked by the gateway; always answer 2xx once accepted.
  r.post(
    '/payments/webhook/:gateway',
    asyncHandler(async (req, res) => {
      const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
      const out = await handleWebhook(req.ctx, String(req.params.gateway), raw, req.headers);
      res.json({ received: true, handled: out.handled });
    }),
  );

  // ---------------- simulated gateway (development only)
  r.get('/payments/dev/checkout/:merchantRef', (req, res) => {
    const dev = req.ctx.payments.all().find((g) => g.code === 'dev');
    if (!dev || !dev.isConfigured()) return res.status(404).end();
    const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const ref = esc(String(req.params.merchantRef));
    const amount = esc(String(req.query.amount ?? ''));
    const currency = /^[A-Z]{3}$/.test(String(req.query.currency)) ? String(req.query.currency) : 'NPR';
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'");
    res.send(`<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Test payment</title></head>
<body style="font-family:system-ui;max-width:420px;margin:48px auto;padding:0 16px">
<div style="background:#FFF4D6;border:1px solid #E7C35A;padding:12px;border-radius:8px;margin-bottom:16px"><b>Development test gateway</b><br/>No real money moves. Disabled in production.</div>
<h2>Pay ${currency} ${amount}</h2><p>Payment reference ${ref}</p>
<form method="post" action="/api/payments/dev/checkout/${ref}"><input type="hidden" name="outcome" value="SUCCESS"/><button style="padding:12px 20px;font-size:16px;width:100%;margin-bottom:8px">Simulate successful payment</button></form>
<form method="post" action="/api/payments/dev/checkout/${ref}"><input type="hidden" name="outcome" value="FAILED"/><button style="padding:12px 20px;font-size:16px;width:100%">Simulate failed payment</button></form>
</body></html>`);
  });

  r.post(
    '/payments/dev/checkout/:merchantRef',
    asyncHandler(async (req, res) => {
      const dev = req.ctx.payments.all().find((g) => g.code === 'dev') as DevGateway | undefined;
      if (!dev || !dev.isConfigured()) throw new AppError('NOT_FOUND', 'Not found');
      const merchantRef = String(req.params.merchantRef);
      const [p] = await db().select().from(schema.payments).where(eq(schema.payments.merchantReference, merchantRef));
      if (!p || p.gateway !== 'dev') throw new AppError('NOT_FOUND', 'Payment not found');
      const outcome = req.body?.outcome === 'SUCCESS' ? 'SUCCESS' : 'FAILED';
      await db().update(schema.payments).set({ gatewayReference: dev.encodeOutcome(merchantRef, outcome, p.amount) }).where(eq(schema.payments.id, p.id));
      res.redirect(303, `/api/payments/callback/dev/${encodeURIComponent(merchantRef)}${outcome === 'FAILED' ? '?result=failure' : ''}`);
    }),
  );

  // ---------------- customer accounts
  r.post(
    '/auth/register',
    authLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({
          email: z.string().trim().toLowerCase().email().max(254),
          password: z.string().min(10, 'Password must be at least 10 characters').max(128),
          fullName: z.string().trim().min(2).max(120),
          phone: z.string().trim().max(20).nullish(),
        }),
        req.body,
      );
      const [exists] = await db().select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, body.email));
      if (exists) throw new AppError('CONFLICT', 'An account with this email already exists');
      const [u] = await db()
        .insert(schema.users)
        .values({ email: body.email, passwordHash: await hashPassword(body.password), fullName: body.fullName, phone: body.phone ?? null })
        .returning();
      issueCustomerSession(res, req.ctx, u);
      res.status(201).json({ user: { id: u.id, email: u.email, fullName: u.fullName } });
    }),
  );

  r.post(
    '/auth/login',
    authLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(128) }), req.body);
      const [u] = await db().select().from(schema.users).where(eq(schema.users.email, body.email));
      if (!u || !u.isActive || !(await verifyPassword(body.password, u.passwordHash))) {
        throw new AppError('UNAUTHORIZED', 'Incorrect email or password');
      }
      await db().update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, u.id));
      issueCustomerSession(res, req.ctx, u);
      res.json({ user: { id: u.id, email: u.email, fullName: u.fullName } });
    }),
  );

  const resetLimiter = limiter(15 * 60_000, 10);
  const EMAIL = z.string().trim().toLowerCase().email().max(254);
  const OTP = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code');

  /** Always answers the same way, whether or not the email has an account. */
  r.post(
    '/auth/password/forgot',
    resetLimiter,
    asyncHandler(async (req, res) => {
      const { email } = parse(z.object({ email: EMAIL }), req.body);
      await requestPasswordReset(req.ctx, email);
      res.json({ ok: true, expiresInMinutes: RESET_CODE_TTL_MIN });
    }),
  );

  r.post(
    '/auth/password/verify',
    resetLimiter,
    asyncHandler(async (req, res) => {
      const { email, code } = parse(z.object({ email: EMAIL, code: OTP }), req.body);
      await verifyResetCode(email, code);
      res.json({ ok: true });
    }),
  );

  r.post(
    '/auth/password/reset',
    resetLimiter,
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({ email: EMAIL, code: OTP, password: z.string().min(10, 'Password must be at least 10 characters').max(128) }),
        req.body,
      );
      const u = await resetPassword(body.email, body.code, body.password);
      await audit(req, 'customer.password_reset', { type: 'user', id: u.id });
      res.json({ ok: true });
    }),
  );

  r.post('/auth/logout', (req, res) => {
    res.clearCookie(CUSTOMER_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  r.get(
    '/auth/me',
    asyncHandler(async (req, res) => {
      if (!req.customer) return res.json({ user: null });
      const [u] = await db().select().from(schema.users).where(eq(schema.users.id, req.customer.sub));
      res.json({ user: u ? { id: u.id, email: u.email, fullName: u.fullName, phone: u.phone } : null });
    }),
  );

  r.get(
    '/me/bookings',
    requireCustomer,
    asyncHandler(async (req, res) => {
      const rows = await db()
        .select()
        .from(schema.bookings)
        .where(eq(schema.bookings.userId, req.customer!.sub))
        .orderBy(desc(schema.bookings.createdAt))
        .limit(50);
      res.json({ bookings: await Promise.all(rows.map((b) => toSummary(req.ctx, b))) });
    }),
  );

  /** Bookings this browser has guest access to. */
  r.get(
    '/me/recent-bookings',
    asyncHandler(async (req, res) => {
      const refs = readBookingAccess(req);
      const out = [];
      for (const ref of refs.slice(-10).reverse()) {
        try {
          out.push(await toSummary(req.ctx, await getBookingByRef(ref)));
        } catch {
          /* deleted */
        }
      }
      res.json({ bookings: out });
    }),
  );

  return r;
}
