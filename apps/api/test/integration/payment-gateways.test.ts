import { createHmac, generateKeyPairSync, randomUUID, createVerify } from 'node:crypto';
import supertest from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema } from '../../src/db/client';
import { hashPassword } from '../../src/modules/auth/auth';
import { createHarness, futureDate, type Harness } from '../support/harness';

let h: Harness;
let superAdmin: Awaited<ReturnType<typeof makeAdmin>>;
const SK_TEST = 'sk_test_51ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789secret';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
void publicKey;

async function makeAdmin(email: string, role: string, password = 'admin-password-123') {
  await h.db.insert(schema.adminUsers).values({ email, fullName: role, role, passwordHash: await hashPassword(password) });
  const agent = supertest.agent(h.app);
  expect((await agent.post('/api/admin/auth/login').set('X-Requested-With', 'eyatra').send({ email, password })).status).toBe(200);
  return {
    get: (u: string) => agent.get(u),
    put: (u: string) => agent.put(u).set('X-Requested-With', 'eyatra'),
  };
}

/** A reserved booking quoted in USD (foreign national) or NPR. */
async function reservedBooking(nationality: 'NP' | 'US') {
  const s = await h.post('/api/flights/search').send({ origin: 'KTM', destination: 'PKR', departureDate: futureDate(30), tripType: 'ONE_WAY', nationality, adults: 1, children: 0 });
  const c = await h
    .post('/api/bookings')
    .set('Idempotency-Key', randomUUID())
    .send({
      outboundOfferId: s.body.outbound[0].offerId,
      passengers: [{ paxType: 'ADULT', title: 'Mr', firstName: 'Jo', lastName: 'Smith', gender: 'MALE', nationality }],
      contact: { name: 'Jo Smith', email: `jo-${randomUUID().slice(0, 6)}@example.com`, phone: '+14155550123' },
    });
  expect(c.body.booking.status).toBe('RESERVED');
  return c.body.booking as { reference: string; totalAmount: number; currency: string };
}

type Route = (url: string, init: RequestInit | undefined) => Response | Promise<Response> | undefined;
function mockProviders(routes: Route[]) {
  const real = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    for (const r of routes) {
      const out = r(url, init);
      if (out) {
        calls.push({ url, init });
        return out;
      }
    }
    return real(input, init);
  });
  return { calls, spy };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const bodyOf = (init?: RequestInit) => String(init?.body ?? '');

beforeAll(async () => {
  h = await createHarness();
  superAdmin = await makeAdmin('super@example.com', 'SUPER_ADMIN');
});
afterAll(async () => h.close());
afterEach(() => vi.restoreAllMocks());

const methodsFor = async () => ((await h.get('/api/meta')).body.paymentMethods as { code: string }[]).map((m) => m.code);

