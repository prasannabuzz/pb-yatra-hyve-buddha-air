import { describe, expect, it } from 'vitest';
import { explicitError, mapIssue, mapReserve, mapSearch, mapSectors, toHHmm } from '../../src/integrations/airlines/buddha-air/buddha-air.mapper';
import type { SearchQuery } from '../../src/integrations/airlines/types';

const airline = { code: 'U4', name: 'Buddha Air', provider: 'buddha-air' };
const q: SearchQuery = { origin: 'KTM', destination: 'PKR', departureDate: '2026-12-20', tripType: 'ONE_WAY', nationality: 'NP', adults: 1, children: 0 };

describe('Buddha Air mapper', () => {
  it('maps sectors from several plausible shapes', () => {
    expect(mapSectors({ data: [{ sector_code: 'ktm', sector_name: 'Kathmandu' }] })).toEqual([{ code: 'KTM', name: 'Kathmandu', city: null, country: null }]);
    expect(mapSectors(['KTM', 'PKR']).map((s) => s.code)).toEqual(['KTM', 'PKR']);
    expect(mapSectors({ KTM: 'Kathmandu' })[0].name).toBe('Kathmandu');
    expect(mapSectors({ data: [{ code: 'not a code' }] })).toEqual([]);
  });

  it('maps a complete offer', () => {
    const r = mapSearch(
      {
        data: [
          {
            flight_search_id: 'abc',
            flight_no: 'U4 601',
            sector_from: 'KTM',
            sector_to: 'PKR',
            flight_date: '2026-12-20',
            departure_time: '07:00 AM',
            arrival_time: '07:25',
            fare_charge: '4,000',
            surcharge: 2000,
            psc: 500,
            available_seats: 9,
            refundable: 'Y',
          },
        ],
      },
      q,
      airline,
    );
    expect(r.dropped).toBe(0);
    expect(r.offers[0]).toMatchObject({
      providerOfferId: 'abc',
      flightNumber: 'U4 601',
      direction: 'OUTBOUND',
      departureTime: '07:00',
      durationMinutes: 25,
      refundable: true,
      fares: [{ paxType: 'ADULT', fareCharge: 4000, surcharge: 2000, psc: 500 }],
    });
  });

  it('drops offers with missing fare components instead of guessing', () => {
    const r = mapSearch({ data: [{ flight_search_id: 'x', flight_no: 'U4 1', fare_charge: 4000 }] }, q, airline);
    expect(r.offers).toHaveLength(0);
    expect(r.dropped).toBe(1);
    expect(r.reasons[0]).toMatch(/fare components/);
  });

  it('drops offers without a child fare when children are searched', () => {
    const r = mapSearch(
      { data: [{ flight_search_id: 'x', flight_no: 'U4 1', fare_charge: 4000, surcharge: 0, psc: 500 }] },
      { ...q, children: 1 },
      airline,
    );
    expect(r.offers).toHaveLength(0);
  });

  it('skips flights without enough seats and offers for the wrong sector', () => {
    const base = { flight_no: 'U4 1', fare_charge: 1, surcharge: 0, psc: 0 };
    const r = mapSearch(
      { data: [{ ...base, flight_search_id: 'a', available_seats: 0 }, { ...base, flight_search_id: 'b', sector_from: 'BDP', sector_to: 'KTM' }] },
      q,
      airline,
    );
    expect(r.offers).toHaveLength(0);
  });

  it('assigns direction on round trips', () => {
    const r = mapSearch(
      {
        data: {
          outbound: [{ flight_search_id: 'o', flight_no: 'U4 1', sector_from: 'KTM', sector_to: 'PKR', fare_charge: 1, surcharge: 0, psc: 0 }],
          inbound: [{ flight_search_id: 'i', flight_no: 'U4 2', sector_from: 'PKR', sector_to: 'KTM', fare_charge: 1, surcharge: 0, psc: 0 }],
        },
      },
      { ...q, tripType: 'ROUND_TRIP', returnDate: '2026-12-25' },
      airline,
    );
    expect(r.offers.map((o) => [o.providerOfferId, o.direction, o.departureDate])).toEqual([
      ['o', 'OUTBOUND', '2026-12-20'],
      ['i', 'INBOUND', '2026-12-25'],
    ]);
  });

  it('detects explicit error envelopes', () => {
    expect(explicitError({ status: false, message: 'Bad creds' })).toBe('Bad creds');
    expect(explicitError({ success: false, errors: [{ message: 'a' }, 'b'] })).toBe('a; b');
    expect(explicitError({ status: true, data: [] })).toBeNull();
  });

  it('does NOT treat a PNR alone as an issued ticket', () => {
    expect(mapIssue({ data: { pnr: 'ABC123' } }).outcome).toBe('PENDING');
    expect(mapIssue({ status: true, data: { pnr: 'ABC123' } }).outcome).toBe('PENDING'); // success + PNR but no ticket number
    expect(mapIssue({ data: { pnr: 'ABC123', passengers: [{ first_name: 'A', last_name: 'B', ticket_no: '123' }] } }).outcome).toBe('ISSUED');
    expect(mapIssue({ status: false, message: 'Insufficient balance' })).toMatchObject({ outcome: 'FAILED', message: 'Insufficient balance' });
    expect(mapIssue({ status: true }).outcome).toBe('PENDING'); // success without PNR is not enough
  });

  it('reads hold expiry when present', () => {
    const now = new Date('2026-12-01T00:00:00Z');
    expect(mapReserve({ data: { hold_expiry: '2026-12-01T00:15:00Z' } }, now).holdExpiresAt?.toISOString()).toBe('2026-12-01T00:15:00.000Z');
    expect(mapReserve({ data: { ttl: 10 } }, now).holdExpiresAt?.toISOString()).toBe('2026-12-01T00:10:00.000Z');
    expect(mapReserve({ data: {} }, now).holdExpiresAt).toBeNull();
  });

  it('normalises times', () => {
    expect(toHHmm('1:05 PM')).toBe('13:05');
    expect(toHHmm('12:00 am')).toBe('00:00');
    expect(toHHmm('0715')).toBe('07:15');
    expect(toHHmm('2026-12-20 18:40:00')).toBe('18:40');
    expect(toHHmm('soon')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Real Buddha Air UAT sandbox payloads (captured 2026-12-09) — see test/fixtures/buddha-air-sandbox.ts
// ---------------------------------------------------------------------------------------------
import { ERROR_CREDENTIALS, ERROR_NO_FLIGHTS, ISSUE_RESPONSE, NPR_FARE, RESERVE_RESPONSE, SANDBOX_SECTORS, STATUS_RESPONSE, USD_FARE, searchResponse } from '../fixtures/buddha-air-sandbox';
import { mapFlightStatus } from '../../src/integrations/airlines/buddha-air/buddha-air.mapper';
import { calculateNetFare } from '../../src/modules/fares/fare-calculator';

describe('Buddha Air mapper — real sandbox payloads', () => {
  it('maps sectors and tidies the upper-case names', () => {
    expect(mapSectors(SANDBOX_SECTORS).map((s) => [s.code, s.name])).toEqual([
      ['BDP', 'Bhadrapur'],
      ['KTM', 'Kathmandu'],
      ['PKR', 'Pokhara'],
      ['VNS', 'Varanasi'],
    ]);
  });

  it('maps an NPR search (sector_pair, flight_time, air_fare[0], child_ fields shared PSC)', () => {
    const r = mapSearch(searchResponse(NPR_FARE), { ...q, children: 1 }, airline);
    expect(r.dropped).toBe(0);
    expect(r.offers).toHaveLength(1);
    expect(r.offers[0]).toMatchObject({
      providerOfferId: '01a25921-f143-75b7-a732-bd25325d2504',
      flightNumber: '601',
      origin: 'KTM',
      destination: 'PKR',
      departureTime: '06:50',
      arrivalTime: '07:15',
      durationMinutes: 25,
      currency: 'NPR',
      baggage: '25 kg',
      refundable: true,
      direction: 'OUTBOUND',
    });
    expect(r.offers[0].conditions).toEqual(['Cancellation fee: 10% if cancelled more than 24 hours before departure.', 'Cancellation fee: 33% if cancelled within 24 hours of departure.']);
    expect(r.offers[0].fares).toEqual([
      { paxType: 'ADULT', fareCharge: 3645, surcharge: 1795, psc: 500, taxRegime: 'VAT', airlineNetFare: 6355.58, airlineCommission: 258.07 },
      { paxType: 'CHILD', fareCharge: 2442.15, surcharge: 1795, psc: 500, taxRegime: 'VAT', airlineNetFare: 5092.6, airlineCommission: 172.9 },
    ]);
  });

  it('maps a USD search for a foreign national', () => {
    const r = mapSearch(searchResponse(USD_FARE), { ...q, nationality: 'US', children: 1 }, airline);
    expect(r.dropped).toBe(0);
    expect(r.offers[0].currency).toBe('USD');
    expect(r.offers[0].fares[0]).toMatchObject({ fareCharge: 70, surcharge: 18, psc: 5 });
  });

  it('reproduces the airline net_fare (NPR and USD, adult and child) with our own Net Fare maths', () => {
    for (const fare of [NPR_FARE, USD_FARE]) {
      const [o] = mapSearch(searchResponse(fare), { ...q, children: 1 }, airline).offers;
      for (const f of o.fares) {
        const net = calculateNetFare({ fareCharge: f.fareCharge, surcharge: f.surcharge, psc: f.psc, commission: f.airlineCommission!, taxRegime: 'VAT', isAvtFare: false });
        expect(net.netFare).toBeCloseTo(f.airlineNetFare!, 2);
      }
    }
  });

  it('maps a round trip (outbound_flights / inbound_flights)', () => {
    const r = mapSearch(searchResponse(NPR_FARE, true), { ...q, tripType: 'ROUND_TRIP', returnDate: '2026-12-26' }, airline);
    expect(r.offers.map((o) => [o.direction, o.origin, o.destination])).toEqual([
      ['OUTBOUND', 'KTM', 'PKR'],
      ['INBOUND', 'PKR', 'KTM'],
    ]);
  });

  it('reads the reserve ttl as Nepal time and the PNR', () => {
    const r = mapReserve(RESERVE_RESPONSE, new Date('2026-12-09T04:30:00Z'));
    expect(r.pnr).toBe('MXS5TN');
    expect(r.holdExpiresAt?.toISOString()).toBe('2026-12-09T05:04:32.554Z'); // 10:49:32 NPT = 05:04:32 UTC
  });

  it('maps an issue response: full name split, ticket number, ISSUED', () => {
    const r = mapIssue(ISSUE_RESPONSE);
    expect(r.outcome).toBe('ISSUED');
    expect(r.pnr).toBe('MXS5TN');
    expect(r.tickets).toEqual([{ ticketNumber: '30170608', firstName: 'Ram Bahadur Thapa', lastName: 'Magar', flightNumber: '601' }]);
  });

  it('error envelopes carry the airline message', () => {
    expect(explicitError(ERROR_NO_FLIGHTS)).toBe('No flights found');
    expect(explicitError(ERROR_CREDENTIALS)).toBe('Invalid username or password');
    expect(mapIssue(ERROR_NO_FLIGHTS).outcome).toBe('FAILED');
  });

  it('maps flight status rows', () => {
    expect(mapFlightStatus(STATUS_RESPONSE)).toEqual([
      { flightNumber: '601', status: 'DELAYED', scheduledDeparture: '06:50', estimatedDeparture: '07:05', remarks: 'Weather' },
      { flightNumber: '607', status: null, scheduledDeparture: '07:00', estimatedDeparture: '07:00', remarks: null },
    ]);
  });
});
