import { forwardRef, useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, CheckCircle2, ChevronDown, Info, Loader2, X, XCircle } from 'lucide-react';
import { cx } from '@eyatra/ui';

export { cx };

/* ---------------------------------------------------------------- button */

type Variant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'dark';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 shadow-sm shadow-brand-900/10',
  accent: 'bg-marigold-400 text-ink hover:bg-marigold-500 shadow-sm shadow-marigold-700/20',
  secondary: 'bg-white text-ink ring-1 ring-inset ring-line-strong hover:ring-brand-500 hover:text-brand-700',
  ghost: 'text-brand-700 hover:bg-brand-50',
  danger: 'bg-white text-rhodo-700 ring-1 ring-inset ring-rhodo-100 hover:bg-rhodo-50',
  dark: 'bg-ink text-white hover:bg-ink/90',
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; size?: 'sm' | 'md' | 'lg' }>(
  function Button({ variant = 'primary', loading, size = 'md', className, children, disabled, ...rest }, ref) {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cx(
          'inline-flex select-none items-center justify-center gap-2 rounded-xl font-semibold transition-[background,box-shadow,color,transform] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100',
          size === 'lg' ? 'h-14 px-7 text-base' : size === 'sm' ? 'h-9 px-3.5 text-sm' : 'h-11 px-5 text-sm',
          VARIANTS[variant],
          className,
        )}
        {...rest}
      >
        {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {children}
      </button>
    );
  },
);

/** Anchor styled like a Button (for downloads and external links). */
export function ButtonLink({ variant = 'primary', size = 'md', className, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <a
      className={cx('inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors', size === 'lg' ? 'h-14 px-7 text-base' : size === 'sm' ? 'h-9 px-3.5 text-sm' : 'h-11 px-5 text-sm', VARIANTS[variant], className)}
      {...rest}
    >
      {children}
    </a>
  );
}

/* ------------------------------------------------------------------ card */

export function Card({ className, children, as: As = 'div' }: { className?: string; children: ReactNode; as?: 'div' | 'section' | 'article' | 'aside' }) {
  return <As className={cx('rounded-[var(--radius-card)] border border-line bg-white shadow-[var(--shadow-card)]', className)}>{children}</As>;
}

