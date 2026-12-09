import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { schema } from '../../src/db/client';
import { runJobsOnce } from '../../src/modules/jobs/reconciliation.job';
import { issueTickets } from '../../src/modules/tickets/ticketing.service';
import { createHarness, futureDate, waitFor, type Harness } from '../support/harness';

let h: Harness;
const DEP = futureDate(20);
const RET = futureDate(25);

const adult = (first = 'Ram', last = 'Sharma') => ({ paxType: 'ADULT', title: 'Mr', firstName: first, lastName: last, gender: 'MALE', nationality: 'NP' });
const contact = (email = 'ram@example.com') => ({ name: 'Ram Sharma', email, phone: '9841000000' });

async function search(body: Record<string, unknown> = {}) {
  const res = await h.post('/api/flights/search').send({ origin: 'KTM', destination: 'PKR', departureDate: DEP, tripType: 'ONE_WAY', adults: 1, children: 0, ...body });
  return res;
}

async function book(offerId: string, opts: { passengers?: unknown[]; inbound?: string; email?: string; key?: string } = {}) {
  return h
    .post('/api/bookings')
    .set('Idempotency-Key', opts.key ?? randomUUID())
    .send({ outboundOfferId: offerId, inboundOfferId: opts.inbound, passengers: opts.passengers ?? [adult()], contact: contact(opts.email) });
}

async function payWithDev(ref: string, outcome: 'SUCCESS' | 'FAILED' = 'SUCCESS') {
  const init = await h.post(`/api/bookings/${ref}/payments`).send({ gateway: 'dev' });
  expect(init.status).toBe(200);
  const merchantRef = new URL(init.body.initiation.url).pathname.split('/').pop()!;
  const sim = await h.agent.post(`/api/payments/dev/checkout/${merchantRef}`).type('form').send({ outcome });
  expect(sim.status).toBe(303);
  const cb = await h.get(sim.headers.location);
  expect(cb.status).toBe(303);
  return { init, merchantRef, redirect: cb.headers.location as string };
}

const status = async (ref: string) => (await h.get(`/api/bookings/${ref}`)).body.booking;

beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => h.close());
beforeEach(() => {
  h.stub.state.behaviour = { searchDelayMs: 0, reserveFails: false, issueMode: 'ok', lookupAfterTimeout: 'issued', fareBump: 0, requireSignature: false };
  h.stub.state.searchCount = 0;
});

describe('airports & search', () => {
  it('loads airports from the Sectors API', async () => {
    const r = await h.get('/api/airports');
    expect(r.status).toBe(200);
    expect(r.body.airports.map((a: { code: string }) => a.code)).toEqual(expect.arrayContaining(['KTM', 'PKR']));
    const f = await h.get('/api/airports?q=pok');
    expect(f.body.airports).toHaveLength(1);
  });

  it('sends documented credentials & fields to flight-search and prices offers', async () => {
    const r = await search({ children: 1 });
    expect(r.status).toBe(200);
    const call = h.stub.state.calls.filter((c) => c.path.endsWith('/flight-search')).pop()!;
    expect(call.body).toMatchObject({ username: 'stub-user', password: 'stub-pass', agency_id: 'stub-agency', sector_from: 'KTM', sector_to: 'PKR', trip_type: 'O', nationality: 'NP', no_of_adult: 1, no_of_child: 1 });
    expect(call.body).not.toHaveProperty('return_date');
    expect(r.body.outbound).toHaveLength(2);
    const o = r.body.outbound[0];
    // adult 7280 + child (2000+2000)*1.13+500 = 5020
    expect(o.totalAmount).toBe(7280 + 5020);
    expect(o).not.toHaveProperty('providerOfferId');
  });

  it('filters flights without enough seats', async () => {
    const r = await search({ adults: 4 });
    expect(r.body.outbound.map((o: { flightNumber: string }) => o.flightNumber)).toEqual(['U4 601']);
  });

  it('validates input', async () => {
    expect((await search({ origin: 'KTM', destination: 'KTM' })).status).toBe(400);
    expect((await search({ departureDate: '2020-01-01' })).status).toBe(400);
    expect((await search({ tripType: 'ROUND_TRIP' })).status).toBe(400);
  });

  it('returns no offers (not fabricated ones) when the airline returns none', async () => {
    const orig = h.stub.state.flights;
    h.stub.state.flights = () => [];
    const r = await search();
    h.stub.state.flights = orig;
    expect(r.status).toBe(200);
    expect(r.body.outbound).toEqual([]);
  });

  it('maps airline timeouts to PROVIDER_TIMEOUT', async () => {
    h.stub.state.behaviour.searchDelayMs = 4000;
    const r = await search();
    expect(r.status).toBe(504);
    expect(r.body.error.code).toBe('PROVIDER_TIMEOUT');
    const [log] = await h.db.select().from(schema.apiTransactions).where(eq(schema.apiTransactions.outcome, 'TIMEOUT'));
    expect(log).toBeDefined();
    expect(JSON.stringify(log.requestBody)).not.toContain('stub-pass');
  });

  it('requires the CSRF header on POST', async () => {
    const r = await h.agent.post('/api/flights/search').send({});
    expect(r.status).toBe(403);
  });
});

