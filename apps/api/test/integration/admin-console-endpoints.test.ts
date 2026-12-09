import { randomUUID } from 'node:crypto';
import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '../../src/db/client';
import { hashPassword } from '../../src/modules/auth/auth';
import { customerIdFor } from '../../src/modules/admin/admin-queries';
import { createHarness, futureDate, waitFor, type Harness } from '../support/harness';

let h: Harness;
let admin: { get: (u: string) => supertest.Test };
let ticketedRef: string;
let ticketedPnr: string;
let heldRef: string;

async function makeAdmin(email: string, role: string) {
  const password = 'admin-password-123';
  await h.db.insert(schema.adminUsers).values({ email, fullName: role, role, passwordHash: await hashPassword(password) });
  const agent = supertest.agent(h.app);
  expect((await agent.post('/api/admin/auth/login').set('X-Requested-With', 'eyatra').send({ email, password })).status).toBe(200);
  return { get: (u: string) => agent.get(u) };
}

async function book(email: string, name: string) {
  const s = await h.post('/api/flights/search').send({ origin: 'KTM', destination: 'PKR', departureDate: futureDate(20), tripType: 'ONE_WAY', adults: 1, children: 0 });
  const [first, last] = name.split(' ');
  const c = await h
    .post('/api/bookings')
    .set('Idempotency-Key', randomUUID())
    .send({
      outboundOfferId: s.body.outbound[0].offerId,
      passengers: [{ paxType: 'ADULT', title: 'Mr', firstName: first, lastName: last, gender: 'MALE', nationality: 'NP' }],
      contact: { name, email, phone: '9851000001' },
    });
  expect(c.body.booking.status).toBe('RESERVED');
  return c.body.booking as { reference: string; pnr: string };
}

async function payWithDev(ref: string) {
  const init = await h.post(`/api/bookings/${ref}/payments`).send({ gateway: 'dev' });
  const merchantRef = new URL(init.body.initiation.url).pathname.split('/').pop()!;
  const sim = await h.agent.post(`/api/payments/dev/checkout/${merchantRef}`).type('form').send({ outcome: 'SUCCESS' });
  await h.get(sim.headers.location);
}

beforeAll(async () => {
  h = await createHarness();
  admin = await makeAdmin('ops-console@example.com', 'OPERATIONS');

  const t = await book('Ram.Thapa@Example.com', 'Ram Thapa');
  await payWithDev(t.reference);
  const done = await waitFor(async () => (await h.get(`/api/bookings/${t.reference}`)).body.booking, (b) => b.status === 'TICKETED');
  ticketedRef = done.reference;
  ticketedPnr = done.pnr;

  heldRef = (await book('ram.thapa@example.com', 'Ram Thapa')).reference;
  await book('gita@example.com', 'Gita Gurung');
  // A registered customer who hasn't booked yet.
  await h.post('/api/auth/register').send({ email: 'newbie@example.com', password: 'a-long-password', fullName: 'New Customer' });
  await h.post('/api/auth/logout');
});
afterAll(async () => h.close());