export function SectionTitle({ eyebrow, title, subtitle, action, className }: { eyebrow?: string; title: string; subtitle?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('mb-6 flex flex-wrap items-end justify-between gap-4', className)}>
      <div className="max-w-2xl">
        {eyebrow && <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-600">{eyebrow}</p>}
        <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-ink sm:text-[28px]">{title}</h2>
        {subtitle && <p className="mt-1.5 text-ink-soft">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

/* ---------------------------------------------------------------- inputs */

export function Field({ label, htmlFor, error, hint, children, className }: { label: string; htmlFor: string; error?: string | null; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-ink-soft">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="mt-1.5 flex items-center gap-1 text-sm font-medium text-rhodo-600" role="alert">
          <XCircle className="h-3.5 w-3.5" aria-hidden /> {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-faint">{hint}</p>
      ) : null}
    </div>
  );
}

const inputCls =
  'h-12 w-full rounded-xl border bg-white px-3.5 text-[15px] text-ink placeholder:text-ink-faint transition-[border,box-shadow] focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100 read-only:bg-mist';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input({ invalid, className, ...rest }, ref) {
  return <input ref={ref} aria-invalid={invalid || undefined} className={cx(inputCls, invalid ? 'border-rhodo-500 bg-rhodo-50/30' : 'border-line-strong', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(function Select({ invalid, className, children, ...rest }, ref) {
  return (
    <div className="relative">
      <select ref={ref} aria-invalid={invalid || undefined} className={cx(inputCls, 'appearance-none pr-10', invalid ? 'border-rhodo-500' : 'border-line-strong', className)} {...rest}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
    </div>
  );
});

/** Pill-style segmented control (trip type, sort, tabs). */
export function Segmented<T extends string>({ value, onChange, options, size = 'md', className, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; disabled?: boolean }[]; size?: 'sm' | 'md'; className?: string; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex rounded-full bg-mist p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-full font-semibold transition-colors disabled:opacity-40',
            size === 'sm' ? 'px-3 py-1 text-xs' : 'px-4 py-1.5 text-sm',
            value === o.value ? 'bg-white text-brand-800 shadow-sm' : 'text-ink-soft hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Checkbox({ checked, onChange, children, invalid, id }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; invalid?: boolean; id?: string }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-sm text-ink-soft">
      <span className="relative mt-0.5 flex">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-invalid={invalid || undefined} className="peer h-5 w-5 appearance-none rounded-md border border-line-strong bg-white checked:border-brand-700 checked:bg-brand-700 aria-[invalid=true]:border-rhodo-500" />
        <Check className="pointer-events-none absolute inset-0 m-auto h-3.5 w-3.5 text-white opacity-0 peer-checked:opacity-100" aria-hidden />
      </span>
      <span>{children}</span>
    </label>
  );
}

/* ---------------------------------------------------------------- alerts */

type Tone = 'info' | 'success' | 'warning' | 'error';
const TONES: Record<Tone, { cls: string; Icon: typeof Info }> = {
  info: { cls: 'border-sky-100 bg-sky-50 text-sky-700', Icon: Info },
  success: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-900', Icon: CheckCircle2 },
  warning: { cls: 'border-marigold-100 bg-marigold-50 text-marigold-700', Icon: AlertTriangle },
  error: { cls: 'border-rhodo-100 bg-rhodo-50 text-rhodo-700', Icon: XCircle },
};

export function Alert({ tone = 'info', title, children, action, className }: { tone?: Tone; title?: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  const { cls, Icon } = TONES[tone];
  return (
    <div className={cx('flex gap-3 rounded-2xl border p-4 text-sm', cls, className)} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <p className="font-bold">{title}</p>}
        {children && <div className={cx(title && 'mt-0.5', 'opacity-90')}>{children}</div>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  );
}

export function Badge({ tone = 'neutral', children, className }: { tone?: 'neutral' | 'brand' | 'success' | 'warning' | 'error' | 'info'; children: ReactNode; className?: string }) {
  const t = {
    neutral: 'bg-mist text-ink-soft ring-line',
    brand: 'bg-brand-50 text-brand-700 ring-brand-100',
    info: 'bg-sky-50 text-sky-700 ring-sky-100',
    success: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    warning: 'bg-marigold-50 text-marigold-700 ring-marigold-100',
    error: 'bg-rhodo-50 text-rhodo-700 ring-rhodo-100',
  }[tone];
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', t, className)}>{children}</span>;
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-ink-soft" role="status">
      <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden />
      <span className="text-sm">{label}</span>
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-lg bg-line/70', className)} aria-hidden />;
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-line-strong bg-white px-6 py-12 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-mist text-ink-faint">{icon}</span>
      <p className="mt-3 font-bold text-ink">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-sm text-sm text-ink-soft">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ----------------------------------------------------------------- modal */

export function Modal({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; size?: 'md' | 'lg' }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <button className="absolute inset-0 animate-fade-in bg-ink/50 backdrop-blur-[2px]" aria-label="Close" onClick={onClose} tabIndex={-1} />
      <div className={cx('relative max-h-[92vh] w-full animate-slide-up overflow-auto rounded-t-3xl bg-white shadow-[var(--shadow-float)] sm:rounded-3xl', size === 'lg' ? 'sm:max-w-2xl' : 'sm:max-w-md')}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-white px-5 py-4">
          <h2 className="text-lg font-bold text-ink">{title}</h2>
          <button onClick={onClose} className="rounded-full p-1.5 text-ink-faint hover:bg-mist hover:text-ink" aria-label="Close dialog">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
        {footer && <div className="sticky bottom-0 border-t border-line bg-white px-5 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* --------------------------------------------------------------- stepper */

export const BOOKING_STEPS = ['Flight', 'Passengers', 'Review', 'Payment', 'Ticket'] as const;

export function Stepper({ current, className }: { current: 0 | 1 | 2 | 3 | 4; className?: string }) {
  return (
    <nav aria-label="Booking progress" className={className}>
      <p className="mb-2 text-xs font-semibold text-ink-faint sm:hidden">
        Step {current + 1} of {BOOKING_STEPS.length} · <span className="text-ink">{BOOKING_STEPS[current]}</span>
      </p>
      <ol className="flex items-center gap-1.5 sm:gap-2">
        {BOOKING_STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-1.5 sm:flex-none sm:gap-2" aria-current={i === current ? 'step' : undefined}>
            <span
              className={cx(
                'hidden h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold sm:flex',
                i < current ? 'bg-brand-700 text-white' : i === current ? 'bg-marigold-400 text-ink ring-4 ring-marigold-100' : 'bg-mist text-ink-faint ring-1 ring-line',
              )}
            >
              {i < current ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <span className={cx('hidden text-sm font-semibold lg:inline', i === current ? 'text-ink' : i < current ? 'text-brand-700' : 'text-ink-faint')}>{s}</span>
            <span className={cx('h-1.5 flex-1 rounded-full sm:hidden', i <= current ? 'bg-brand-600' : 'bg-line')} aria-hidden />
            {i < BOOKING_STEPS.length - 1 && <span className={cx('hidden h-px w-5 sm:block lg:w-8', i < current ? 'bg-brand-500' : 'bg-line-strong')} aria-hidden />}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Green page-title band shown directly under the main navigation. `overlap` leaves room for a card that pulls up into it. */
export function PageHeader({ eyebrow, title, subtitle, overlap, children }: { eyebrow: string; title: string; subtitle?: string; overlap?: boolean; children?: ReactNode }) {
  return (
    <section className="bg-brand-900">
      <div className={cx('mx-auto max-w-5xl px-4 pt-12 text-center sm:px-6', overlap ? 'pb-24' : 'pb-12')}>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-marigold-300">{eyebrow}</p>
        <h1 className="mt-2 text-3xl font-extrabold text-white sm:text-4xl">{title}</h1>
        {subtitle && <p className="mx-auto mt-2 max-w-lg text-brand-200">{subtitle}</p>}
        {children}
      </div>
    </section>
  );
}
