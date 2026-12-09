import type { AppContext } from '../../context';
import { logger } from '../../core/logger';
import { expireHolds } from '../bookings/booking.service';
import { reconcilePayments } from '../payments/payment.service';
import { purgeExpiredOffers } from '../search/search.service';
import { reconcileTicketing } from '../tickets/ticketing.service';
import { promoteScheduled } from '../cms/cms-entries.service';

let running = false;

export async function runJobsOnce(ctx: AppContext) {
  if (running) return { skipped: true };
  running = true;
  try {
    const payments = await reconcilePayments(ctx);
    const ticketing = await reconcileTicketing(ctx);
    const expired = await expireHolds();
    const purgedOffers = await purgeExpiredOffers();
    const out = { payments, ticketing, expired, purgedOffers };
    if (payments || ticketing || expired) logger.info(out, 'Reconciliation run');
    return out;
  } finally {
    running = false;
  }
}

export function startJobs(ctx: AppContext): () => void {
  if (!ctx.env.JOBS_ENABLED) return () => undefined;
  const t = setInterval(() => {
    runJobsOnce(ctx).catch((e) => logger.error({ err: e }, 'Reconciliation job failed'));
  }, ctx.env.JOBS_INTERVAL_SECONDS * 1000);
  t.unref();
  // CMS scheduled publishing runs on its own short tick, independent of booking reconciliation.
  const cms = setInterval(() => {
    promoteScheduled().catch((e) => logger.error({ err: e }, 'CMS scheduled publish failed'));
  }, 30_000);
  cms.unref();
  return () => {
    clearInterval(t);
    clearInterval(cms);
  };
}