describe('GET /api/admin/bookings (extended rows and filters)', () => {
  it('returns payment, ticket and customer fields on each row', async () => {
    const r = await admin.get(`/api/admin/bookings?q=${ticketedRef}`);
    expect(r.status).toBe(200);
    const row = r.body.bookings[0];
    expect(row).toMatchObject({ reference: ticketedRef, paymentStatus: 'SUCCESS', ticketStatus: 'ISSUED', gateway: 'dev', airline: 'Buddha Air' });
    expect(row.ticketNumbers.length).toBeGreaterThan(0);
    expect(row.customerId).toBe(customerIdFor('ram.thapa@example.com'));

    const held = (await admin.get(`/api/admin/bookings?q=${heldRef}`)).body.bookings[0];
    expect(held).toMatchObject({ paymentStatus: 'NONE', ticketStatus: 'NONE' });
    expect(held.holdExpiresAt).toBeTruthy();
  });

  it('filters by payment status, ticket status, status list and departure', async () => {
    const paid = await admin.get('/api/admin/bookings?paymentStatus=SUCCESS');
    expect(paid.body.bookings.map((b: { reference: string }) => b.reference)).toEqual([ticketedRef]);
    const unpaid = await admin.get('/api/admin/bookings?paymentStatus=NONE');
    expect(unpaid.body.total).toBe(2);
    expect((await admin.get('/api/admin/bookings?ticketStatus=ISSUED')).body.total).toBe(1);
    expect((await admin.get('/api/admin/bookings?status=RESERVED,TICKETED')).body.total).toBe(3);
    expect((await admin.get(`/api/admin/bookings?departFrom=${futureDate(21)}`)).body.total).toBe(0);
    expect((await admin.get('/api/admin/bookings?sort=departure')).status).toBe(200);
    expect((await admin.get('/api/admin/bookings?status=NOPE')).status).toBe(400);
  });
});

describe('GET /api/admin/payments (filters)', () => {
  it('filters by gateway and search, and includes the customer', async () => {
    const r = await admin.get('/api/admin/payments?gateway=dev');
    expect(r.body.total).toBe(1);
    expect(r.body.payments[0]).toMatchObject({ reference: ticketedRef, customer: 'Ram Thapa', refund: null });
    expect((await admin.get('/api/admin/payments?gateway=khalti')).body.total).toBe(0);
    expect((await admin.get('/api/admin/payments?q=ram')).body.total).toBe(1);
  });
});

describe('GET /api/admin/customers', () => {
  it('groups bookings by email, case-insensitively, and includes registered non-bookers', async () => {
    const r = await admin.get('/api/admin/customers');
    expect(r.status).toBe(200);
    expect(r.body.stats).toEqual({ total: 3, registered: 1, repeat: 1 });
    const ram = r.body.customers.find((c: { email: string }) => c.email === 'ram.thapa@example.com');
    expect(ram).toMatchObject({ name: 'Ram Thapa', bookings: 2, ticketed: 1, registered: false, favouriteRoute: 'KTM–PKR' });
    expect(ram.totalSpent).toBeGreaterThan(0);
    expect(r.body.customers.find((c: { email: string }) => c.email === 'newbie@example.com')).toMatchObject({ registered: true, bookings: 0 });

    expect((await admin.get('/api/admin/customers?segment=registered')).body.total).toBe(1);
    expect((await admin.get('/api/admin/customers?segment=guest')).body.total).toBe(2);
    expect((await admin.get('/api/admin/customers?q=gita')).body.customers[0].email).toBe('gita@example.com');
  });

  it('returns a profile with bookings and activity', async () => {
    const r = await admin.get(`/api/admin/customers/${customerIdFor('ram.thapa@example.com')}`);
    expect(r.status).toBe(200);
    expect(r.body.customer.email).toBe('ram.thapa@example.com');
    expect(r.body.bookings).toHaveLength(2);
    const types = r.body.activity.map((a: { type: string }) => a.type);
    expect(types).toEqual(expect.arrayContaining(['booking', 'payment', 'ticket']));
    expect((await admin.get(`/api/admin/customers/${customerIdFor('nobody@example.com')}`)).status).toBe(404);
    expect((await admin.get('/api/admin/customers/!!')).status).toBe(404);
  });
});

