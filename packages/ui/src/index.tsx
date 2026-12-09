/**
 * @eyatra/ui — brand marks, tone vocabulary and tiny primitives shared by
 * the customer site (apps/web) and the operations console (apps/admin).
 * App-specific components live in each app; this package holds what must
 * look identical in both.
 */
import type { ReactNode } from 'react';
import { FlaskConical } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/* ------------------------------------------------------------------ brand */

export function LogoMark({ className = 'h-9 w-9', inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id="ey-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={inverted ? '#ffffff' : '#138A85'} />
          <stop offset="1" stopColor={inverted ? '#EAF6F5' : '#084645'} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill="url(#ey-sky)" />
      <circle cx="44" cy="20" r="6" fill="#F4B43C" />
      <path d="M6 50 L22 28 L30 38 L38 26 L58 50 Z" fill={inverted ? '#0B5D5B' : '#ffffff'} opacity={inverted ? 1 : 0.95} />
      <path d="M22 28 L26 33.5 L22 32 L18.5 33.5 Z M38 26 L43 32.5 L38 31 L34 33 Z" fill={inverted ? '#ffffff' : '#CFEBE8'} />
      <path d="M8 22c9-7 20-9 30-6" stroke="#F4B43C" strokeWidth="3.2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ light = false, suffix, className }: { light?: boolean; suffix?: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <LogoMark inverted={light} />
      <span className={cx('text-[22px] font-extrabold leading-none tracking-tight', light ? 'text-white' : 'text-ink')}>
        e<span className={light ? 'text-marigold-300' : 'text-brand-700'}>Yatra</span>
      </span>
      {suffix}
    </span>
  );
}

/* ------------------------------------------------------------- tone model */

export type Tone = 'neutral' | 'brand' | 'info' | 'success' | 'warning' | 'danger';

export const TONE_CLASSES: Record<Tone, string> = {
  neutral: 'bg-mist text-ink-soft ring-line',
  brand: 'bg-brand-50 text-brand-700 ring-brand-100',
  info: 'bg-sky-50 text-sky-700 ring-sky-100',
  success: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  warning: 'bg-marigold-50 text-marigold-700 ring-marigold-100',
  danger: 'bg-rhodo-50 text-rhodo-700 ring-rhodo-100',
};

export const TONE_DOT: Record<Tone, string> = {
  neutral: 'bg-ink-faint',
  brand: 'bg-brand-500',
  info: 'bg-sky-500',
  success: 'bg-emerald-500',
  warning: 'bg-marigold-500',
  danger: 'bg-rhodo-500',
};

/** One vocabulary for booking, payment, reservation, ticket and API statuses. */
const STATUS_TONE: Record<string, Tone> = {
  // bookings
  PASSENGER_DETAILS_SUBMITTED: 'neutral',
  RESERVATION_PENDING: 'info',
  RESERVED: 'warning',
  PAYMENT_PENDING: 'warning',
  PAYMENT_SUCCESS: 'brand',
  PAYMENT_FAILED: 'danger',
  TICKET_ISSUANCE_PENDING: 'info',
  TICKETED: 'success',
  TICKETING_FAILED: 'danger',
  CANCELLATION_REQUESTED: 'warning',
  CANCELLED: 'neutral',
  EXPIRED: 'neutral',
  FAILED: 'danger',
  REFUND_PENDING: 'warning',
  REFUNDED: 'neutral',
  // payments / refunds / tickets / reservations
  PENDING: 'warning',
  SUCCESS: 'success',
  PROCESSED: 'success',
  ISSUED: 'success',
  VOID: 'neutral',
  HELD: 'warning',
  CONFIRMED: 'success',
  RELEASED: 'neutral',
  REQUESTED: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  NONE: 'neutral',
  // integrations
  TIMEOUT: 'danger',
  HTTP_ERROR: 'danger',
  NETWORK_ERROR: 'danger',
  INVALID_RESPONSE: 'danger',
  AUTH_FAILED: 'danger',
  OPERATIONAL: 'success',
  DEGRADED: 'warning',
  DOWN: 'danger',
  NOT_CONFIGURED: 'neutral',
};

export const statusTone = (s: string): Tone => STATUS_TONE[s] ?? 'brand';

export const humanize = (s: string) =>
  s
    .toLowerCase()
    .split('_')
    .map((w, i) => (i === 0 ? w[0]?.toUpperCase() + w.slice(1) : w))
    .join(' ');

export function Pill({ tone = 'neutral', children, dot = false, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', TONE_CLASSES[tone], className)}>
      {dot && <span className={cx('h-1.5 w-1.5 rounded-full', TONE_DOT[tone])} aria-hidden />}
      {children}
    </span>
  );
}

/** Status badge with a dot; label defaults to a humanised status code. */
export function StatusPill({ status, label, className }: { status: string; label?: string; className?: string }) {
  return (
    <Pill tone={statusTone(status)} dot className={className}>
      {label ?? humanize(status)}
    </Pill>
  );
}

/* --------------------------------------------------------------- demo tag */

/** Marks anything rendered from isolated preview data. */
export function DemoTag({ className, children = 'Demo data' }: { className?: string; children?: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full bg-fuchsia-50 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-fuchsia-700 ring-1 ring-inset ring-fuchsia-200', className)}>
      <FlaskConical className="h-3 w-3" aria-hidden /> {children}
    </span>
  );
}

/* ------------------------------------------------------------- formatting */

export const npr = (n: number | null | undefined, opts: { compact?: boolean } = {}) => {
  if (n == null || Number.isNaN(n)) return '—';
  if (opts.compact && Math.abs(n) >= 100000) {
    const lakh = n / 100000;
    return `NPR ${lakh.toLocaleString('en-IN', { maximumFractionDigits: lakh >= 100 ? 0 : 1 })}L`;
  }
  return `NPR ${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

/** Airline brand colours for monograms (no logos are bundled). */
export const AIRLINE_COLORS: Record<string, { bg: string; fg: string }> = {
  U4: { bg: '#E8F0FB', fg: '#1C4E9A' }, // Buddha Air
  YT: { bg: '#FDEEEF', fg: '#B8202E' },
  S1: { bg: '#EAF6F5', fg: '#0B5D5B' },
};

export function AirlineMonogram({ code, size = 'md' }: { code: string; size?: 'sm' | 'md' | 'lg' }) {
  const c = AIRLINE_COLORS[code] ?? { bg: '#EAF6F5', fg: '#0B5D5B' };
  const dim = size === 'sm' ? 'h-8 w-8 text-[10px] rounded-lg' : size === 'lg' ? 'h-14 w-14 text-sm rounded-2xl' : 'h-11 w-11 text-xs rounded-xl';
  return (
    <span className={cx('flex shrink-0 items-center justify-center font-extrabold tracking-wide', dim)} style={{ background: c.bg, color: c.fg }} aria-hidden>
      {code}
    </span>
  );
}
