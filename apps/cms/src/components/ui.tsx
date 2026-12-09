import { useEffect, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Pill, cx, type Tone } from '@eyatra/ui';
import type { LiveState } from '../api';

// The operations console's UI kit, reused so both internal tools look and behave alike.
export { Btn, Panel, PageHeader, DataTable, Tabs, Drawer, KV, ErrorNote, EmptyNote, Loading, StatCard, Tag, SearchBox, SelectSm, type Column } from '@eyatra/admin/src/ui';
export { cx };

/* ------------------------------------------------------------ statuses */

const STATUS_TONE: Record<string, Tone> = { DRAFT: 'neutral', IN_REVIEW: 'info', APPROVED: 'brand', SCHEDULED: 'warning', PUBLISHED: 'success', ARCHIVED: 'neutral' };
const STATUS_LABEL: Record<string, string> = { DRAFT: 'Draft', IN_REVIEW: 'In review', APPROVED: 'Approved', SCHEDULED: 'Scheduled', PUBLISHED: 'Published', ARCHIVED: 'Archived' };

export function StatusBadge({ status }: { status: string }) {
  return (
    <Pill tone={STATUS_TONE[status] ?? 'neutral'} dot>
      {STATUS_LABEL[status] ?? status}
    </Pill>
  );
}

const LIVE: Record<LiveState, { tone: Tone; label: string }> = {
  live: { tone: 'success', label: 'Live on site' },
  scheduled: { tone: 'warning', label: 'Scheduled' },
  upcoming: { tone: 'info', label: 'Starts later' },
  expired: { tone: 'neutral', label: 'Ended' },
  inactive: { tone: 'neutral', label: 'Hidden' },
  not_live: { tone: 'neutral', label: 'Not on site' },
};

export function LiveBadge({ state, changes }: { state: LiveState; changes?: boolean }) {
  const l = LIVE[state];
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Pill tone={l.tone}>{l.label}</Pill>
      {changes && <Pill tone="warning">Unpublished changes</Pill>}
    </span>
  );
}

/* ------------------------------------------------------------ form fields */

export function Field({ label, hint, error, children, count, max, className, required }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; count?: number; max?: number; className?: string; required?: boolean }) {
  return (
    <label className={cx('block', className)}>
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-ink">
          {label}
          {required && <span className="ml-0.5 text-rhodo-600">*</span>}
        </span>
        {max != null && <span className={cx('text-[11px] tabular', (count ?? 0) > max ? 'font-bold text-rhodo-600' : 'text-ink-faint')}>{count ?? 0}/{max}</span>}
      </span>
      <span className="mt-1.5 block">{children}</span>
      {error ? <span className="mt-1 block text-xs font-semibold text-rhodo-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-ink-faint">{hint}</span> : null}
    </label>
  );
}

const inputCls = 'w-full rounded-lg border border-line-strong bg-white px-3 text-sm text-ink placeholder:text-ink-faint focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100 disabled:bg-mist disabled:text-ink-faint';

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, 'h-10', props.className)} />;
}
export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(inputCls, 'min-h-[88px] py-2 leading-relaxed', props.className)} />;
}
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(inputCls, 'h-10 pr-8', props.className)} />;
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cx('flex items-start gap-3', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-brand-600' : 'bg-line-strong')}
      >
        <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-4' : 'translate-x-0.5')} />
      </button>
      <span>
        <span className="block text-sm font-semibold text-ink">{label}</span>
        {hint && <span className="block text-xs text-ink-faint">{hint}</span>}
      </span>
    </label>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <button className="absolute inset-0 animate-fade-in bg-ink/45" onClick={onClose} aria-label="Close" tabIndex={-1} />
      <div className={cx('relative flex max-h-[90vh] w-full animate-slide-up flex-col rounded-2xl bg-white shadow-2xl', wide ? 'max-w-5xl' : 'max-w-lg')}>
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="font-bold text-ink">{title}</div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-faint hover:bg-mist" aria-label="Close dialog">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Notice({ tone = 'info', children, className }: { tone?: 'info' | 'warning' | 'danger' | 'success'; children: ReactNode; className?: string }) {
  const t = { info: 'border-sky-100 bg-sky-50 text-sky-700', warning: 'border-marigold-100 bg-marigold-50 text-marigold-700', danger: 'border-rhodo-100 bg-rhodo-50 text-rhodo-700', success: 'border-emerald-200 bg-emerald-50 text-emerald-700' }[tone];
  return <div className={cx('rounded-lg border px-3 py-2 text-sm', t, className)}>{children}</div>;
}

export function SectionHeading({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-3">
      <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-ink-faint">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-ink-faint">{hint}</p>}
    </div>
  );
}
