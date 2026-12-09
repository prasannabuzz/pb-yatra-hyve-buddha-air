import { eq, lt } from 'drizzle-orm';
import type { PricedOffer, SearchResponse } from '@eyatra/shared';
import type { AppContext } from '../../context';
import { db, schema } from '../../db/client';
import { AppError, isAppError } from '../../core/errors';
import { logger } from '../../core/logger';
import type { FlightOffer, IAirlineProvider, SearchQuery } from '../../integrations/airlines/types';
import { priceOffer, type PricingPolicy } from '../fares/fare-calculator';

export interface StoredOffer {
  priced: PricedOffer;
  offer: FlightOffer;
  query: SearchQuery;
}

/** Commission and service fee are configured per currency — an NPR amount must never be applied to a USD fare. */
export function pricingPolicy(ctx: AppContext, currency = 'NPR'): PricingPolicy {
  const usd = currency.toUpperCase() === 'USD';
  if (!usd && currency.toUpperCase() !== 'NPR') {
    throw new AppError('PROVIDER_INVALID_RESPONSE', `Fares quoted in ${currency} are not supported`);
  }
  return {
    gstSectors: ctx.env.BUDDHA_AIR_GST_SECTORS,
    commissionAdult: usd ? ctx.env.FARE_COMMISSION_ADULT_USD : ctx.env.FARE_COMMISSION_ADULT_NPR,
    commissionChild: usd ? ctx.env.FARE_COMMISSION_CHILD_USD : ctx.env.FARE_COMMISSION_CHILD_NPR,
    serviceFeePerPax: usd ? ctx.env.PLATFORM_SERVICE_FEE_USD : ctx.env.PLATFORM_SERVICE_FEE_NPR,
  };
}

export function toPriced(ctx: AppContext, offer: FlightOffer, q: SearchQuery, offerId: string, expiresAt: Date): PricedOffer {
  const price = priceOffer(offer, { adults: q.adults, children: q.children }, pricingPolicy(ctx, offer.currency));
  const conditions = [...offer.conditions];
  if (offer.refundable === false) conditions.push('Non-refundable fare.');
  if (offer.baggage) conditions.push(`Free baggage: ${offer.baggage}`);
  return {
    offerId,
    provider: offer.provider,
    airlineCode: offer.airlineCode,
    airlineName: offer.airlineName,
    flightNumber: offer.flightNumber,
    origin: offer.origin,
    destination: offer.destination,
    departureDate: offer.departureDate,
    departureTime: offer.departureTime,
    arrivalTime: offer.arrivalTime,
    durationMinutes: offer.durationMinutes,
    aircraft: offer.aircraft,
    fareClass: offer.fareClass,
    fareType: offer.fareType,
    seatsAvailable: offer.seatsAvailable,
    refundable: offer.refundable,
    baggage: offer.baggage,
    currency: offer.currency,
    direction: offer.direction,
    breakdown: price.breakdown,
    totalAmount: price.total,
    conditions,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function searchFlights(ctx: AppContext, q: SearchQuery & { infants?: number }, userId?: string | null): Promise<SearchResponse> {
  const providers = ctx.airlines.configured();
  if (providers.length === 0) {
    throw new AppError('PROVIDER_NOT_CONFIGURED', 'No airline is connected yet. Flight search is unavailable.');
  }
  const started = Date.now();
  const [search] = await db()
    .insert(schema.flightSearches)
    .values({
      userId: userId ?? null,
      origin: q.origin,
      destination: q.destination,
      departureDate: q.departureDate,
      returnDate: q.returnDate ?? null,
      tripType: q.tripType,
      nationality: q.nationality,
      adults: q.adults,
      children: q.children,
    })
    .returning({ id: schema.flightSearches.id });

  const eligible: IAirlineProvider[] = providers.filter(
    (p) => (q.tripType !== 'ROUND_TRIP' || p.capabilities.roundTrip) && (!q.infants || p.capabilities.infants),
  );
  const warnings: string[] = [];
  if (q.infants && eligible.length < providers.length) {
    warnings.push('Infant bookings are not supported online by some airlines. Please contact us to add an infant.');
  }
  const providerErrors: SearchResponse['providerErrors'] = [];
  const expiresAt = new Date(Date.now() + ctx.env.SEARCH_OFFER_TTL_MINUTES * 60_000);
  const outbound: PricedOffer[] = [];
  const inbound: PricedOffer[] = [];

  await Promise.all(
    eligible.map(async (p) => {
      try {
        const res = await p.search(q);
        warnings.push(...res.warnings);
        for (const offer of res.offers) {
          const [row] = await db()
            .insert(schema.searchOffers)
            .values({
              searchId: search.id,
              provider: p.code,
              providerOfferId: offer.providerOfferId,
              direction: offer.direction,
              offer: {},
              expiresAt,
            })
            .returning({ id: schema.searchOffers.id });
          let priced: PricedOffer;
          try {
            priced = toPriced(ctx, offer, q, row.id, expiresAt);
          } catch (e) {
            logger.warn({ err: e, flight: offer.flightNumber }, 'Offer could not be priced; dropped');
            await db().delete(schema.searchOffers).where(eq(schema.searchOffers.id, row.id));
            continue;
          }
          const stored: StoredOffer = { priced, offer, query: q };
          await db().update(schema.searchOffers).set({ offer: stored }).where(eq(schema.searchOffers.id, row.id));
          (offer.direction === 'OUTBOUND' ? outbound : inbound).push(priced);
        }
      } catch (e) {
        const code = isAppError(e) ? e.code : 'INTERNAL_ERROR';
        const message = isAppError(e) ? e.message : 'Unexpected error';
        if (!isAppError(e)) logger.error({ err: e, provider: p.code }, 'Search failed');
        providerErrors.push({ provider: p.code, code, message });
      }
    }),
  );

  const byTime = (a: PricedOffer, b: PricedOffer) =>
    (a.departureTime ?? '99:99').localeCompare(b.departureTime ?? '99:99') || a.totalAmount - b.totalAmount;
  outbound.sort(byTime);
  inbound.sort(byTime);

  await db()
    .update(schema.flightSearches)
    .set({
      resultCount: outbound.length + inbound.length,
      durationMs: Date.now() - started,
      errorCode: providerErrors[0]?.code ?? null,
    })
    .where(eq(schema.flightSearches.id, search.id));

  // Every provider failed → surface as an error rather than an empty result.
  if (providerErrors.length === eligible.length && eligible.length > 0) {
    const first = providerErrors[0];
    throw new AppError(first.code as never, first.message);
  }
  return { searchId: search.id, tripType: q.tripType, outbound, inbound, warnings: [...new Set(warnings)], providerErrors };
}

export async function getStoredOffer(offerId: string): Promise<StoredOffer & { searchId: string; provider: string }> {
  const [row] = await db().select().from(schema.searchOffers).where(eq(schema.searchOffers.id, offerId));
  if (!row) throw new AppError('OFFER_EXPIRED', 'This flight option is no longer available. Please search again.');
  if (row.expiresAt.getTime() < Date.now()) {
    throw new AppError('OFFER_EXPIRED', 'Prices may have changed since you searched. Please search again.');
  }
  return { ...(row.offer as StoredOffer), searchId: row.searchId, provider: row.provider };
}

export async function purgeExpiredOffers(): Promise<number> {
  const deleted = await db()
    .delete(schema.searchOffers)
    .where(lt(schema.searchOffers.expiresAt, new Date(Date.now() - 60 * 60_000)))
    .returning({ id: schema.searchOffers.id });
  return deleted.length;
}

