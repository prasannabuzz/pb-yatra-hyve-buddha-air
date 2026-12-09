/**
 * Lightweight SVG charts for the operations console (no chart library).
 * Rules: one y-axis per chart, 2px lines, 4px rounded bar ends, recessive grid,
 * hover tooltip on every chart, legend whenever there are 2+ series.
 */
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { cx } from '@eyatra/ui';

/** Categorical order — validated for CVD separation and 3:1 contrast on white. Assign in order, never cycle. */
export const SERIES = ['#00A08F', '#C97D0B', '#4C6EDB', '#C2417E'] as const;

/** Status colours (always shown with a text label). */
export const STATUS_COLORS = { success: '#10B981', info: '#2F8FC4', warning: '#E99A16', danger: '#D23B48', neutral: '#9AA5B1', brand: '#138A85' } as const;

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function Tooltip({ x, y, children, width }: { x: number; y: number; children: ReactNode; width: number }) {
  const left = Math.min(Math.max(x, 70), width - 70);
  return (
    <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-ink px-2.5 py-1.5 text-[11px] text-white shadow-lg" style={{ left, top: y - 8 }}>
      {children}
    </div>
  );
}

/* --------------------------------------------------------------- area / line */

export interface Point {
  label: string;
  value: number;
}

export function AreaChart({ data, height = 220, format = (n) => n.toLocaleString(), color = SERIES[0], ariaLabel, compare }: { data: Point[]; height?: number; format?: (n: number) => string; color?: string; ariaLabel: string; compare?: { data: Point[]; label: string; currentLabel: string } }) {
  const gid = useId().replace(/:/g, '');
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = height;
  const pad = { l: 44, r: 12, t: 12, b: 26 };
  const all = [...data.map((d) => d.value), ...(compare?.data.map((d) => d.value) ?? [])];
  const max = niceMax(Math.max(...all, 0));
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, data.length - 1);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const path = (pts: Point[]) => pts.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
  const line = path(data);
  const area = `${line} L${x(data.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const every = Math.ceil(data.length / 7);

  const onMove = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };

  return (
    <div>
      {compare && (
        <div className="mb-2 flex gap-4 text-xs text-ink-soft">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded" style={{ background: color }} /> {compare.currentLabel}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded border-t-2 border-dashed border-ink-faint" /> {compare.label}
          </span>
        </div>
      )}
      <div ref={ref} className="relative" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.22" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#E2E7ED" strokeWidth="1" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="fill-ink-faint text-[10px]">
                {format(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) =>
            i % every === 0 || i === data.length - 1 ? (
              <text key={d.label} x={x(i)} y={H - 8} textAnchor="middle" className="fill-ink-faint text-[10px]">
                {d.label}
              </text>
            ) : null,
          )}
          {compare && <path d={path(compare.data)} fill="none" stroke="#9AA5B1" strokeWidth="2" strokeDasharray="4 4" />}
          <path d={area} fill={`url(#${gid})`} />
          <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {hover !== null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={y(0)} stroke="#46525F" strokeWidth="1" strokeDasharray="3 3" />
              <circle cx={x(hover)} cy={y(data[hover].value)} r="5" fill={color} stroke="#fff" strokeWidth="2" />
            </>
          )}
        </svg>
        {hover !== null && ref.current && (
          <Tooltip x={(x(hover) / W) * ref.current.clientWidth} y={(y(data[hover].value) / H) * ref.current.clientHeight} width={ref.current.clientWidth}>
            <span className="block text-white/70">{data[hover].label}</span>
            <b className="tabular">{format(data[hover].value)}</b>
            {compare?.data[hover] && <span className="block text-white/70">prev: {format(compare.data[hover].value)}</span>}
          </Tooltip>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- bars */

export function BarChart({ data, height = 200, format = (n) => n.toLocaleString(), color = SERIES[0], ariaLabel, highlightLast = false }: { data: Point[]; height?: number; format?: (n: number) => string; color?: string; ariaLabel: string; highlightLast?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = height;
  const pad = { l: 40, r: 8, t: 10, b: 24 };
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const bw = (W - pad.l - pad.r) / data.length;
  const gap = Math.max(2, bw * 0.28);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const every = Math.ceil(data.length / 8);
  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t * max)} y2={y(t * max)} stroke="#E2E7ED" />
            <text x={pad.l - 6} y={y(t * max) + 4} textAnchor="end" className="fill-ink-faint text-[10px]">
              {format(t * max)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const bx = pad.l + i * bw + gap / 2;
          const h = Math.max(0, y(0) - y(d.value));
          const r = Math.min(4, (bw - gap) / 2, h);
          const top = y(d.value);
          const w = bw - gap;
          const p = h > 0 ? `M${bx},${y(0)} V${top + r} Q${bx},${top} ${bx + r},${top} H${bx + w - r} Q${bx + w},${top} ${bx + w},${top + r} V${y(0)} Z` : '';
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)}>
              <rect x={pad.l + i * bw} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="transparent" />
              {p && <path d={p} fill={color} opacity={hover === null ? (highlightLast && i !== data.length - 1 ? 0.55 : 1) : hover === i ? 1 : 0.4} />}
              {(i % every === 0 || i === data.length - 1) && (
                <text x={bx + w / 2} y={H - 7} textAnchor="middle" className="fill-ink-faint text-[10px]">
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && ref.current && (
        <Tooltip x={((pad.l + hover * bw + bw / 2) / W) * ref.current.clientWidth} y={(y(data[hover].value) / H) * ref.current.clientHeight} width={ref.current.clientWidth}>
          <span className="block text-white/70">{data[hover].label}</span>
          <b className="tabular">{format(data[hover].value)}</b>
        </Tooltip>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- donut */

export interface Slice {
  label: string;
  value: number;
  color: string;
}

export function Donut({ data, center, ariaLabel }: { data: Slice[]; center?: ReactNode; ariaLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const R = 70;
  const r = 50;
  const arcs = useMemo(() => {
    let a = -Math.PI / 2;
    return data.map((d) => {
      const sweep = (d.value / total) * Math.PI * 2;
      const start = a;
      a += sweep;
      return { start, end: a, d };
    });
  }, [data, total]);
  const pt = (rad: number, ang: number) => [80 + rad * Math.cos(ang), 80 + rad * Math.sin(ang)];
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 160 160" className="h-full w-full" role="img" aria-label={ariaLabel}>
          {arcs.map(({ start, end, d }, i) => {
            if (d.value <= 0) return null;
            const e = end - start >= Math.PI * 2 ? end - 0.0001 : end;
            const large = e - start > Math.PI ? 1 : 0;
            const [x1, y1] = pt(R, start);
            const [x2, y2] = pt(R, e);
            const [x3, y3] = pt(r, e);
            const [x4, y4] = pt(r, start);
            return (
              <path
                key={d.label}
                d={`M${x1},${y1} A${R},${R} 0 ${large} 1 ${x2},${y2} L${x3},${y3} A${r},${r} 0 ${large} 0 ${x4},${y4} Z`}
                fill={d.color}
                stroke="#fff"
                strokeWidth="2"
                opacity={hover === null || hover === i ? 1 : 0.35}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          {hover !== null ? (
            <>
              <span className="text-lg font-extrabold tabular text-ink">{data[hover].value.toLocaleString()}</span>
              <span className="max-w-20 text-[10px] leading-tight text-ink-soft">{data[hover].label}</span>
            </>
          ) : (
            center
          )}
        </div>
      </div>
      <ul className="w-full min-w-0 space-y-1.5 text-xs">
        {data.map((d, i) => (
          <li key={d.label} className={cx('flex items-center gap-2 rounded-md px-1.5 py-0.5', hover === i && 'bg-mist')} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: d.color }} />
            <span className="flex-1 truncate text-ink-soft">{d.label}</span>
            <span className="font-bold tabular text-ink">{d.value.toLocaleString()}</span>
            <span className="w-10 text-right tabular text-ink-faint">{Math.round((d.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ----------------------------------------------------- horizontal ranking */

export function HBarList({ rows, format = (n) => n.toLocaleString(), color = SERIES[0] }: { rows: { label: ReactNode; value: number; sub?: ReactNode; key: string }[]; format?: (n: number) => string; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} title={`${format(r.value)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate font-semibold text-ink">{r.label}</span>
            <span className="shrink-0 font-bold tabular text-ink">
              {format(r.value)} {r.sub && <span className="ml-1 text-xs font-normal text-ink-faint">{r.sub}</span>}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-mist">
            <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Sparkline({ values, color = SERIES[0] }: { values: number[]; color?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 72},${22 - ((v - min) / (max - min || 1)) * 20}`).join(' ');
  return (
    <svg viewBox="0 0 72 24" className="h-6 w-[72px]" aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Stacked 100% bar with gaps — for status mixes inside table rows / cards. */
export function StackBar({ parts }: { parts: { value: number; color: string; label: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
      {parts.filter((p) => p.value > 0).map((p) => (
        <span key={p.label} title={`${p.label}: ${p.value}`} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
      ))}
    </div>
  );
}
