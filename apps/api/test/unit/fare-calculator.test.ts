import { describe, expect, it } from 'vitest';
import { calculateNetFare, priceOffer, taxRegimeFor } from '../../src/modules/fares/fare-calculator';

describe('Net Fare (Buddha Air docs §8)', () => {
  it('matches worked Example A — no commission → 7280', () => {
    const r = calculateNetFare({ fareCharge: 4000, surcharge: 2000, commission: 0, psc: 500, taxRegime: 'VAT', isAvtFare: false });
    expect(r.vat).toBe(780);
    expect(r.gst).toBe(0);
    expect(r.netFare).toBe(7280);
  });

  it('matches worked Example B — commission 200 → 7054', () => {
    const r = calculateNetFare({ fareCharge: 4000, surcharge: 2000, commission: 200, psc: 500, taxRegime: 'VAT', isAvtFare: false });
    expect(r.vat).toBe(754);
    expect(r.netFare).toBe(7054);
  });

  it('applies 5% GST instead of VAT on GST sectors', () => {
    const r = calculateNetFare({ fareCharge: 4000, surcharge: 2000, commission: 0, psc: 500, taxRegime: 'GST', isAvtFare: false });
    expect(r.vat).toBe(0);
    expect(r.gst).toBe(300);
    expect(r.netFare).toBe(6800);
  });

  it('never charges GST on AVT fares', () => {
    const r = calculateNetFare({ fareCharge: 4000, surcharge: 2000, commission: 0, psc: 500, taxRegime: 'GST', isAvtFare: true });
    expect(r.gst).toBe(0);
    expect(r.netFare).toBe(6500);
  });

  it('caps commission at the taxable fare and rejects negatives', () => {
    expect(calculateNetFare({ fareCharge: 100, surcharge: 0, commission: 500, psc: 0, taxRegime: 'VAT', isAvtFare: false }).netFare).toBe(0);
    expect(() => calculateNetFare({ fareCharge: -1, surcharge: 0, commission: 0, psc: 0, taxRegime: 'VAT', isAvtFare: false })).toThrow();
  });

  it('handles paisa rounding without float drift', () => {
    const r = calculateNetFare({ fareCharge: 3333.33, surcharge: 1111.11, commission: 0, psc: 500, taxRegime: 'VAT', isAvtFare: false });
    expect(r.vat).toBe(577.78);
    expect(r.netFare).toBe(5522.22);
  });

  it('chooses tax regime from sector config unless the airline states it', () => {
    expect(taxRegimeFor('VNS', 'KTM', null, ['VNS-KTM'])).toBe('GST');
    expect(taxRegimeFor('KTM', 'PKR', null, ['VNS-KTM'])).toBe('VAT');
    expect(taxRegimeFor('KTM', 'PKR', 'GST', [])).toBe('GST');
  });

  it('prices multiple passengers and adds the service fee', () => {
    const p = priceOffer(
      {
        origin: 'KTM',
        destination: 'PKR',
        fareType: null,
        fares: [
          { paxType: 'ADULT', fareCharge: 4000, surcharge: 2000, psc: 500, taxRegime: null },
          { paxType: 'CHILD', fareCharge: 2000, surcharge: 2000, psc: 500, taxRegime: null },
        ],
      },
      { adults: 2, children: 1 },
      { gstSectors: [], commissionAdult: 0, commissionChild: 0, serviceFeePerPax: 100 },
    );
    // child: 4000 + 520 VAT + 500 = 5020
    expect(p.netTotal).toBe(7280 * 2 + 5020);
    expect(p.serviceFeeTotal).toBe(300);
    expect(p.total).toBe(7280 * 2 + 5020 + 300);
  });
});
