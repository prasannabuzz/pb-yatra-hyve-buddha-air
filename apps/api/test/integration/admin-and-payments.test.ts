import { randomUUID } from 'node:crypto';
import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema } from '../../src/db/client';
import { hashPassword } from '../../src/modules/auth/auth';
import { esewaSignature } from '../../src/integrations/payments/esewa.gateway';
import { createHarness, futureDate, waitFor, type Harness } from '../support/harness';

let h: Harness;

async function makeAdmin(email: string, role: string, password = 'admin-password-123') {
  await h.db.insert(schema.adminUsers).values({ email, fullName: role, role, passwordHash: await hashPassword(password) });
  const agent = supertest.agent(h.app);
  const r = await agent.post('/api/admin/auth/login').set('X-Requested-With', 'eyatra').send({ email, password });
  expect(r.status).toBe(200);
  return {
    get: (u: string) => agent.get(u),
    post: (u: string) => agent.post(u).set('X-Requested-With', 'eyatra'),
  };
}

async function reservedBooking(email: string) {
  const s = await h.post('/api/flights/search').send({ origin: 'KTM', destination: 'PKR', departureDate: futureDate(30), tripType: 'ONE_WAY', adults: 1, children: 0 });
  const c = await h
    .post('/api/bookings')
    .set('Idempotency-Key', randomUUID())
    .send({
      outboundOfferId: s.body.outbound[0].offerId,
      passengers: [{ paxType: 'ADULT', title: 'Ms', firstName: 'Sita', lastName: 'Rai', gender: 'FEMALE', nationality: 'NP' }],
      contact: { name: 'Sita Rai', email, phone: '9851000000' },
    });
  expect(c.body.booking.status).toBe('RESERVED');
  return c.body.booking as { reference: string; totalAmount: number };
}

beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => h.close());

describe('eSewa payment verification', () => {
  it('builds a signed form, then verifies server-to-server before marking paid', async () => {
    const b = await reservedBooking('esewa@example.com');
    const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'esewa' });
    expect(init.status).toBe(200);
    const { action, fields } = init.body.initiation;
    expect(action).toBe('https://rc-epay.esewa.com.np/api/epay/main/v2/form');
    expect(fields.total_amount).toBe(String(b.totalAmount));
    expect(fields.signature).toBe(esewaSignature('test-secret', fields, fields.signed_field_names));
    expect(fields.success_url).toContain(`/api/payments/callback/esewa/${fields.transaction_uuid}`);

    // Callback with a FORGED "COMPLETE" payload but eSewa status API says PENDING → not paid.
    const realFetch = globalThis.fetch;
    let esewaStatus = 'PENDING';
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init2) => {
      const url = String(input);
      if (url.startsWith('https://rc.esewa.com.np/api/epay/transaction/status/')) {
        const u = new URL(url);
        expect(u.searchParams.get('transaction_uuid')).toBe(fields.transaction_uuid);
        return new Response(JSON.stringify({ product_code: 'EPAYTEST', transaction_uuid: fields.transaction_uuid, total_amount: Number(fields.total_amount), status: esewaStatus, ref_id: 'REF123' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return realFetch(input, init2);
    });
    try {
      const forged = Buffer.from(JSON.stringify({ status: 'COMPLETE', transaction_uuid: fields.transaction_uuid, total_amount: fields.total_amount, signed_field_names: 'status', signature: 'bad' })).toString('base64');
      const cb1 = await h.get(`/api/payments/callback/esewa/${fields.transaction_uuid}?data=${encodeURIComponent(forged)}`);
      expect(cb1.headers.location).toContain('payment=pending');
      const mid = (await h.get(`/api/bookings/${b.reference}`)).body.booking;
      expect(mid.status).toBe('PAYMENT_PENDING');

      esewaStatus = 'COMPLETE';
      const cb2 = await h.get(`/api/payments/callback/esewa/${fields.transaction_uuid}`);
      expect(cb2.headers.location).toContain('payment=success');
      const done = await waitFor(async () => (await h.get(`/api/bookings/${b.reference}`)).body.booking, (x) => x.status === 'TICKETED');
      expect(done.status).toBe('TICKETED');

      // Callback replay does not double-process
      await h.get(`/api/payments/callback/esewa/${fields.transaction_uuid}`);
      const payments = await h.db.select().from(schema.payments).where(eq(schema.payments.merchantReference, fields.transaction_uuid));
      expect(payments).toHaveLength(1);
      expect(payments[0]).toMatchObject({ status: 'SUCCESS', gatewayReference: 'REF123' });
    } finally {
      spy.mockRestore();
    }
  });

  it('rejects an amount mismatch from the gateway', async () => {
    const b = await reservedBooking('esewa2@example.com');
    const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'esewa' });
    const uuid = init.body.initiation.fields.transaction_uuid;
    const realFetch = globalThis.fetch;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, i2) =>
      String(input).startsWith('https://rc.esewa.com.np')
        ? new Response(JSON.stringify({ status: 'COMPLETE', total_amount: 10, ref_id: 'X' }), { status: 200, headers: { 'content-type': 'application/json' } })
        : realFetch(input, i2),
    );
    try {
      await h.get(`/api/payments/callback/esewa/${uuid}`);
      const [p] = await h.db.select().from(schema.payments).where(eq(schema.payments.merchantReference, uuid));
      expect(p.status).toBe('FAILED');
      expect(p.failureReason).toMatch(/Amount mismatch/);
      const bk = (await h.get(`/api/bookings/${b.reference}`)).body.booking;
      expect(bk.status).toBe('PAYMENT_FAILED');
    } finally {
      spy.mockRestore();
    }
  });

  it('refuses unknown / unconfigured gateways', async () => {
    const b = await reservedBooking('kh@example.com');
    const r = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'khalti' });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('PAYMENT_GATEWAY_NOT_CONFIGURED');
  });
});

