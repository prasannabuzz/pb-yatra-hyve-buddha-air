import { randomUUID } from 'node:crypto';
import supertest from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { schema } from '../../src/db/client';
import { hashPassword } from '../../src/modules/auth/auth';
import { createHarness, futureDate, waitFor, type Harness } from '../support/harness';

/** Foreign nationals are quoted in USD by Buddha Air; Nepali / Indian nationals in NPR. Currencies are never mixed or converted. */
let h: Harness;
const DEP = futureDate(20);

beforeAll(async () => {
  h = await createHarness({
    FARE_COMMISSION_ADULT_NPR: '100',
    PLATFORM_SERVICE_FEE_NPR: '50',
    PLATFORM_SERVICE_FEE_USD: '2',
    FARE_COMMISSION_ADULT_USD: '1',
  });
});
afterAll(async () => h.close());
beforeEach(() => {
  h.stub.state.behaviour = { searchDelayMs: 0, reserveFails: false, issueMode: 'ok', lookupAfterTimeout: 'issued', fareBump: 0, requireSignature: false, usdIssueFails: false };
});

const pax = (nationality: string, extra: Record<string, unknown> = {}) => ({ paxType: 'ADULT', title: 'Mr', firstName: 'John', lastName: 'Smith', gender: 'MALE', nationality, ...extra });
const search = (nationality: string, body: Record<string, unknown> = {}) =>
  h.post('/api/flights/search').send({ origin: 'KTM', destination: 'PKR', departureDate: DEP, tripType: 'ONE_WAY', nationality, adults: 1, children: 0, ...body });
const book = (offerId: string, nationality: string) =>
  h
    .post('/api/bookings')
    .set('Idempotency-Key', randomUUID())
    .send({ outboundOfferId: offerId, passengers: [pax(nationality)], contact: { name: 'John Smith', email: `john-${randomUUID().slice(0, 6)}@example.com`, phone: '+14155550123' } });
const status = async (ref: string) => (await h.get(`/api/bookings/${ref}`)).body.booking;