describe('one-way booking lifecycle', () => {
  it('search → book → hold → pay → ticket → e-ticket', async () => {
    const s = await search();
    const created = await book(s.body.outbound[0].offerId);
    expect(created.status).toBe(201);
    expect(created.body.reservationError).toBeNull();
    const b = created.body.booking;
    expect(b.status).toBe('RESERVED');
    expect(b.holdExpiresAt).toBeTruthy();
    expect(b.passengers[0].tickets).toEqual([]);

    // E-ticket not available before issuance
    expect((await h.get(`/api/bookings/${b.reference}/eticket.pdf`)).status).toBe(409);

    const pay = await payWithDev(b.reference);
    expect(pay.redirect).toContain(`/booking/${b.reference}?payment=success`);

    const done = await waitFor(() => status(b.reference), (x) => x.status === 'TICKETED');
    expect(done.status).toBe('TICKETED');
    expect(done.pnr).toMatch(/^[A-Z0-9]{6}$/);
    expect(done.passengers[0].tickets[0].ticketNumber).toMatch(/^1234/);
    expect(done.payments[0]).toMatchObject({ status: 'SUCCESS', gateway: 'dev' });

    // issue_ticket got the documented payload and our transaction id
    const issueCall = h.stub.state.calls.filter((c) => c.path.endsWith('/issue_ticket')).pop()!;
    expect(issueCall.body).toMatchObject({
      passengers: [{ pax_type: 'ADULT', title: 'Mr', gender: 'Male', first_name: 'RAM', last_name: 'SHARMA', nationality: 'NP' }],
      contact_phone: '9841000000',
      invoice_party: 'eYatra',
    });
    expect(typeof (issueCall.body as { transaction_id: string }).transaction_id).toBe('string');

    const pdf = await h.get(`/api/bookings/${b.reference}/eticket.pdf`).buffer(true);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');

    const inv = await h.get(`/api/bookings/${b.reference}/invoice`).buffer(true);
    expect(inv.status).toBe(200);

    // Confirmation email with attachment
    const mail = h.mailer.sent.find((m) => m.subject.includes(b.reference));
    expect(mail?.attachments?.[0].contentType).toBe('application/pdf');

    // History recorded each step
    const hist = await h.db.select().from(schema.bookingStatusHistory).innerJoin(schema.bookings, eq(schema.bookings.id, schema.bookingStatusHistory.bookingId)).where(eq(schema.bookings.reference, b.reference));
    expect(hist.map((x) => x.booking_status_history.toStatus)).toEqual([
      'PASSENGER_DETAILS_SUBMITTED',
      'RESERVATION_PENDING',
      'RESERVED',
      'PAYMENT_PENDING',
      'PAYMENT_SUCCESS',
      'TICKET_ISSUANCE_PENDING',
      'TICKETED',
    ]);
  });

  it('round trip: both flight ids are reserved and issued', async () => {
    const s = await search({ tripType: 'ROUND_TRIP', returnDate: RET });
    expect(s.body.inbound.length).toBeGreaterThan(0);
    const c = await book(s.body.outbound[0].offerId, { inbound: s.body.inbound[0].offerId, email: 'rt@example.com' });
    expect(c.body.booking.status).toBe('RESERVED');
    expect(c.body.booking.segments).toHaveLength(2);
    const reserveCall = h.stub.state.calls.filter((x) => x.path.endsWith('/flight-reserve')).pop()!;
    expect((reserveCall.body as { flight_search_id: string[] }).flight_search_id).toHaveLength(2);
    await payWithDev(c.body.booking.reference);
    const done = await waitFor(() => status(c.body.booking.reference), (x) => x.status === 'TICKETED');
    expect(done.passengers[0].tickets).toHaveLength(2);
  });

  it('rejects passengers that do not match the search', async () => {
    const s = await search();
    const r = await book(s.body.outbound[0].offerId, { passengers: [adult(), adult('Sita', 'Rai')] });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('safety guarantees', () => {
  it('idempotency key returns the same booking; duplicate flight booking is blocked', async () => {
    const s = await search();
    const key = randomUUID();
    const a = await book(s.body.outbound[1].offerId, { key, email: 'dup@example.com' });
    const b = await book(s.body.outbound[1].offerId, { key, email: 'dup@example.com' });
    expect(b.body.booking.reference).toBe(a.body.booking.reference);
    const c = await book(s.body.outbound[1].offerId, { email: 'dup@example.com' });
    expect(c.status).toBe(409);
  });

  it('fare change on revalidation requires customer acceptance', async () => {
    const s = await search();
    h.stub.state.behaviour.fareBump = 1000;
    const c = await book(s.body.outbound[0].offerId, { email: 'fare@example.com' });
    expect(c.status).toBe(201);
    expect(c.body.reservationError.code).toBe('FARE_CHANGED');
    expect(c.body.reservationError.details.newTotal).toBe(c.body.reservationError.details.previousTotal + 1130);
    expect(c.body.booking.status).toBe('PASSENGER_DETAILS_SUBMITTED');
    expect(c.body.booking.totalAmount).toBe(c.body.reservationError.details.newTotal);
    // Cannot pay before reserving
    expect((await h.post(`/api/bookings/${c.body.booking.reference}/payments`).send({ gateway: 'dev' })).status).toBe(409);
    const accepted = await h.post(`/api/bookings/${c.body.booking.reference}/reserve`).send({});
    expect(accepted.status).toBe(200);
    expect(accepted.body.booking.status).toBe('RESERVED');
  });

  it('reservation failure moves booking to FAILED', async () => {
    const s = await search();
    h.stub.state.behaviour.reserveFails = true;
    const c = await book(s.body.outbound[0].offerId, { email: 'rf@example.com' });
    expect(c.body.reservationError.code).toBe('FLIGHT_UNAVAILABLE');
    expect(c.body.booking.status).toBe('FAILED');
  });

  it('failed payment allows retry; forged browser success is ignored', async () => {
    const s = await search();
    const c = await book(s.body.outbound[0].offerId, { email: 'pf@example.com' });
    const ref = c.body.booking.reference;
    await payWithDev(ref, 'FAILED');
    expect((await status(ref)).status).toBe('PAYMENT_FAILED');

    // Browser hits the callback claiming success without paying → still not paid
    const init = await h.post(`/api/bookings/${ref}/payments`).send({ gateway: 'dev' });
    const mref = new URL(init.body.initiation.url).pathname.split('/').pop();
    const forged = await h.get(`/api/payments/callback/dev/${mref}?status=COMPLETE`);
    expect(forged.headers.location).toContain('payment=pending');
    expect((await status(ref)).status).toBe('PAYMENT_PENDING');

    // Re-initiating on same gateway reuses the pending payment (no duplicate)
    const again = await h.post(`/api/bookings/${ref}/payments`).send({ gateway: 'dev' });
    expect(again.body.paymentId).toBe(init.body.paymentId);
  });

  it('never issues twice under concurrent triggers', async () => {
    const s = await search();
    const c = await book(s.body.outbound[0].offerId, { email: 'cc@example.com' });
    const ref = c.body.booking.reference;
    await payWithDev(ref);
    const [b] = await h.db.select().from(schema.bookings).where(eq(schema.bookings.reference, ref));
    await Promise.allSettled([issueTickets(h.ctx, b.id, { type: 'system' }), issueTickets(h.ctx, b.id, { type: 'system' })]);
    await waitFor(() => status(ref), (x) => x.status === 'TICKETED');
    const issueCalls = h.stub.state.calls.filter((x) => x.path.endsWith('/issue_ticket') && (x.body as { transaction_id: string }).transaction_id === b.providerTransactionId);
    expect(issueCalls).toHaveLength(1);
    const tickets = await h.db.select().from(schema.tickets).where(eq(schema.tickets.bookingId, b.id));
    expect(tickets).toHaveLength(1);
  });

  it('refuses issuance without verified payment', async () => {
    const s = await search();
    const c = await book(s.body.outbound[0].offerId, { email: 'np@example.com' });
    const [b] = await h.db.select().from(schema.bookings).where(eq(schema.bookings.reference, c.body.booking.reference));
    await expect(issueTickets(h.ctx, b.id, { type: 'system' })).rejects.toThrow(/verified payment/);
  });

  it('issue timeout → stays pending → reconciled via Transaction Lookup (no re-issue)', async () => {
    const s = await search();
    const c = await book(s.body.outbound[0].offerId, { email: 'to@example.com' });
    const ref = c.body.booking.reference;
    h.stub.state.behaviour.issueMode = 'timeout';
    await payWithDev(ref);
    const pending = await waitFor(() => status(ref), (x) => x.status === 'TICKET_ISSUANCE_PENDING', 3000);
    expect(pending.status).toBe('TICKET_ISSUANCE_PENDING');
    await new Promise((r) => setTimeout(r, 1700)); // let the timeout elapse
    expect((await status(ref)).status).toBe('TICKET_ISSUANCE_PENDING');
    // Age the row so the worker picks it up
    await h.db.update(schema.bookings).set({ updatedAt: sql`now() - interval '5 minutes'` }).where(eq(schema.bookings.reference, ref));
    const before = h.stub.state.calls.filter((x) => x.path.endsWith('/issue_ticket')).length;
    await runJobsOnce(h.ctx);
    const after = await status(ref);
    expect(after.status).toBe('TICKETED');
    expect(h.stub.state.calls.filter((x) => x.path.endsWith('/issue_ticket')).length).toBe(before);
    expect(h.stub.state.calls.some((x) => x.path.includes('/lookup/transaction/'))).toBe(true);
  });

  it('airline rejection → TICKETING_FAILED; invalid response → pending reconciliation', async () => {
    const s = await search();
    const c1 = await book(s.body.outbound[0].offerId, { email: 'if@example.com' });
    h.stub.state.behaviour.issueMode = 'fail';
    await payWithDev(c1.body.booking.reference);
    const f = await waitFor(() => status(c1.body.booking.reference), (x) => x.status === 'TICKETING_FAILED');
    expect(f.status).toBe('TICKETING_FAILED');

    const c2 = await book(s.body.outbound[1].offerId, { email: 'ig@example.com' });
    h.stub.state.behaviour.issueMode = 'garbage';
    await payWithDev(c2.body.booking.reference);
    await new Promise((r) => setTimeout(r, 300));
    expect((await status(c2.body.booking.reference)).status).toBe('TICKET_ISSUANCE_PENDING');

    const c3 = await book(s.body.outbound[0].offerId, { email: 'po@example.com' });
    h.stub.state.behaviour.issueMode = 'pnr_only';
    await payWithDev(c3.body.booking.reference);
    await new Promise((r) => setTimeout(r, 300));
    const p = await status(c3.body.booking.reference);
    expect(p.status).toBe('TICKET_ISSUANCE_PENDING'); // PNR alone ≠ ticket
    expect(p.pnr).toBeTruthy();
  });

  it('expires unpaid holds', async () => {
    const s = await search();
    const c = await book(s.body.outbound[0].offerId, { email: 'ex@example.com' });
    const ref = c.body.booking.reference;
    await h.db.update(schema.bookings).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.bookings.reference, ref));
    const pay = await h.post(`/api/bookings/${ref}/payments`).send({ gateway: 'dev' });
    expect(pay.body.error.code).toBe('HOLD_EXPIRED');
    expect((await status(ref)).status).toBe('EXPIRED');
  });
});

describe('manage booking', () => {
  it('guest lookup by reference + email; access denied without it', async () => {
    const s = await search();
    const c = await book(s.body.outbound[0].offerId, { email: 'guest@example.com' });
    const ref = c.body.booking.reference;
    const other = (await import('supertest')).default.agent(h.app);
    expect((await other.get(`/api/bookings/${ref}`)).status).toBe(404);
    const bad = await other.post('/api/bookings/lookup').set('X-Requested-With', 'eyatra').send({ reference: ref, email: 'wrong@example.com' });
    expect(bad.status).toBe(404);
    const ok = await other.post('/api/bookings/lookup').set('X-Requested-With', 'eyatra').send({ reference: ref, email: 'GUEST@example.com' });
    expect(ok.status).toBe(200);
    expect((await other.get(`/api/bookings/${ref}`)).status).toBe(200);
  });

  it('cancels unpaid bookings immediately and records requests for ticketed ones', async () => {
    const s = await search();
    const c = await book(s.body.outbound[0].offerId, { email: 'cx@example.com' });
    const r = await h.post(`/api/bookings/${c.body.booking.reference}/cancel`).send({ reason: 'Plans changed' });
    expect(r.body.booking.status).toBe('CANCELLED');

    const c2 = await book(s.body.outbound[1].offerId, { email: 'cx2@example.com' });
    await payWithDev(c2.body.booking.reference);
    await waitFor(() => status(c2.body.booking.reference), (x) => x.status === 'TICKETED');
    const r2 = await h.post(`/api/bookings/${c2.body.booking.reference}/cancel`).send({ reason: 'Sick' });
    expect(r2.body.booking.status).toBe('CANCELLATION_REQUESTED');
    expect(r2.body.booking.cancellation.status).toBe('REQUESTED');
    expect(r2.body.booking.capabilities.cancellation).toBe(false);
  });

  it('customer accounts list their own bookings', async () => {
    const reg = await h.post('/api/auth/register').send({ email: 'acct@example.com', password: 'longpassword1', fullName: 'Acct User' });
    expect(reg.status).toBe(201);
    const s = await search();
    await book(s.body.outbound[0].offerId, { email: 'acct@example.com' });
    const mine = await h.get('/api/me/bookings');
    expect(mine.body.bookings).toHaveLength(1);
    await h.post('/api/auth/logout').send({});
    expect((await h.get('/api/me/bookings')).status).toBe(401);
  });
});
