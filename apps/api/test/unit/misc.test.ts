import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BOOKING_STATUSES, BOOKING_TRANSITIONS, canTransition } from '@eyatra/shared';
import { loadEnv } from '../../src/config/env';
import { maskDeep } from '../../src/core/mask';
import { esewaSignature } from '../../src/integrations/payments/esewa.gateway';
import { validatePassengers } from '../../src/modules/bookings/passenger-validation';

describe('masking', () => {
  it('redacts credentials and masks PII deeply', () => {
    const m = maskDeep({
      username: 'B2CBUD',
      password: '123456',
      agency_id: '111111',
      passengers: [{ first_name: 'RAM', last_name: 'SHARMA', pax_type: 'ADULT' }],
      contact_email: 'ram@example.com',
      contact_phone: '9841000000',
    });
    expect(m.password).toBe('[REDACTED]');
    expect(m.username).not.toContain('2CBU');
    expect(m.passengers[0].first_name).not.toBe('RAM');
    expect(m.passengers[0].pax_type).toBe('ADULT');
    expect(m.contact_email).toBe('r***@example.com');
    expect(m.contact_phone).not.toContain('841000');
  });
});

describe('booking state machine', () => {
  it('has a transition entry for every status and only valid targets', () => {
    for (const s of BOOKING_STATUSES) {
      expect(BOOKING_TRANSITIONS[s]).toBeDefined();
      for (const t of BOOKING_TRANSITIONS[s]) expect(BOOKING_STATUSES).toContain(t);
    }
  });
  it('forbids ticketing without payment and terminal exits', () => {
    expect(canTransition('RESERVED', 'TICKET_ISSUANCE_PENDING')).toBe(false);
    expect(canTransition('PAYMENT_PENDING', 'TICKETED')).toBe(false);
    expect(canTransition('PAYMENT_SUCCESS', 'TICKET_ISSUANCE_PENDING')).toBe(true);
    expect(canTransition('TICKETED', 'TICKET_ISSUANCE_PENDING')).toBe(false);
    expect(BOOKING_TRANSITIONS.FAILED).toHaveLength(0);
    expect(BOOKING_TRANSITIONS.REFUNDED).toHaveLength(0);
  });
});

describe('eSewa signature', () => {
  it('signs "k=v,k=v" of signed_field_names in order with HMAC-SHA256/base64', () => {
    const fields = { total_amount: '100', transaction_uuid: '11-201-13', product_code: 'EPAYTEST' };
    const expected = createHmac('sha256', 'secret').update('total_amount=100,transaction_uuid=11-201-13,product_code=EPAYTEST').digest('base64');
    expect(esewaSignature('secret', fields, 'total_amount,transaction_uuid,product_code')).toBe(expected);
    expect(esewaSignature('secret', fields, 'transaction_uuid,total_amount,product_code')).not.toBe(expected);
  });
});

describe('passenger validation', () => {
  const base = { adults: 1, children: 1, nationality: 'NP', travelDate: '2026-12-20', lastTravelDate: '2026-12-20' };
  const adult = { paxType: 'ADULT' as const, title: 'Mr', firstName: 'Ram', lastName: 'Sharma', gender: 'MALE' as const, nationality: 'NP' };
  it('accepts a valid adult + child', () => {
    expect(
      validatePassengers([adult, { paxType: 'CHILD', title: 'Mstr', firstName: 'Hari', lastName: 'Sharma', gender: 'MALE', nationality: 'NP', dateOfBirth: '2018-01-01' }], base),
    ).toEqual([]);
  });
  it('rejects wrong counts, infant-aged child, bad title, nationality mismatch', () => {
    const errs = validatePassengers(
      [{ ...adult, title: 'Mstr', nationality: 'IN' }, { paxType: 'CHILD', title: 'Mstr', firstName: 'Baby', lastName: 'S', gender: 'MALE', nationality: 'NP', dateOfBirth: '2026-01-01' }],
      base,
    );
    expect(errs.join(' ')).toMatch(/title/);
    expect(errs.join(' ')).toMatch(/2–11/);
    expect(errs.join(' ')).toMatch(/nationality/);
    expect(validatePassengers([adult], base)[0]).toMatch(/Expected 1 adult/);
  });
});

describe('config', () => {
  it('refuses unsafe production configuration', () => {
    expect(() => loadEnv({ NODE_ENV: 'production', DEV_PAYMENT_GATEWAY_ENABLED: 'true' })).toThrow(/Unsafe production/);
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'x'.repeat(32),
        ADMIN_JWT_SECRET: 'y'.repeat(32),
        CMS_JWT_SECRET: 'z'.repeat(32),
        DATABASE_URL: 'postgres://u:p@h/db',
        COOKIE_SECURE: 'true',
        BUDDHA_AIR_ENV: 'production',
      }),
    ).not.toThrow();
  });
  it('parses CSV lists', () => {
    expect(loadEnv({}).BUDDHA_AIR_GST_SECTORS).toContain('VNS-KTM');
    expect(loadEnv({ PAYMENT_GATEWAYS: 'khalti' }).PAYMENT_GATEWAYS).toEqual(['khalti']);
  });
});
