import type { FareBreakdown } from '@eyatra/shared';
import type { ProviderFare } from '../../integrations/airlines/types';

/**
 * Buddha Air Net Fare (Flight Booking API Documentation §8):
 *   VAT = 13% × (FareCharge + Surcharge − Commission)   unless GST applies
 *   GST =  5% × (FareCharge + Surcharge − Commission)   only GST sectors, never on AVT fares
 *   Net = FareCharge + Surcharge − Commission + VAT + GST + PSC
 * All arithmetic in integer paisa to avoid float drift.
 */
const toPaisa = (npr: number) => Math.round(npr * 100);
const toNpr = (paisa: number) => Math.round(paisa) / 100;

export interface NetFareInput {
  fareCharge: number;
  surcharge: number;
  commission: number;
  psc: number;
  taxRegime: 'VAT' | 'GST';
  isAvtFare: boolean;
}

export interface NetFare {
  fareCharge: number;
  surcharge: number;
  commission: number;
  vat: number;
  gst: number;
  psc: number;
  netFare: number;
}

export function calculateNetFare(i: NetFareInput): NetFare {
  if ([i.fareCharge, i.surcharge, i.commission, i.psc].some((v) => !Number.isFinite(v) || v < 0)) {
    throw new Error('Fare components must be non-negative numbers');
  }
  const gross = toPaisa(i.fareCharge) + toPaisa(i.surcharge);
  // Commission cannot exceed the taxable fare.
  const commission = Math.min(toPaisa(i.commission), gross);
  const taxable = gross - commission;
  const vat = i.taxRegime === 'VAT' ? Math.round(taxable * 0.13) : 0;
  const gst = i.taxRegime === 'GST' && !i.isAvtFare ? Math.round(taxable * 0.05) : 0;
  const psc = toPaisa(i.psc);
  return {
    fareCharge: i.fareCharge,
    surcharge: i.surcharge,
    commission: toNpr(commission),
    vat: toNpr(vat),
    gst: toNpr(gst),
    psc: i.psc,
    netFare: toNpr(taxable + vat + gst + psc),
  };
}

export interface PricingPolicy {
  gstSectors: string[]; // e.g. ["VNS-KTM"]
  commissionAdult: number;
  commissionChild: number;
  serviceFeePerPax: number;
}

export function taxRegimeFor(origin: string, destination: string, stated: 'VAT' | 'GST' | null, gstSectors: string[]): 'VAT' | 'GST' {
  if (stated) return stated;
  return gstSectors.includes(`${origin}-${destination}`) ? 'GST' : 'VAT';
}

export function priceOffer(
  offer: { origin: string; destination: string; fareType: string | null; fares: ProviderFare[] },
  pax: { adults: number; children: number },
  policy: PricingPolicy,
): { breakdown: FareBreakdown[]; netTotal: number; serviceFeeTotal: number; total: number } {
  const isAvt = (offer.fareType ?? '').toUpperCase().includes('AVT');
  const breakdown: FareBreakdown[] = [];
  for (const [paxType, count] of [
    ['ADULT', pax.adults],
    ['CHILD', pax.children],
  ] as const) {
    if (count === 0) continue;
    const fare = offer.fares.find((f) => f.paxType === paxType);
    if (!fare) throw new Error(`No ${paxType} fare on offer`);
    const net = calculateNetFare({
      fareCharge: fare.fareCharge,
      surcharge: fare.surcharge,
      psc: fare.psc,
      commission: paxType === 'ADULT' ? policy.commissionAdult : policy.commissionChild,
      taxRegime: taxRegimeFor(offer.origin, offer.destination, fare.taxRegime, policy.gstSectors),
      isAvtFare: isAvt,
    });
    breakdown.push({
      paxType,
      count,
      ...net,
      serviceFee: policy.serviceFeePerPax,
      totalPerPax: toNpr(toPaisa(net.netFare) + toPaisa(policy.serviceFeePerPax)),
    });
  }
  const netTotal = toNpr(breakdown.reduce((s, b) => s + toPaisa(b.netFare) * b.count, 0));
  const serviceFeeTotal = toNpr(breakdown.reduce((s, b) => s + toPaisa(b.serviceFee) * b.count, 0));
  return { breakdown, netTotal, serviceFeeTotal, total: toNpr(toPaisa(netTotal) + toPaisa(serviceFeeTotal)) };
}

export const sumMoney = (...v: number[]) => toNpr(v.reduce((s, x) => s + toPaisa(x), 0));