describe('admin', () => {
  it('requires authentication and enforces roles', async () => {
    expect((await h.get('/api/admin/dashboard')).status).toBe(401);
    const support = await makeAdmin('support@eyatra.test', 'SUPPORT');
    expect((await support.get('/api/admin/dashboard')).status).toBe(200);
    expect((await support.get('/api/admin/users')).status).toBe(403);
    expect((await support.post('/api/admin/system/run-jobs').send({})).status).toBe(403);
  });

  it('locks the account after repeated failed logins', async () => {
    await h.db.insert(schema.adminUsers).values({ email: 'lock@eyatra.test', fullName: 'L', role: 'SUPPORT', passwordHash: await hashPassword('right-password-1') });
    const a = supertest.agent(h.app);
    for (let i = 0; i < 5; i++) await a.post('/api/admin/auth/login').set('X-Requested-With', 'eyatra').send({ email: 'lock@eyatra.test', password: 'wrong' });
    const r = await a.post('/api/admin/auth/login').set('X-Requested-With', 'eyatra').send({ email: 'lock@eyatra.test', password: 'right-password-1' });
    expect(r.status).toBe(401);
    expect(r.body.error.message).toMatch(/locked/);
  });

  it('dashboard, search, booking detail with history & masked API logs', async () => {
    const ops = await makeAdmin('ops@eyatra.test', 'OPERATIONS');
    const b = await reservedBooking('detail@example.com');
    const d = await ops.get('/api/admin/dashboard');
    expect(d.body.totals.bookings).toBeGreaterThan(0);
    expect(d.body.revenue.last30Days.gross).toBeGreaterThan(0);

    const byName = await ops.get('/api/admin/bookings?q=sita');
    expect(byName.body.bookings.some((x: { reference: string }) => x.reference === b.reference)).toBe(true);
    const byRef = await ops.get(`/api/admin/bookings?q=${b.reference}`);
    expect(byRef.body.total).toBe(1);
    const byDate = await ops.get(`/api/admin/bookings?travelDate=${futureDate(30)}`);
    expect(byDate.body.total).toBeGreaterThan(0);

    const detail = await ops.get(`/api/admin/bookings/${b.reference}`);
    expect(detail.body.history.map((x: { toStatus: string }) => x.toStatus)).toContain('RESERVED');
    const logs = await ops.get('/api/admin/api-logs?provider=buddha-air&operation=flight-search');
    const serialized = JSON.stringify(logs.body.logs);
    expect(serialized).not.toContain('stub-pass');
    expect(serialized).toContain('[REDACTED]');
    const reserveLog = detail.body.apiCalls.find((x: { operation: string }) => x.operation === 'flight-reserve');
    expect(JSON.stringify(reserveLog.requestBody)).not.toContain('detail@example.com');
  });

  it('resolves a cancellation request and processes the refund (finance only)', async () => {
    const ops = await makeAdmin('ops2@eyatra.test', 'OPERATIONS');
    const fin = await makeAdmin('fin@eyatra.test', 'FINANCE');
    const b = await reservedBooking('refund@example.com');
    const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'dev' });
    const mref = new URL(init.body.initiation.url).pathname.split('/').pop();
    await h.agent.post(`/api/payments/dev/checkout/${mref}`).type('form').send({ outcome: 'SUCCESS' });
    await h.get(`/api/payments/callback/dev/${mref}`);
    await waitFor(async () => (await h.get(`/api/bookings/${b.reference}`)).body.booking, (x) => x.status === 'TICKETED');
    await h.post(`/api/bookings/${b.reference}/cancel`).send({ reason: 'Change of plans' });

    expect((await fin.post(`/api/admin/bookings/${b.reference}/cancellation`).send({ approve: true, note: 'done' })).status).toBe(403);
    const res = await ops.post(`/api/admin/bookings/${b.reference}/cancellation`).send({ approve: true, note: 'Cancelled with Buddha Air ops desk', refundAmount: 5000 });
    expect(res.status).toBe(200);
    expect(res.body.booking.status).toBe('REFUND_PENDING');

    const refunds = await fin.get('/api/admin/refunds');
    const rf = refunds.body.refunds.find((x: { reference: string }) => x.reference === b.reference).refund;
    expect((await ops.post(`/api/admin/refunds/${rf.id}/process`).send({ gatewayReference: 'RFND-1' })).status).toBe(403);
    expect((await fin.post(`/api/admin/refunds/${rf.id}/process`).send({ gatewayReference: 'RFND-1' })).status).toBe(200);
    expect((await h.get(`/api/bookings/${b.reference}`)).body.booking.status).toBe('REFUNDED');

    const audits = await h.db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, 'admin.refund.process'));
    expect(audits).toHaveLength(1);
  });

  it('reports system configuration without secrets', async () => {
    const sa = await makeAdmin('root@eyatra.test', 'SUPER_ADMIN');
    const r = await sa.get('/api/admin/system');
    expect(r.body.airlines[0]).toMatchObject({ code: 'buddha-air', configured: true });
    expect(JSON.stringify(r.body)).not.toContain('stub-pass');
    expect(JSON.stringify(r.body)).not.toContain('test-secret');
  });
});

describe('provider not configured', () => {
  it('search fails clearly instead of showing data', async () => {
    const h2 = await createHarness({ BUDDHA_AIR_BASE_URL: '' as string });
    try {
      const r = await h2.post('/api/flights/search').send({ origin: 'KTM', destination: 'PKR', departureDate: futureDate(5), tripType: 'ONE_WAY', adults: 1 });
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe('PROVIDER_NOT_CONFIGURED');
      expect((await h2.get('/api/airports')).body.airports).toEqual([]);
    } finally {
      await h2.close();
      // restore the shared harness globals
      const { setDb } = await import('../../src/db/client');
      const { setEnv } = await import('../../src/config/env');
      setEnv(h.env);
      setDb({ db: h.db, kind: 'pglite', close: async () => undefined, migrate: async () => undefined });
    }
  });
});