describe('GET /api/admin/reports and dashboard', () => {
  it('reports totals, routes, payments and airline performance', async () => {
    const r = await admin.get('/api/admin/reports?days=7');
    expect(r.status).toBe(200);
    expect(r.body.days).toBe(7);
    expect(r.body.daily).toHaveLength(7);
    expect(r.body.totals.bookings).toBe(3);
    expect(r.body.totals.pax).toBe(3);
    expect(r.body.routes[0]).toMatchObject({ route: 'KTM–PKR', bookings: 3, ticketed: 1 });
    expect(r.body.payments).toEqual([expect.objectContaining({ gateway: 'dev', attempts: 1, success: 1 })]);
    expect(r.body.airlines[0]).toMatchObject({ code: 'U4', bookings: 3, ticketingSuccessRate: 1 });
    expect(r.body.totals.revenue).toBe(r.body.payments[0].amount);
    expect((await admin.get('/api/admin/reports?days=400')).status).toBe(400);
  });

  it('hides reports from support staff', async () => {
    const support = await makeAdmin('support-console@example.com', 'SUPPORT');
    expect((await support.get('/api/admin/reports')).status).toBe(403);
  });

  it('adds bookingsDaily and cancelled to the dashboard', async () => {
    const r = await admin.get('/api/admin/dashboard');
    expect(r.body.bookingsDaily).toHaveLength(30);
    expect(r.body.bookingsDaily.at(-1)).toMatchObject({ count: 3, ticketed: 1 });
    expect(r.body.totals.cancelled).toBe(0);
  });
});

describe('POST /api/bookings/lookup by PNR', () => {
  it('finds a booking by airline PNR and email', async () => {
    const r = await h.post('/api/bookings/lookup').send({ reference: ticketedPnr.toLowerCase(), email: 'ram.thapa@example.com' });
    expect(r.status).toBe(200);
    expect(r.body.booking.reference).toBe(ticketedRef);
    expect((await h.post('/api/bookings/lookup').send({ reference: ticketedPnr, email: 'gita@example.com' })).status).toBe(404);
    expect((await h.post('/api/bookings/lookup').send({ reference: 'x', email: 'gita@example.com' })).status).toBe(400);
  });
});

describe('customer password reset', () => {
  const email = 'reset-me@example.com';
  const codeFromMail = () => {
    const m = [...h.mailer.sent].reverse().find((x) => x.to === email);
    return m?.text.match(/\b(\d{6})\b/)?.[1];
  };

  beforeAll(async () => {
    await h.post('/api/auth/register').send({ email, password: 'original-password', fullName: 'Reset Me' });
    await h.post('/api/auth/logout');
  });

  it('answers the same for unknown emails and sends nothing', async () => {
    const before = h.mailer.sent.length;
    const r = await h.post('/api/auth/password/forgot').send({ email: 'ghost@example.com' });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, expiresInMinutes: 15 });
    expect(h.mailer.sent.length).toBe(before);
  });

  it('emails a code, verifies it, and changes the password once', async () => {
    expect((await h.post('/api/auth/password/forgot').send({ email })).status).toBe(200);
    const code = codeFromMail();
    expect(code).toMatch(/^\d{6}$/);
    const wrong = code === '000000' ? '111111' : '000000';

    expect((await h.post('/api/auth/password/verify').send({ email, code: wrong })).status).toBe(400);
    expect((await h.post('/api/auth/password/verify').send({ email, code })).status).toBe(200);
    expect((await h.post('/api/auth/password/reset').send({ email, code, password: 'short' })).status).toBe(400);
    expect((await h.post('/api/auth/password/reset').send({ email, code, password: 'brand-new-password' })).status).toBe(200);
    // Code is single use.
    expect((await h.post('/api/auth/password/reset').send({ email, code, password: 'another-password-1' })).status).toBe(400);

    expect((await h.post('/api/auth/login').send({ email, password: 'original-password' })).status).toBe(401);
    expect((await h.post('/api/auth/login').send({ email, password: 'brand-new-password' })).status).toBe(200);
    await h.post('/api/auth/logout');
  });

  it('locks a code after 5 wrong attempts', async () => {
    await h.db.update(schema.passwordResets).set({ createdAt: new Date(Date.now() - 60_000) }); // skip resend throttle
    await h.post('/api/auth/password/forgot').send({ email });
    const code = codeFromMail()!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await h.post('/api/auth/password/verify').send({ email, code: wrong })).status).toBe(400);
    expect((await h.post('/api/auth/password/verify').send({ email, code })).status).toBe(400);
  });
});
