import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cx } from '@eyatra/ui';

const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function Month({ y, m, min, start, end, hover, onPick, onHover }: { y: number; m: number; min: string; start: string | null; end: string | null; hover: string | null; onPick: (d: string) => void; onHover: (d: string | null) => void }) {
  const first = new Date(Date.UTC(y, m, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const rangeEnd = end ?? hover;
  const label = new Date(Date.UTC(y, m, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className="w-full sm:w-[17rem]">
      <p className="mb-2 text-center text-sm font-bold text-ink">{label}</p>
      <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-ink-faint">
        {DOW.map((d) => (
          <span key={d} className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7" role="grid" aria-label={label}>
        {Array.from({ length: first }, (_, i) => (
          <span key={`e${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const d = iso(y, m, i + 1);
          const disabled = d < min;
          const isStart = d === start;
          const isEnd = d === end;
          const inRange = start && rangeEnd && d > start && d < rangeEnd;
          return (
            <button
              key={d}
              type="button"
              disabled={disabled}
              onClick={() => onPick(d)}
              onMouseEnter={() => onHover(d)}
              aria-pressed={isStart || isEnd}
              aria-label={new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
              className={cx(
                'relative my-0.5 h-10 text-sm font-semibold tabular transition-colors disabled:cursor-not-allowed disabled:text-line-strong',
                inRange && 'bg-brand-50 text-brand-800',
                isStart || isEnd ? 'rounded-xl bg-brand-700 text-white' : !disabled && 'rounded-xl text-ink hover:bg-mist',
                inRange && 'rounded-none',
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Calendar popover. In range mode (round trip) the first click sets departure
 * and the second sets return.
 */
export function DatePicker({
  open,
  onClose,
  min,
  start,
  end,
  range,
  picking,
  onChange,
  footer,
  align = 'left',
}: {
  open: boolean;
  onClose: () => void;
  min: string;
  start: string;
  end: string | null;
  range: boolean;
  picking: 'start' | 'end';
  onChange: (start: string, end: string | null, done: boolean) => void;
  footer?: ReactNode;
  align?: 'left' | 'right';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [mode, setMode] = useState<'start' | 'end'>(picking);
  const base = (picking === 'end' && end ? end : start) || min;
  const [cursor, setCursor] = useState(() => ({ y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 }));

  useEffect(() => {
    if (!open) return;
    setMode(picking);
    const b = (picking === 'end' && end ? end : start) || min;
    setCursor({ y: Number(b.slice(0, 4)), m: Number(b.slice(5, 7)) - 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, picking]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    setTimeout(() => document.addEventListener('mousedown', onDoc));
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const next = useMemo(() => (cursor.m === 11 ? { y: cursor.y + 1, m: 0 } : { y: cursor.y, m: cursor.m + 1 }), [cursor]);
  const minCursor = { y: Number(min.slice(0, 4)), m: Number(min.slice(5, 7)) - 1 };
  const atMin = cursor.y === minCursor.y && cursor.m === minCursor.m;

  if (!open) return null;

  const pick = (d: string) => {
    if (!range) return onChange(d, null, true);
    if (mode === 'start') {
      onChange(d, end && end >= d ? end : null, false);
      setMode('end');
    } else if (d < start) {
      onChange(d, null, false);
    } else onChange(start, d, true);
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={range ? (mode === 'start' ? 'Choose departure date' : 'Choose return date') : 'Choose date'}
      className={cx(
        'absolute top-full z-30 mt-2 w-[min(100vw-2rem,36rem)] animate-slide-up rounded-3xl border border-line bg-white p-4 shadow-[var(--shadow-float)] sm:p-5',
        align === 'right' ? 'right-0' : 'left-0',
      )}
    >
      {range && (
        <div className="mb-3 flex gap-2 text-xs font-semibold">
          <span className={cx('rounded-full px-3 py-1', mode === 'start' ? 'bg-brand-700 text-white' : 'bg-mist text-ink-soft')}>Departure</span>
          <span className={cx('rounded-full px-3 py-1', mode === 'end' ? 'bg-brand-700 text-white' : 'bg-mist text-ink-soft')}>Return</span>
        </div>
      )}
      <div className="relative">
        <button type="button" disabled={atMin} onClick={() => setCursor((c) => (c.m === 0 ? { y: c.y - 1, m: 11 } : { y: c.y, m: c.m - 1 }))} className="absolute left-0 top-0 rounded-full p-1.5 hover:bg-mist disabled:opacity-30" aria-label="Previous month">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button type="button" onClick={() => setCursor(next)} className="absolute right-0 top-0 rounded-full p-1.5 hover:bg-mist" aria-label="Next month">
          <ChevronRight className="h-5 w-5" />
        </button>
        <div className="flex gap-6" onMouseLeave={() => setHover(null)}>
          <Month {...cursor} min={min} start={start} end={end} hover={range && mode === 'end' ? hover : null} onPick={pick} onHover={setHover} />
          <div className="hidden sm:block">
            <Month {...next} min={min} start={start} end={end} hover={range && mode === 'end' ? hover : null} onPick={pick} onHover={setHover} />
          </div>
        </div>
      </div>
      {footer && <div className="mt-3 border-t border-line pt-3">{footer}</div>}
    </div>
  );
}