describe('currency by nationality', () => {
  it('Nepali nationals see NPR with the NPR commission and service fee', async () => {
    const r = await search('NP');
    expect(r.status).toBe(200);
    const o = r.body.outbound[0];
    expect(o.currency).toBe('NPR');
    // (4000+2000-100) * 1.13 + 500 + 50 service fee
    expect(o.totalAmount).toBe(7217);
    expect(o.breakdown[0]).toMatchObject({ commission: 100, serviceFee: 50 });
  });

  it('Indian nationals are quoted in NPR too (as the airline does)', async () => {
    const r = await search('IN');
    expect(r.body.outbound[0].currency).toBe('NPR');
  });

  it('foreign nationals see USD, priced with the USD settings — never the NPR ones', async () => {
    const r = await search('US');
    expect(r.status).toBe(200);
    const o = r.body.outbound[0];
    expect(o.currency).toBe('USD');
    const b = o.breakdown[0];
    // stub USD tariff: 57.14 + 28.57 fare/surcharge, 7.14 PSC; USD commission 1, USD service fee 2
    expect(b.commission).toBe(1);
    expect(b.serviceFee).toBe(2);
    expect(o.totalAmount).toBeLessThan(200);
    expect(o.totalAmount).toBeGreaterThan(50);
    expect(Math.round(o.totalAmount * 100) / 100).toBe(o.totalAmount); // whole cents
  });

  it('books, pays (USD-capable gateway) and tickets in USD; the booking carries the currency everywhere', async () => {
    const s = await search('US');
    const created = await book(s.body.outbound[0].offerId, 'US');
    expect(created.status).toBe(201);
    const b = created.body.booking;
    expect(b).toMatchObject({ status: 'RESERVED', currency: 'USD', totalAmount: s.body.outbound[0].totalAmount });

    const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'dev' });
    expect(init.status).toBe(200);
    const url = new URL(init.body.initiation.url);
    expect(url.searchParams.get('currency')).toBe('USD');
    expect(Number(url.searchParams.get('amount'))).toBe(b.totalAmount);
    const merchantRef = url.pathname.split('/').pop()!;
    const sim = await h.agent.post(`/api/payments/dev/checkout/${merchantRef}`).type('form').send({ outcome: 'SUCCESS' });
    await h.get(sim.headers.location);

    const done = await waitFor(() => status(b.reference), (x) => x.status === 'TICKETED');
    expect(done.status).toBe('TICKETED');
    expect(done.currency).toBe('USD');
    expect(done.payments[0]).toMatchObject({ status: 'SUCCESS', currency: 'USD', amount: b.totalAmount });
    const pdf = await h.get(`/api/bookings/${b.reference}/eticket.pdf`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
  });

  it('NPR-only gateways (eSewa, Khalti) refuse a USD booking', async () => {
    const s = await search('US');
    const b = (await book(s.body.outbound[0].offerId, 'US')).body.booking;
    const r = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'esewa' });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r.body)).toMatch(/cannot take USD payments/);
    expect((await status(b.reference)).status).toBe('RESERVED'); // nothing started
  });

  it('/meta tells the web app which currencies each gateway can charge', async () => {
    const m = await h.get('/api/meta');
    const byCode = Object.fromEntries(m.body.paymentMethods.map((p: { code: string; currencies: string[] }) => [p.code, p.currencies]));
    expect(byCode.esewa).toEqual(['NPR']);
    expect(byCode.dev).toEqual(['NPR', 'USD']);
  });

  it('a passenger nationality that differs from the fare searched is rejected', async () => {
    const s = await search('US');
    const r = await book(s.body.outbound[0].offerId, 'NP');
    expect(r.status).toBe(400);
  });

  it("Buddha Air's USD ticketing error (seen on the real sandbox) leaves the booking in TICKETING_FAILED, not issued", async () => {
    h.stub.state.behaviour.usdIssueFails = true;
    const s = await search('US');
    const b = (await book(s.body.outbound[0].offerId, 'US')).body.booking;
    const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'dev' });
    const merchantRef = new URL(init.body.initiation.url).pathname.split('/').pop()!;
    const sim = await h.agent.post(`/api/payments/dev/checkout/${merchantRef}`).type('form').send({ outcome: 'SUCCESS' });
    await h.get(sim.headers.location);
    const end = await waitFor(() => status(b.reference), (x) => ['TICKETED', 'TICKETING_FAILED'].includes(x.status));
    expect(end.status).toBe('TICKETING_FAILED');
    expect(end.passengers[0].tickets).toEqual([]);
  });

  it('admin dashboard and reports never add USD to NPR totals', async () => {
    await h.db.insert(schema.adminUsers).values({ email: 'ops@example.com', fullName: 'Ops', role: 'SUPER_ADMIN', passwordHash: await hashPassword('admin-password-123') });
    const admin = supertest.agent(h.app);
    expect((await admin.post('/api/admin/auth/login').set('X-Requested-With', 'eyatra').send({ email: 'ops@example.com', password: 'admin-password-123' })).status).toBe(200);

    const pay = async (nat: string) => {
      const s = await search(nat);
      const b = (await book(s.body.outbound[0].offerId, nat)).body.booking;
      const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'dev' });
      const merchantRef = new URL(init.body.initiation.url).pathname.split('/').pop()!;
      const sim = await h.agent.post(`/api/payments/dev/checkout/${merchantRef}`).type('form').send({ outcome: 'SUCCESS' });
      await h.get(sim.headers.location);
      await waitFor(() => status(b.reference), (x) => x.status === 'TICKETED');
      return b.totalAmount as number;
    };
    // Earlier tests in this file already paid some USD bookings, so compare before/after.
    const dash0 = (await admin.get('/api/admin/dashboard')).body;
    const rep0 = (await admin.get('/api/admin/reports?days=7')).body;
    const npr = await pay('NP');
    const usd = await pay('US');
    const dash = await admin.get('/api/admin/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.body.revenue.last30Days.gross - dash0.revenue.last30Days.gross).toBeCloseTo(npr, 2); // the USD amount is not added in
    expect(dash.body.revenue.usd30Days.gross - dash0.revenue.usd30Days.gross).toBeCloseTo(usd, 2);

    const rep = await admin.get('/api/admin/reports?days=7');
    expect(rep.status).toBe(200);
    expect(rep.body.totals.revenue - rep0.totals.revenue).toBeCloseTo(npr, 2);
    expect(rep.body.totals.usd.revenue - rep0.totals.usd.revenue).toBeCloseTo(usd, 2);
    expect(rep.body.totals.usd.bookings - rep0.totals.usd.bookings).toBe(1);

    const list = await admin.get('/api/admin/bookings');
    expect(list.body.bookings.map((b: { currency: string }) => b.currency).sort()).toEqual(expect.arrayContaining(['NPR', 'USD']));
    const pays = await admin.get('/api/admin/payments');
    expect(pays.body.payments.map((p: { payment: { currency: string } }) => p.payment.currency)).toEqual(expect.arrayContaining(['NPR', 'USD']));
  });
});
