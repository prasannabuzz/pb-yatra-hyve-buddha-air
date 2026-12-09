/**
 * Currency handling shared by the API and every front end.
 *
 * Buddha Air quotes fares in the currency that belongs to the passenger's nationality: NPR for Nepali and
 * Indian nationals, USD for other foreign nationals. We never convert between currencies — the airline's
 * quoted currency travels with the offer, the booking, the payment and the ticket.
 */
export type Currency = 'NPR' | 'USD' | (string & {});

export const DEFAULT_CURRENCY: Currency = 'NPR';

/** Minor-unit digits shown for each currency (NPR is shown without trailing zeros, USD always has cents). */
const FIXED_DECIMALS: Record<string, number> = { USD: 2 };

export function formatMoney(amount: number | null | undefined, currency: Currency = DEFAULT_CURRENCY, opts: { compact?: boolean } = {}): string {
  if (amount == null || Number.isNaN(amount)) return '—';
  const cur = (currency || DEFAULT_CURRENCY).toUpperCase();
  const sign = amount < 0 ? '−' : '';
  const abs = Math.abs(amount);
  if (cur === 'NPR') {
    if (opts.compact && abs >= 100000) {
      const lakh = abs / 100000;
      return `${sign}NPR ${lakh.toLocaleString('en-IN', { maximumFractionDigits: lakh >= 100 ? 0 : 1 })}L`;
    }
    return `${sign}NPR ${abs.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  }
  const fixed = FIXED_DECIMALS[cur] ?? 2;
  return `${sign}${cur} ${abs.toLocaleString('en-US', { minimumFractionDigits: fixed, maximumFractionDigits: fixed })}`;
}

/** Whole-number-safe amount for sorting/filtering UIs that must never mix currencies. */
export const sameCurrency = (a: { currency: string }[], fallback: Currency = DEFAULT_CURRENCY): Currency => a[0]?.currency ?? fallback;