describe('admin payment gateway management', () => {
  it('lists all six gateways with status and never returns secrets', async () => {
    const r = await superAdmin.get('/api/admin/payment-gateways');
    expect(r.status).toBe(200);
    expect(r.body.gateways.map((g: { code: string }) => g.code)).toEqual(['esewa', 'khalti', 'connectips', 'stripe', 'paypal', 'bankcard']);
    // eSewa is enabled from the legacy env vars until an admin saves settings.
    const esewa = r.body.gateways.find((g: { code: string }) => g.code === 'esewa');
    expect(esewa).toMatchObject({ enabled: true, state: 'TEST', source: 'env' });
    expect(esewa.sandbox.fields.secretKey).toEqual({ value: null, set: true });
    expect(JSON.stringify(r.body)).not.toContain('test-secret');
    expect(r.body.gateways.find((g: { code: string }) => g.code === 'paypal').state).toBe('DISABLED');
  });

  it('rejects enabling a gateway with incomplete credentials, and non-super-admins', async () => {
    const bad = await superAdmin.put('/api/admin/payment-gateways/stripe').send({ enabled: true });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fields['sandbox.secretKey']).toBeTruthy();
    expect(await methodsFor()).not.toContain('stripe');

    const finance = await makeAdmin('fin@example.com', 'FINANCE');
    expect((await finance.put('/api/admin/payment-gateways/stripe').send({ enabled: false })).status).toBe(403);
    expect((await finance.get('/api/admin/payment-gateways')).status).toBe(200);
  });

  it('validates credential formats', async () => {
    const r = await superAdmin.put('/api/admin/payment-gateways/stripe').send({ sandbox: { secretKey: 'sk_live_wrongmode000000000' } });
    expect(r.status).toBe(400);
    expect(r.body.error.details.fields['sandbox.secretKey']).toMatch(/sk_test_/);
    const pem = await superAdmin.put('/api/admin/payment-gateways/connectips').send({ sandbox: { privateKey: 'not a key' } });
    expect(pem.body.error.details.fields['sandbox.privateKey']).toMatch(/PEM/);
  });

  it('stores secrets encrypted, keeps them when left blank, and reflects enable/disable on the customer meta', async () => {
    const save = await superAdmin.put('/api/admin/payment-gateways/stripe').send({ enabled: true, environment: 'sandbox', sandbox: { secretKey: SK_TEST, webhookSecret: 'whsec_test_123456789012', publishableKey: 'pk_test_abc' } });
    expect(save.status).toBe(200);
    expect(save.body.gateway).toMatchObject({ state: 'TEST', ready: true });
    expect(JSON.stringify(save.body)).not.toContain(SK_TEST);
    expect(save.body.gateway.sandbox.fields.publishableKey.value).toBe('pk_test_abc');

    const [row] = await h.db.select().from(schema.paymentGatewaySettings).where(eq(schema.paymentGatewaySettings.code, 'stripe'));
    expect(JSON.stringify(row)).not.toContain(SK_TEST);
    expect(JSON.stringify(row.secrets)).toContain('v1:');

    expect(await methodsFor()).toContain('stripe');
    const meta = JSON.stringify((await h.get('/api/meta')).body);
    expect(meta).not.toContain(SK_TEST);

    // Blank secret on a later save keeps the stored one.
    await superAdmin.put('/api/admin/payment-gateways/stripe').send({ sandbox: { secretKey: '', publishableKey: 'pk_test_new' } });
    expect(h.ctx.payments.settings.resolve('stripe').values.secretKey).toBe(SK_TEST);

    await superAdmin.put('/api/admin/payment-gateways/stripe').send({ enabled: false });
    expect(await methodsFor()).not.toContain('stripe');
    const b = await reservedBooking('US');
    expect((await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'stripe' })).status).toBe(503);
    await superAdmin.put('/api/admin/payment-gateways/stripe').send({ enabled: true });

    const audits = await h.db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, 'admin.payment_gateway.update'));
    expect(audits.length).toBeGreaterThan(0);
    expect(JSON.stringify(audits)).not.toContain(SK_TEST);
  });

  it('keeps separate sandbox and production credentials', async () => {
    await superAdmin.put('/api/admin/payment-gateways/khalti').send({ enabled: true, environment: 'sandbox', sandbox: { secretKey: 'khalti-test-secret-key' } });
    expect(h.ctx.payments.settings.resolve('khalti').values.secretKey).toBe('khalti-test-secret-key');
    // Switching to production with no live key is refused rather than silently reusing the test key.
    const sw = await superAdmin.put('/api/admin/payment-gateways/khalti').send({ environment: 'production' });
    expect(sw.status).toBe(400);
    const ok = await superAdmin.put('/api/admin/payment-gateways/khalti').send({ environment: 'production', production: { secretKey: 'khalti-live-secret-key' } });
    expect(ok.body.gateway).toMatchObject({ state: 'LIVE', environment: 'production' });
    expect(h.ctx.payments.settings.resolve('khalti').values.secretKey).toBe('khalti-live-secret-key');
  });
});

