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
    expect(mapIssue({ status: true, data: { pnr: 'ABC123' } }).outcome).toBe('ISSUED');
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
