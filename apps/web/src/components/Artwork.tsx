import type { DestinationInfo } from '../lib/destinations';

/** Generated, original destination artwork (no photography or third-party assets). */
export function DestinationArt({ d, className }: { d: DestinationInfo; className?: string }) {
  const [a, b] = d.colors;
  const gid = `g-${d.code}`;
  return (
    <svg viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor={b} />
          <stop offset="1" stopColor={a} />
        </linearGradient>
      </defs>
      <rect width="400" height="260" fill={`url(#${gid})`} />
      <circle cx="310" cy="70" r="34" fill="#fff" opacity="0.35" />
      <circle cx="310" cy="70" r="20" fill="#FFF8EA" opacity="0.8" />
      {d.motif === 'peaks' || d.motif === 'lake' ? (
        <>
          <path d="M0 200 L80 90 L130 150 L200 60 L270 150 L320 110 L400 190 L400 260 L0 260Z" fill="#fff" opacity="0.28" />
          <path d="M200 60 L222 92 L206 86 L192 96 Z M80 90 L96 112 L82 108 L70 116Z" fill="#fff" opacity="0.9" />
          <path d="M0 220 L100 150 L180 200 L260 140 L400 215 L400 260 L0 260Z" fill={a} opacity="0.65" />
        </>
      ) : d.motif === 'temple' ? (
        <>
          <path d="M0 210 L400 200 L400 260 L0 260Z" fill={a} opacity="0.55" />
          <g fill="#fff" opacity="0.5">
            <path d="M160 200 L160 150 L240 150 L240 200Z" />
            <path d="M150 152 L200 120 L250 152Z" />
            <path d="M165 122 L200 96 L235 122Z" />
            <path d="M178 98 L200 76 L222 98Z" />
            <rect x="198" y="60" width="4" height="18" />
          </g>
          <path d="M40 210 L40 175 L80 175 L80 210Z M34 177 L60 158 L86 177Z" fill="#fff" opacity="0.3" />
        </>
      ) : d.motif === 'jungle' ? (
        <>
          <path d="M0 200 Q100 150 200 190 T400 180 L400 260 L0 260Z" fill="#fff" opacity="0.2" />
          {[40, 95, 150, 260, 320, 370].map((x, i) => (
            <g key={x} fill={a} opacity={0.7 - i * 0.05}>
              <rect x={x - 3} y={170 - (i % 3) * 12} width="6" height={70 + (i % 3) * 12} />
              <circle cx={x} cy={160 - (i % 3) * 12} r={26 - (i % 2) * 6} />
            </g>
          ))}
        </>
      ) : d.motif === 'hills' ? (
        <>
          <path d="M0 170 Q100 110 200 160 T400 140 L400 260 L0 260Z" fill="#fff" opacity="0.25" />
          <path d="M0 210 Q120 160 240 205 T400 195 L400 260 L0 260Z" fill={a} opacity="0.6" />
          {Array.from({ length: 9 }, (_, i) => (
            <path key={i} d={`M${i * 48} ${232 - (i % 2) * 6} q24 -14 48 0`} stroke="#fff" strokeWidth="3" fill="none" opacity="0.35" />
          ))}
        </>
      ) : (
        <>
          <path d="M0 200 L400 185 L400 260 L0 260Z" fill={a} opacity="0.55" />
          <path d="M0 225 L400 215" stroke="#fff" strokeWidth="2" opacity="0.4" />
          <path d="M60 160 l20 -6 l20 6 l-20 6z M300 150 l14 -4 l14 4 l-14 4z" fill="#fff" opacity="0.6" />
        </>
      )}
      {d.motif === 'lake' && <ellipse cx="200" cy="236" rx="170" ry="16" fill="#fff" opacity="0.35" />}
      <path d="M40 60 q8 -6 16 0 q8 -6 16 0" stroke="#fff" strokeWidth="2" fill="none" opacity="0.6" />
    </svg>
  );
}

/** Hero backdrop: layered Himalayan ridges at dawn. */
export function HeroBackdrop() {
  return (
    <svg viewBox="0 0 1440 560" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <linearGradient id="hero-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#052E2D" />
          <stop offset="0.55" stopColor="#0B5D5B" />
          <stop offset="1" stopColor="#3AA29A" />
        </linearGradient>
        <radialGradient id="hero-sun" cx="0.78" cy="0.35" r="0.35">
          <stop offset="0" stopColor="#F7C65E" stopOpacity="0.55" />
          <stop offset="1" stopColor="#F7C65E" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1440" height="560" fill="url(#hero-sky)" />
      <rect width="1440" height="560" fill="url(#hero-sun)" />
      <circle cx="1120" cy="190" r="46" fill="#FAD98F" opacity="0.9" />
      <path d="M0 420 L120 330 L210 380 L330 250 L430 340 L540 270 L640 360 L760 230 L880 330 L980 260 L1100 350 L1220 280 L1330 340 L1440 300 L1440 560 L0 560Z" fill="#A2D6D1" opacity="0.22" />
      <path d="M330 250 L360 285 L340 280 L322 292Z M760 230 L792 270 L770 262 L748 276Z M1220 280 L1246 312 L1226 306 L1208 318Z" fill="#fff" opacity="0.55" />
      <path d="M0 470 L160 400 L300 450 L470 380 L620 445 L800 385 L980 450 L1150 395 L1300 440 L1440 410 L1440 560 L0 560Z" fill="#084645" opacity="0.75" />
      <path d="M0 520 L200 480 L420 515 L640 475 L880 520 L1100 480 L1300 515 L1440 495 L1440 560 L0 560Z" fill="#031D1C" opacity="0.8" />
      <g fill="none" stroke="#fff" strokeWidth="1.5" opacity="0.35" strokeDasharray="2 8">
        <path d="M120 200 Q520 60 980 160" />
      </g>
      <path d="M980 160 l-14 -4 l4 6 l-6 6 l16 -8z" fill="#fff" opacity="0.6" />
    </svg>
  );
}