describe('Stripe', () => {
  it('creates a Checkout Session, verifies server-side, and confirms via signed webhook', async () => {
    const b = await reservedBooking('US');
    expect(b.currency).toBe('USD');
    const m = mockProviders([
      (url, init) => {
        if (url === 'https://api.stripe.com/v1/checkout/sessions' && init?.method === 'POST') {
          expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${SK_TEST}`);
          const f = new URLSearchParams(bodyOf(init));
          expect(f.get('line_items[0][price_data][currency]')).toBe('usd');
          expect(f.get('line_items[0][price_data][unit_amount]')).toBe(String(Math.round(b.totalAmount * 100)));
          expect(f.get('cancel_url')).toContain('?result=cancel');
          expect(f.get('payment_method_types[0]')).toBeNull();
          return json({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
        }
      },
    ]);
    const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'stripe' });
    expect(init.status).toBe(200);
    expect(init.body.initiation).toMatchObject({ kind: 'redirect', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    m.spy.mockRestore();

    const [pay] = await h.db.select().from(schema.payments).where(eq(schema.payments.gatewayReference, 'cs_test_1'));
    expect(pay.currency).toBe('USD');

    // Webhook with a bad signature is rejected and changes nothing.
    const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { client_reference_id: pay.merchantReference } } });
    const bad = await supertest(h.app).post('/api/payments/webhook/stripe').set('stripe-signature', 't=1,v1=deadbeef').set('content-type', 'application/json').send(payload);
    expect(bad.status).toBe(401);

    // Genuinely signed webhook, but Stripe's own API still says unpaid → stays pending (status never trusted from the event).
    const sign = (body: string) => {
      const t = Math.floor(Date.now() / 1000);
      return `t=${t},v1=${createHmac('sha256', 'whsec_test_123456789012').update(`${t}.${body}`).digest('hex')}`;
    };
    let paid = 'unpaid';
    mockProviders([(url) => (url === 'https://api.stripe.com/v1/checkout/sessions/cs_test_1' ? json({ id: 'cs_test_1', payment_status: paid, status: paid === 'paid' ? 'complete' : 'open', amount_total: Math.round(b.totalAmount * 100), currency: 'usd' }) : undefined)]);
    const hook = () => supertest(h.app).post('/api/payments/webhook/stripe').set('stripe-signature', sign(payload)).set('content-type', 'application/json').send(payload);
    expect((await hook()).status).toBe(200);
    expect((await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id)))[0].status).toBe('PENDING');

    paid = 'paid';
    const ok = await hook();
    expect(ok.body).toMatchObject({ received: true, handled: true });
    expect((await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id)))[0]).toMatchObject({ status: 'SUCCESS', verifiedAmount: b.totalAmount });
  });

  it('records a customer cancellation (verified unpaid) and lets them retry', async () => {
    const b = await reservedBooking('US');
    mockProviders([(url, init) => (url === 'https://api.stripe.com/v1/checkout/sessions' && init?.method === 'POST' ? json({ id: 'cs_test_cancel', url: 'https://checkout.stripe.com/x' }) : undefined)]);
    const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'stripe' });
    const [pay] = await h.db.select().from(schema.payments).where(eq(schema.payments.gatewayReference, 'cs_test_cancel'));
    vi.restoreAllMocks();
    mockProviders([(url) => (url === 'https://api.stripe.com/v1/checkout/sessions/cs_test_cancel' ? json({ id: 'cs_test_cancel', payment_status: 'unpaid', status: 'open', amount_total: Math.round(b.totalAmount * 100), currency: 'usd' }) : undefined)]);
    expect(init.status).toBe(200);
    const cb = await h.get(`/api/payments/callback/stripe/${pay.merchantReference}?result=cancel`);
    expect(cb.status).toBe(303);
    expect(cb.headers.location).toContain(`/booking/${b.reference}?payment=cancelled`);
    expect((await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id)))[0]).toMatchObject({ status: 'CANCELLED', failureReason: 'Cancelled by customer' });
    expect((await h.get(`/api/bookings/${b.reference}`)).body.booking.status).toBe('PAYMENT_FAILED');
    vi.restoreAllMocks();
    mockProviders([(url, init2) => (url === 'https://api.stripe.com/v1/checkout/sessions' && init2?.method === 'POST' ? json({ id: 'cs_test_retry', url: 'https://checkout.stripe.com/y' }) : undefined)]);
    expect((await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'stripe' })).status).toBe(200);
  });

  it('never marks a cancelled-but-actually-paid payment as cancelled', async () => {
    const b = await reservedBooking('US');
    mockProviders([(url, init) => (url === 'https://api.stripe.com/v1/checkout/sessions' && init?.method === 'POST' ? json({ id: 'cs_test_race', url: 'https://checkout.stripe.com/z' }) : undefined)]);
    await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'stripe' });
    const [pay] = await h.db.select().from(schema.payments).where(eq(schema.payments.gatewayReference, 'cs_test_race'));
    vi.restoreAllMocks();
    mockProviders([(url) => (url === 'https://api.stripe.com/v1/checkout/sessions/cs_test_race' ? json({ id: 'cs_test_race', payment_status: 'paid', status: 'complete', amount_total: Math.round(b.totalAmount * 100), currency: 'usd' }) : undefined)]);
    const cb = await h.get(`/api/payments/callback/stripe/${pay.merchantReference}?result=cancel`);
    expect(cb.headers.location).toContain('payment=success');
  });
});

describe('Bank Card', () => {
  it('runs on the Stripe credentials, is card-only, and advertises the accepted networks', async () => {
    const save = await superAdmin.put('/api/admin/payment-gateways/bankcard').send({ enabled: true, environment: 'sandbox', common: { provider: 'stripe', networks: ['visa', 'mastercard'] } });
    expect(save.status).toBe(200);
    const meta = (await h.get('/api/meta')).body.paymentMethods as { code: string; networks?: string[] }[];
    expect(meta.find((m) => m.code === 'bankcard')?.networks).toEqual(['visa', 'mastercard']);

    const b = await reservedBooking('US');
    mockProviders([
      (url, init) => {
        if (url === 'https://api.stripe.com/v1/checkout/sessions' && init?.method === 'POST') {
          expect(new URLSearchParams(bodyOf(init)).get('payment_method_types[0]')).toBe('card');
          return json({ id: 'cs_test_card', url: 'https://checkout.stripe.com/card' });
        }
      },
    ]);
    const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'bankcard' });
    expect(init.status).toBe(200);
    expect((await h.db.select().from(schema.payments).where(eq(schema.payments.gatewayReference, 'cs_test_card')))[0].gateway).toBe('bankcard');
  });

  it('is refused for NPR bookings (USD only)', async () => {
    const b = await reservedBooking('NP');
    expect((await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'bankcard' })).status).toBe(503);
  });
});

describe('PayPal', () => {
  it('creates an order, then captures server-side once approved', async () => {
    await superAdmin.put('/api/admin/payment-gateways/paypal').send({ enabled: true, environment: 'sandbox', sandbox: { clientId: 'client-id', clientSecret: 'client-secret' } });
    const b = await reservedBooking('US');
    let orderStatus = 'CREATED';
    let captured = false;
    mockProviders([
      (url) => (url === 'https://api-m.sandbox.paypal.com/v1/oauth2/token' ? json({ access_token: 'tok', expires_in: 300 }) : undefined),
      (url, init) => {
        if (url === 'https://api-m.sandbox.paypal.com/v2/checkout/orders' && init?.method === 'POST') {
          const body = JSON.parse(bodyOf(init));
          expect(body.purchase_units[0].amount).toEqual({ currency_code: 'USD', value: b.totalAmount.toFixed(2) });
          expect(body.payment_source.paypal.experience_context.cancel_url).toContain('?result=cancel');
          return json({ id: 'ORDER1', status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER1' }] });
        }
      },
      (url, init) => {
        if (url === 'https://api-m.sandbox.paypal.com/v2/checkout/orders/ORDER1/capture' && init?.method === 'POST') {
          captured = true;
          orderStatus = 'COMPLETED';
          return json({ id: 'ORDER1', status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ id: 'CAP1', status: 'COMPLETED', amount: { currency_code: 'USD', value: b.totalAmount.toFixed(2) } }] } }] });
        }
      },
      (url, init) => (url === 'https://api-m.sandbox.paypal.com/v2/checkout/orders/ORDER1' && (!init?.method || init.method === 'GET') ? json({ id: 'ORDER1', status: orderStatus }) : undefined),
    ]);
    const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'paypal' });
    expect(init.body.initiation.url).toContain('paypal.com/checkoutnow');
    const [pay] = await h.db.select().from(schema.payments).where(eq(schema.payments.gatewayReference, 'ORDER1'));

    // Not approved yet → pending, nothing captured.
    expect((await h.get(`/api/payments/callback/paypal/${pay.merchantReference}?token=ORDER1`)).headers.location).toContain('payment=pending');
    expect(captured).toBe(false);

    orderStatus = 'APPROVED';
    const done = await h.get(`/api/payments/callback/paypal/${pay.merchantReference}?token=ORDER1&PayerID=X`);
    expect(done.headers.location).toContain('payment=success');
    expect(captured).toBe(true);
    expect((await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id)))[0]).toMatchObject({ status: 'SUCCESS', gatewayReference: 'CAP1' });
  });

  it('surfaces rejected credentials as a failed initiation', async () => {
    const b = await reservedBooking('US');
    mockProviders([(url) => (url === 'https://api-m.sandbox.paypal.com/v1/oauth2/token' ? json({ error: 'invalid_client' }, 401) : undefined)]);
    // cached token from the previous test is still valid, so force a different client id
    await superAdmin.put('/api/admin/payment-gateways/paypal').send({ sandbox: { clientId: 'other-client-id' } });
    const r = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'paypal' });
    expect(r.status).toBe(422);
    expect((await h.get(`/api/bookings/${b.reference}`)).body.booking.status).toBe('PAYMENT_FAILED');
  });
});

describe('ConnectIPS', () => {
  it('posts a signed form, validates server-side, and accepts the registered return URLs', async () => {
    const save = await superAdmin.put('/api/admin/payment-gateways/connectips').send({
      enabled: true,
      environment: 'sandbox',
      sandbox: { merchantId: '123', appId: 'MER-123-APP-1', appName: 'EYATRA', password: 'pw-secret-1', privateKey },
    });
    expect(save.status).toBe(200);
    expect(JSON.stringify(save.body)).not.toContain('BEGIN PRIVATE KEY');
    expect(save.body.gateway.registerUrls.map((u: { url: string }) => u.url)).toEqual(['http://api.test/api/payments/return/connectips/success', 'http://api.test/api/payments/return/connectips/failure']);

    const b = await reservedBooking('NP');
    const init = await h.post(`/api/bookings/${b.reference}/payments`).send({ gateway: 'connectips' });
    expect(init.status).toBe(200);
    const { action, fields } = init.body.initiation;
    expect(action).toBe('https://uat.connectips.com:7443/connectipswebgw/loginpage');
    expect(fields).toMatchObject({ MERCHANTID: '123', APPID: 'MER-123-APP-1', TXNCRNCY: 'NPR', TXNAMT: String(Math.round(b.totalAmount * 100)) });
    expect(fields.TXNDATE).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    const msg = ['MERCHANTID', 'APPID', 'APPNAME', 'TXNID', 'TXNDATE', 'TXNCRNCY', 'TXNAMT', 'REFERENCEID', 'REMARKS', 'PARTICULARS'].map((k) => `${k}=${fields[k]}`).join(',') + ',TOKEN=TOKEN';
    const { createPublicKey } = await import('node:crypto');
    const pub = createPublicKey(privateKey).export({ type: 'spki', format: 'pem' });
    expect(createVerify('RSA-SHA256').update(msg).verify(pub, fields.TOKEN, 'base64')).toBe(true);

    let validated = 'FAILED';
    mockProviders([
      (url, init2) => {
        if (url === 'https://uat.connectips.com:7443/connectipswebws/api/creditor/validatetxn') {
          expect((init2!.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('MER-123-APP-1:pw-secret-1').toString('base64')}`);
          const body = JSON.parse(bodyOf(init2));
          expect(body).toMatchObject({ referenceId: fields.TXNID, txnAmt: Math.round(b.totalAmount * 100) });
          return json(validated === 'SUCCESS' ? { status: 'SUCCESS', statusDesc: 'SUCCESS', txnAmt: body.txnAmt } : { status: 'FAILED', statusDesc: 'TRANSACTION NOT FOUND' });
        }
      },
    ]);
    // Failure return with the txn not yet found stays pending (customer may still be completing).
    const early = await h.get(`/api/payments/return/connectips/success?TXNID=${fields.TXNID}`);
    expect(early.headers.location).toContain(`/booking/${b.reference}?payment=pending`);
    validated = 'SUCCESS';
    const ok = await h.get(`/api/payments/return/connectips/success?TXNID=${fields.TXNID}`);
    expect(ok.headers.location).toContain('payment=success');
    // Unknown transaction id never 500s.
    expect((await h.get('/api/payments/return/connectips/success?TXNID=NOPE')).status).toBe(303);
  });
});

describe('customer payment options by currency', () => {
  it('NPR bookings can use Nepal methods only; USD bookings the international ones', async () => {
    const meta = (await h.get('/api/meta')).body.paymentMethods as { code: string; currencies: string[] }[];
    const npr = meta.filter((m) => m.currencies.includes('NPR')).map((m) => m.code);
    const usd = meta.filter((m) => m.currencies.includes('USD')).map((m) => m.code);
    expect(npr).toEqual(expect.arrayContaining(['esewa', 'khalti', 'connectips']));
    expect(npr).not.toContain('stripe');
    expect(usd).toEqual(expect.arrayContaining(['stripe', 'paypal', 'bankcard']));
    expect(usd).not.toContain('esewa');
  });
});
