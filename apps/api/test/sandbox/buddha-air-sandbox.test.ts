/**
 * Live integration tests against the REAL Buddha Air sandbox (UAT).
 *
 *   npm run test:integration:sandbox -w @eyatra/api
 *
 * Credentials come from apps/api/.env (BUDDHA_AIR_BASE_URL / USERNAME / PASSWORD / AGENCY_ID).
 * Read-only by default (sectors, search, flight status, error handling).
 *   SANDBOX_RESERVE=1  also holds a seat (no billing).
 *   SANDBOX_ISSUE=1    also issues a ticket, then looks it up and downloads the invoice. UAT only — it
 *                      deducts the sandbox agency balance, so it is refused unless BUDDHA_AIR_ENV=sandbox.
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv, setEnv } from '../../src/config/env';
import { createDb, setDb } from '../../src/db/client';
import { BuddhaAirProvider } from '../../src/integrations/airlines/buddha-air/buddha-air.provider';
import { calculateNetFare, taxRegimeFor } from '../../src/modules/fares/fare-calculator';

if (existsSync('.env')) process.loadEnvFile('.env');

const enabled = process.env.SANDBOX_INTEGRATION === '1';
const d = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

describe.skipIf(!enabled)('Buddha Air sandbox (live)', () => {
  let provider: BuddhaAirProvider;
  let close: () => Promise<void>;
  const base = { origin: 'KTM', destination: 'PKR', tripType: 'ONE_WAY' as const, adults: 1, children: 0 };

  beforeAll(async () => {
    const env = loadEnv({ ...process.env, NODE_ENV: 'test', DATABASE_URL: 'pglite:memory' });
    setEnv(env);
    const h = await createDb(env.DATABASE_URL);
    await h.migrate();
    setDb(h);
    close = h.close;
    provider = new BuddhaAirProvider(env);
    expect(provider.isConfigured()).toBe(true);
    expect(provider.environment()).toBe('sandbox');
  });
  afterAll(async () => close?.());

  it('lists sectors', async () => {
    const sectors = await provider.getSectors();
    expect(sectors.map((s) => s.code)).toEqual(expect.arrayContaining(['KTM', 'PKR', 'BIR']));
  });

  it('searches one-way for a Nepali national in NPR with nothing dropped', async () => {
    const r = await provider.search({ ...base, departureDate: d(14), nationality: 'NP', children: 1 });
    expect(r.droppedItems).toBe(0);
    expect(r.offers.length).toBeGreaterThan(0);
    const o = r.offers[0];
    expect(o).toMatchObject({ currency: 'NPR', origin: 'KTM', destination: 'PKR', direction: 'OUTBOUND' });
    expect(o.fares.map((f) => f.paxType).sort()).toEqual(['ADULT', 'CHILD']);
    expect(o.departureTime).toMatch(/^\d{2}:\d{2}$/);
  });

  it('returns USD fares for a foreign national', async () => {
    const r = await provider.search({ ...base, departureDate: d(14), nationality: 'US', children: 1 });
    expect(r.droppedItems).toBe(0);
    expect(r.offers.length).toBeGreaterThan(0);
    expect(new Set(r.offers.map((o) => o.currency))).toEqual(new Set(['USD']));
  });

  const ROUTES = ['PKR', 'BIR', 'VNS', 'MTN'];
  it.each(ROUTES.flatMap((to) => ['NP', 'US'].map((n) => [to, n] as const)))('our Net Fare maths reproduces the airline net_fare (KTM-%s, %s)', async (to, nationality) => {
    const r = await provider.search({ ...base, destination: to, departureDate: d(14), nationality, children: 1 });
    expect(r.droppedItems).toBe(0);
    expect(r.offers.length).toBeGreaterThan(0);
    for (const o of r.offers.slice(0, 5)) {
      for (const f of o.fares) {
        const net = calculateNetFare({
          fareCharge: f.fareCharge,
          surcharge: f.surcharge,
          psc: f.psc,
          commission: f.airlineCommission ?? 0,
          taxRegime: taxRegimeFor(o.origin, o.destination, f.taxRegime, []),
          isAvtFare: false,
        });
        expect(net.netFare).toBeCloseTo(f.airlineNetFare!, 1);
      }
    }
  });

  it('a day without flights is an empty result, not an error', async () => {
    const r = await provider.search({ ...base, departureDate: '2028-01-01', nationality: 'NP' });
    expect(r.offers).toEqual([]);
  });

  it('searches a round trip', async () => {
    const r = await provider.search({ ...base, tripType: 'ROUND_TRIP', departureDate: d(14), returnDate: d(17), nationality: 'NP' });
    expect(r.droppedItems).toBe(0);
    expect(r.offers.some((o) => o.direction === 'OUTBOUND')).toBe(true);
    expect(r.offers.some((o) => o.direction === 'INBOUND' && o.origin === 'PKR' && o.destination === 'KTM')).toBe(true);
  });

  it('rejects an unknown sector with the airline message', async () => {
    await expect(provider.search({ ...base, destination: 'ZZZ', departureDate: d(14), nationality: 'NP' })).rejects.toThrow(/Sector does not exist/i);
  });

  it('fetches flight status', async () => {
    const s = await provider.getFlightStatus('KTM', 'PKR');
    expect(s.length).toBeGreaterThan(0);
    expect(s[0].flightNumber).toBeTruthy();
    expect(s[0].scheduledDeparture).toMatch(/^\d{2}:\d{2}$/);
  });

  it('lookup of an unknown transaction is "not found", not an error', async () => {
    expect(await provider.lookupTransaction('eyatra-does-not-exist')).toBeNull();
  });

  const reserve = process.env.SANDBOX_RESERVE === '1' || process.env.SANDBOX_ISSUE === '1';
  it.skipIf(!reserve)('reserve → issue → lookup → invoice', async () => {
    const r = await provider.search({ ...base, departureDate: d(21), nationality: 'NP' });
    expect(r.offers.length).toBeGreaterThan(0);
    const contact = { name: 'eYatra Sandbox Test', email: 'sandbox@example.com', phone: '9800000000' };
    const held = await provider.reserve({ bookingId: '00000000-0000-0000-0000-000000000000', providerOfferIds: [r.offers[0].providerOfferId], contact, remarks: 'eYatra sandbox integration test' });
    expect(held.pnr).toMatch(/^[A-Z0-9]{5,8}$/);
    expect(held.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(held.holdExpiresAt!.getTime()).toBeLessThan(Date.now() + 60 * 60_000);
    if (process.env.SANDBOX_ISSUE !== '1') return;

    const tx = `eyatra-sbx-${Date.now()}`;
    const issued = await provider.issueTicket({
      bookingId: '00000000-0000-0000-0000-000000000000',
      providerOfferIds: [r.offers[0].providerOfferId],
      passengers: [{ paxType: 'ADULT', title: 'Mr', gender: 'MALE', firstName: 'Test', lastName: 'Sandbox', nationality: 'NP' }],
      transactionId: tx,
      contact,
      invoiceParty: 'eYatra',
    });
    expect(issued.outcome).toBe('ISSUED');
    expect(issued.pnr).toBe(held.pnr);
    expect(issued.tickets[0]).toMatchObject({ firstName: 'Test', lastName: 'Sandbox' });
    expect(issued.tickets[0].ticketNumber).toBeTruthy();

    const looked = await provider.lookupTransaction(tx);
    expect(looked?.outcome).toBe('ISSUED');
    expect(looked?.tickets[0].ticketNumber).toBe(issued.tickets[0].ticketNumber);

    const inv = await provider.downloadInvoice(issued.pnr!);
    expect(inv.data.subarray(0, 4).toString()).toBe('%PDF');
  });
});
