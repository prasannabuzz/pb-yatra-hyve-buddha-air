import type { ReactElement } from 'react';
import { CreditCard } from 'lucide-react';
import { cx } from '@eyatra/ui';

/**
 * Provider marks for the checkout. These are drawn wordmark tiles in each provider's brand colours so the page
 * works offline and with no third-party requests. Swap in the official logo files (see docs/payment-gateways.md)
 * by adding an entry to `OFFICIAL` below once the brand assets are supplied under src/assets/payments/.
 */
const OFFICIAL: Record<string, string> = {};

interface Mark {
  label: string;
  tile: string;
  render: () => ReactElement;
}

const word = (text: string, color: string, extra = '') => <span className={cx('font-extrabold tracking-tight', extra)} style={{ color }}>{text}</span>;

const MARKS: Record<string, Mark> = {
  esewa: { label: 'eSewa', tile: '#F2FAEF', render: () => word('eSewa', '#4C9A2F', 'text-[13px]') },
  khalti: { label: 'Khalti', tile: '#F3EEFB', render: () => word('Khalti', '#5C2D91', 'text-[13px]') },
  connectips: {
    label: 'ConnectIPS',
    tile: '#EDF3FB',
    render: () => (
      <span className="flex flex-col items-center leading-none">
        {word('connect', '#0E4C92', 'text-[11px]')}
        {word('IPS', '#D6212B', 'text-[13px]')}
      </span>
    ),
  },
  stripe: { label: 'Stripe', tile: '#F1F0FF', render: () => word('stripe', '#635BFF', 'text-[15px] italic') },
  paypal: {
    label: 'PayPal',
    tile: '#EEF4FB',
    render: () => (
      <span className="text-[13px] font-extrabold italic tracking-tight">
        <span style={{ color: '#003087' }}>Pay</span>
        <span style={{ color: '#009CDE' }}>Pal</span>
      </span>
    ),
  },
  bankcard: { label: 'Bank card', tile: '#F1F5F9', render: () => <CreditCard className="h-6 w-6 text-ink-soft" aria-hidden /> },
  dev: { label: 'Test', tile: '#F4F6F8', render: () => word('TEST', '#46525F', 'text-[11px]') },
};

export function PaymentLogo({ code, className }: { code: string; className?: string }) {
  const m = MARKS[code] ?? { label: code, tile: '#F4F6F8', render: () => word(code.slice(0, 2).toUpperCase(), '#46525F', 'text-xs') };
  const src = OFFICIAL[code];
  return (
    <span className={cx('flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl ring-1 ring-black/5', className)} style={{ background: m.tile }} role="img" aria-label={`${m.label} logo`}>
      {src ? <img src={src} alt="" className="h-7 w-auto object-contain" loading="lazy" /> : m.render()}
    </span>
  );
}

const NETWORK_LABEL: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', unionpay: 'UnionPay', amex: 'Amex', jcb: 'JCB' };
export const networkLabel = (n: string) => NETWORK_LABEL[n] ?? n;
