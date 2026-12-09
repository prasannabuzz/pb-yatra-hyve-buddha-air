/**
 * Live integration tests against the REAL Buddha Air sandbox.
 * Run only when credentials are supplied:
 *
 *   SANDBOX_INTEGRATION=1 BUDDHA_AIR_BASE_URL=… BUDDHA_AIR_USERNAME=… BUDDHA_AIR_PASSWORD=… BUDDHA_AIR_AGENCY_ID=… \
 *     npm run test:integration:sandbox -w @eyatra/api
 *
 * Read-only by default (sectors, search, flight status). Reservation is opt-in with SANDBOX_RESERVE=1.
 * Ticket issuance is NEVER called here — it bills the agency balance.
 * Raw (masked) responses are printed so the mapper's aliases can be confirmed.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv, setEnv } from '../../src/config/env';
import { createDb, setDb } from '../../src/db/client';
import { BuddhaAirProvider } from '../../src/integrations/airlines/buddha-air/buddha-air.provider';
import { maskDeep } from '../../src/core/mask';

const enabled = process.env.SANDBOX_INTEGRATION === '1';
const d = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

describe.skipIf(!enabled)('Buddha Air sandbox (live)', () => {
  let provider: BuddhaAirProvider;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const env = loadEnv({ ...process.env, NODE_ENV: 'test', DATABASE_URL: 'pglite:memory' });
    setEnv(env);
    const h = await createDb(env.DATABASE_URL);
    await h.migrate();
    setDb(h);
    close = h.close;
    provider = new BuddhaAirProvider(env);
    expect(provider.isConfigured()).toBe(true);
  });
  afterAll(async () => close?.());

  it('lists sectors', async () => {
    const sectors = await provider.getSectors();
    console.log('sectors', sectors.slice(0, 10));
    expect(sectors.length).toBeGreaterThan(0);
    expect(sectors.map((s) => s.code)).toContain('KTM');
  });

  it('searches KTM→PKR one-way', async () => {
    const r = await provider.search({ origin: 'KTM', destination: 'PKR', departureDate: d(14), tripType: 'ONE_WAY', nationality: 'NP', adults: 1, children: 0 });
    console.log('mapped offers', JSON.stringify(maskDeep(r.offers.slice(0, 2)), null, 2), 'dropped', r.droppedItems);
    expect(r.droppedItems).toBe(0);
  });

  it('searches a round trip with a child', async () => {
    const r = await provider.search({ origin: 'KTM', destination: 'PKR', departureDate: d(14), returnDate: d(17), tripType: 'ROUND_TRIP', nationality: 'NP', adults: 1, children: 1 });
    expect(r.offers.some((o) => o.direction === 'INBOUND') || r.offers.length === 0).toBe(true);
  });

  it('fetches flight status', async () => {
    const s = await provider.getFlightStatus('KTM', 'PKR');
    console.log('status', s.slice(0, 3));
    expect(Array.isArray(s)).toBe(true);
  });

  it.skipIf(process.env.SANDBOX_RESERVE !== '1')('reserves a seat (no ticketing)', async () => {
    const r = await provider.search({ origin: 'KTM', destination: 'PKR', departureDate: d(21), tripType: 'ONE_WAY', nationality: 'NP', adults: 1, children: 0 });
    expect(r.offers.length).toBeGreaterThan(0);
    const held = await provider.reserve({
      bookingId: '00000000-0000-0000-0000-000000000000',
      providerOfferIds: [r.offers[0].providerOfferId],
      contact: { name: 'eYatra Sandbox Test', email: 'sandbox@example.com', phone: '9800000000' },
      remarks: 'eYatra sandbox integration test',
    });
    console.log('reserve', held);
  });
});
