import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Inbox, Loader2, Search, TrendingDown, TrendingUp, X } from 'lucide-react';
import { StatusPill, cx, humanize, statusTone, TONE_CLASSES, type Tone } from '@eyatra/ui';

export { cx };

/* ---------------------------------------------------------------- button */

export function Btn({ variant = 'primary', size = 'md', loading, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; size?: 'sm' | 'md'; loading?: boolean }) {
  return (
    <button
      disabled={rest.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
        variant === 'primary' && 'bg-brand-700 text-white shadow-sm hover:bg-brand-800',
        variant === 'secondary' && 'bg-white text-ink ring-1 ring-inset ring-line-strong hover:bg-mist',
        variant === 'danger' && 'bg-white text-rhodo-700 ring-1 ring-inset ring-rhodo-100 hover:bg-rhodo-50',
        variant === 'ghost' && 'text-ink-soft hover:bg-mist hover:text-ink',
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

/* ----------------------------------------------------------------- panel */

export function Panel({ title, subtitle, actions, children, className, flush = false }: { title?: ReactNode; subtitle?: string; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cx('min-w-0 rounded-xl border border-line bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            {title && <h2 className="text-sm font-bold text-ink">{title}</h2>}
            {subtitle && <p className="text-xs text-ink-faint">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, crumbs }: { title: string; subtitle?: string; actions?: ReactNode; crumbs?: [string, string?][] }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {crumbs && (
          <nav className="mb-1 flex items-center gap-1 text-xs text-ink-faint" aria-label="Breadcrumb">
            {crumbs.map(([label, to], i) => (
              <span key={label} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="h-3 w-3" />}
                {to ? (
                  <Link to={to} className="font-semibold hover:text-brand-700">
                    {label}
                  </Link>
                ) : (
                  label
                )}
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- status */

export function Status({ s, label }: { s: string; label?: string }) {
  return <StatusPill status={s} label={label ?? humanize(s)} />;
}

export function Tag({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-bold ring-1 ring-inset', TONE_CLASSES[tone])}>{children}</span>;
}
export { statusTone };

/* ------------------------------------------------------------ stat card */

export function StatCard({ label, value, hint, delta, icon, tone = 'brand', to, spark }: { label: string; value: ReactNode; hint?: ReactNode; delta?: number | null; icon?: ReactNode; tone?: Tone; to?: string; spark?: ReactNode }) {
  const iconTone: Record<Tone, string> = {
    brand: 'bg-brand-50 text-brand-700',
    info: 'bg-sky-50 text-sky-700',
    success: 'bg-emerald-50 text-emerald-700',
    warning: 'bg-marigold-50 text-marigold-700',
    danger: 'bg-rhodo-50 text-rhodo-600',
    neutral: 'bg-mist text-ink-soft',
  };
  const body = (
    <div className="group h-full rounded-xl border border-line bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors hover:border-brand-200">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold text-ink-soft">{label}</p>
        {icon && <span className={cx('flex h-8 w-8 items-center justify-center rounded-lg', iconTone[tone])}>{icon}</span>}
      </div>
      <p className="mt-1 text-2xl font-extrabold tabular tracking-tight text-ink">{value}</p>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-ink-faint">
          {delta != null && (
            <span className={cx('inline-flex items-center gap-0.5 font-bold', delta >= 0 ? 'text-emerald-700' : 'text-rhodo-600')}>
              {delta >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {Math.abs(delta).toFixed(1)}%
            </span>
          )}
          {hint}
        </p>
        {spark}
      </div>
    </div>
  );
  return to ? (
    <Link to={to} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

/* ----------------------------------------------------------------- table */

export function Table({ head, children, empty, minWidth = 640 }: { head: ReactNode[]; children: ReactNode; empty?: boolean; minWidth?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm" style={{ minWidth }}>
        <thead>
          <tr className="border-b border-line bg-cloud text-[11px] uppercase tracking-wider text-ink-faint">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-2.5 font-bold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
      {empty && <EmptyNote />}
    </div>
  );
}

export interface Column<T> {
  key: string;
  label: ReactNode;
  render: (row: T) => ReactNode;
  sort?: (row: T) => string | number;
  className?: string;
  /** Hide in the mobile card view. */
  hideOnCard?: boolean;
}

/**
 * Sortable data table. Below the md breakpoint each row becomes a card, so
 * operations staff can still work from a phone without horizontal scrolling.
 */
export function DataTable<T>({ rows, columns, rowKey, onRowClick, empty, initialSort, cardTitle }: { rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void; empty?: ReactNode; initialSort?: { key: string; dir: 'asc' | 'desc' }; cardTitle?: (r: T) => ReactNode }) {
  const [sort, setSort] = useState(initialSort ?? null);
  const col = sort && columns.find((c) => c.key === sort.key);
  const sorted = col?.sort
    ? [...rows].sort((a, b) => {
        const x = col.sort!(a);
        const y = col.sort!(b);
        return (x < y ? -1 : x > y ? 1 : 0) * (sort!.dir === 'asc' ? 1 : -1);
      })
    : rows;
  if (!rows.length) return <>{empty ?? <EmptyNote />}</>;
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line bg-cloud text-[11px] uppercase tracking-wider text-ink-faint">
              {columns.map((c) => (
                <th key={c.key} className={cx('whitespace-nowrap px-3 py-2.5 font-bold', c.className)} aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {c.sort ? (
                    <button className="inline-flex items-center gap-1 uppercase hover:text-ink" onClick={() => setSort((s) => ({ key: c.key, dir: s?.key === c.key && s.dir === 'desc' ? 'asc' : 'desc' }))}>
                      {c.label}
                      {sort?.key === c.key ? sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" /> : <ChevronsUpDown className="h-3 w-3 opacity-40" />}
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {sorted.map((r) => (
              <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={cx('align-middle', onRowClick && 'cursor-pointer hover:bg-brand-50/40')}>
                {columns.map((c) => (
                  <td key={c.key} className={cx('whitespace-nowrap px-3 py-2.5', c.className)}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden">
        {sorted.map((r) => (
          <li key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={cx('space-y-1.5 px-4 py-3', onRowClick && 'cursor-pointer active:bg-mist')}>
            {cardTitle && <div className="font-bold text-ink">{cardTitle(r)}</div>}
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              {columns
                .filter((c) => !c.hideOnCard)
                .map((c) => (
                  <div key={c.key} className="min-w-0">
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">{c.label}</dt>
                    <dd className="truncate text-ink">{c.render(r)}</dd>
                  </div>
                ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  const nums = Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs text-ink-soft">
      <span>
        Showing <b className="text-ink">{from}–{to}</b> of <b className="text-ink">{total.toLocaleString()}</b>
      </span>
      <div className="flex items-center gap-1">
        <Btn variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="h-3.5 w-3.5" />
        </Btn>
        {nums.map((n, i) => (
          <span key={n} className="flex items-center gap-1">
            {i > 0 && nums[i - 1] !== n - 1 && <span className="px-1">…</span>}
            <button onClick={() => onPage(n)} aria-current={n === page ? 'page' : undefined} className={cx('h-8 min-w-8 rounded-lg px-2 font-bold', n === page ? 'bg-brand-700 text-white' : 'hover:bg-mist')}>
              {n}
            </button>
          </span>
        ))}
        <Btn variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight className="h-3.5 w-3.5" />
        </Btn>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- toolbar */

export function SearchBox({ value, onChange, placeholder, onSubmit }: { value: string; onChange: (v: string) => void; placeholder: string; onSubmit?: () => void }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.();
      }}
      className="relative min-w-0 flex-1 sm:max-w-xs"
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-9 w-full rounded-lg border border-line-strong bg-white pl-9 pr-3 text-sm placeholder:text-ink-faint focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100" />
    </form>
  );
}

export function SelectSm({ value, onChange, children, label }: { value: string; onChange: (v: string) => void; children: ReactNode; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-9 rounded-lg border border-line-strong bg-white px-2.5 text-sm font-medium text-ink focus:border-brand-500 focus:outline-none">
      {children}
    </select>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line scrollbar-none" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)} className={cx('-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors', value === t.value ? 'border-brand-600 text-brand-800' : 'border-transparent text-ink-soft hover:text-ink')}>
          {t.label}
          {t.count != null && <span className={cx('rounded-full px-1.5 text-[11px] font-bold', value === t.value ? 'bg-brand-100 text-brand-800' : 'bg-mist text-ink-faint')}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------- feedback */

export function Json({ value }: { value: unknown }) {
  return <pre className="max-h-80 overflow-auto rounded-lg bg-ink p-3 font-mono text-[11px] leading-relaxed text-emerald-100">{JSON.stringify(value, null, 2)}</pre>;
}

export function ErrorNote({ msg }: { msg: string | null }) {
  return msg ? (
    <p className="rounded-lg border border-rhodo-100 bg-rhodo-50 px-3 py-2 text-sm text-rhodo-700" role="alert">
      {msg}
    </p>
  ) : null;
}

export function EmptyNote({ children = 'Nothing to show' }: { children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-ink-faint">
      <Inbox className="h-6 w-6" />
      {children}
    </div>
  );
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-4" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-9 animate-pulse rounded-lg bg-mist" />
      ))}
    </div>
  );
}

/** Shown in live mode when a screen needs an API endpoint that doesn't exist yet. */
/* ---------------------------------------------------------------- drawer */

export function Drawer({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[65]" role="dialog" aria-modal="true">
      <button className="absolute inset-0 animate-fade-in bg-ink/40" onClick={onClose} aria-label="Close" tabIndex={-1} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-lg animate-slide-up flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="min-w-0 font-bold text-ink">{title}</div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-faint hover:bg-mist" aria-label="Close panel">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="border-t border-line px-5 py-3">{footer}</div>}
      </aside>
    </div>,
    document.body,
  );
}

export function KV({ items, cols = 2 }: { items: [ReactNode, ReactNode][]; cols?: 1 | 2 | 3 }) {
  return (
    <dl className={cx('grid gap-x-4 gap-y-3 text-sm', cols === 1 ? 'grid-cols-1' : cols === 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2')}>
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">{k}</dt>
          <dd className="mt-0.5 break-words text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
