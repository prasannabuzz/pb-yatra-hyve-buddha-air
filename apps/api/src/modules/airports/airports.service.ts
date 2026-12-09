import { and, asc, eq, notInArray, sql } from 'drizzle-orm';
import type { Airport } from '@eyatra/shared';
import type { AppContext } from '../../context';
import { db, schema } from '../../db/client';
import { logger } from '../../core/logger';

let lastSync = 0;
let inflight: Promise<void> | null = null;

/** Sync airports from every configured provider's sector list (reference data only). */
export async function syncAirports(ctx: AppContext): Promise<{ synced: number; errors: string[] }> {
  const errors: string[] = [];
  let synced = 0;
  for (const p of ctx.airlines.configured()) {
    try {
      const sectors = await p.getSectors();
      // Airports this provider no longer lists (or never should have) stop being offered.
      await db()
        .update(schema.airports)
        .set({ isActive: false })
        .where(and(sql`${p.code} = any(${schema.airports.providers})`, notInArray(schema.airports.code, sectors.map((s) => s.code))));
      for (const s of sectors) {
        await db()
          .insert(schema.airports)
          .values({ code: s.code, name: s.name, city: s.city, country: s.country, providers: [p.code], syncedAt: new Date() })
          .onConflictDoUpdate({
            target: schema.airports.code,
            set: {
              name: s.name,
              city: s.city,
              country: s.country,
              isActive: true,
              syncedAt: new Date(),
              providers: sql`(select array(select distinct unnest(${schema.airports.providers} || ARRAY[${p.code}]::text[])))`,
            },
          });
        synced++;
      }
    } catch (e) {
      errors.push(`${p.code}: ${(e as Error).message}`);
      logger.warn({ err: e, provider: p.code }, 'Airport sync failed');
    }
  }
  lastSync = Date.now();
  return { synced, errors };
}

export async function listAirports(ctx: AppContext, q?: string): Promise<Airport[]> {
  const stale = Date.now() - lastSync > ctx.env.AIRPORT_CACHE_MINUTES * 60_000;
  const [{ count }] = await db().select({ count: sql<number>`count(*)::int` }).from(schema.airports);
  if ((stale || count === 0) && ctx.airlines.configured().length > 0) {
    inflight ??= syncAirports(ctx)
      .then(() => undefined)
      .finally(() => (inflight = null));
    // Block only when we have nothing to show.
    if (count === 0) await inflight;
  }
  const rows = await db()
    .select()
    .from(schema.airports)
    .where(eq(schema.airports.isActive, true))
    .orderBy(asc(schema.airports.name));
  const term = q?.trim().toLowerCase();
  return rows
    .filter((r) => !term || r.code.toLowerCase().startsWith(term) || r.name.toLowerCase().includes(term) || r.city?.toLowerCase().includes(term))
    .map((r) => ({ code: r.code, name: r.name, city: r.city, country: r.country }));
}

/** Test hook. */
export function resetAirportCache() {
  lastSync = 0;
}
