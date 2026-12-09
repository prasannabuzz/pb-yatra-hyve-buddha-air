import { AirlineMonogram, cx } from '@eyatra/ui';
import buddhaAirLogo from '../assets/airlines/buddha-air-logo.png';

/** Airline IATA code → bundled logo. Airlines without an asset fall back to the coloured monogram. */
const LOGOS: Record<string, { src: string; name: string }> = {
  U4: { src: buddhaAirLogo, name: 'Buddha Air' },
};

const SIZES = { sm: 'h-8 w-8 rounded-lg', md: 'h-11 w-11 rounded-xl', lg: 'h-14 w-14 rounded-2xl' } as const;

export function AirlineLogo({ code, size = 'md', className }: { code: string; size?: keyof typeof SIZES; className?: string }) {
  const logo = LOGOS[code?.toUpperCase()];
  if (!logo) return <AirlineMonogram code={code} size={size} />;
  return <img src={logo.src} alt={`${logo.name} logo`} loading="lazy" decoding="async" className={cx('shrink-0 bg-white object-contain ring-1 ring-line', SIZES[size], className)} />;
}
