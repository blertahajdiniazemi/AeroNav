'use client';

import clsx from 'clsx';
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';
import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { useTranslations } from 'use-intl';

/* ------------------------------------------------------------------ Button */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type Size = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  block?: boolean;
}

const variantClass: Record<Variant, string> = {
  primary: 'bg-brand text-brand-fg hover:brightness-110 active:brightness-95 shadow-sm',
  secondary: 'bg-card-2 text-fg hover:bg-line active:bg-line-strong',
  ghost: 'bg-transparent text-fg hover:bg-card-2',
  outline: 'border border-line-strong bg-card text-fg hover:bg-card-2',
  danger: 'bg-danger text-white hover:brightness-110',
};
const sizeClass: Record<Size, string> = {
  sm: 'h-9 px-3 text-sm gap-1.5',
  md: 'h-11 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, block, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex items-center justify-center rounded-xl font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50',
        variantClass[variant],
        sizeClass[size],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  size?: Size;
  variant?: 'solid' | 'ghost' | 'outline';
  active?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, size = 'md', variant = 'solid', active, className, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-xl transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50',
        size === 'sm' ? 'size-9' : size === 'lg' ? 'size-12' : 'size-11',
        variant === 'solid' && 'bg-card text-fg shadow-float hover:bg-card-2',
        variant === 'ghost' && 'bg-transparent text-fg hover:bg-card-2',
        variant === 'outline' && 'border border-line bg-card text-fg hover:bg-card-2',
        active && 'ring-2 ring-brand text-brand-ink',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});

/* -------------------------------------------------------------------- Card */

export function Card({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={clsx('rounded-2xl border border-line bg-card text-fg shadow-sm', className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={clsx('flex items-start justify-between gap-3 px-4 pt-4', className)}>
      <div className="min-w-0">
        <h3 className="text-base font-semibold leading-tight">{title}</h3>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------- Badge */

export type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'violet';

const toneClass: Record<Tone, string> = {
  neutral: 'bg-card-2 text-fg border-line',
  brand: 'bg-brand/10 text-brand-ink border-brand/30',
  success: 'bg-success/10 text-success border-success/30',
  warning: 'bg-warning/15 text-amber-700 dark:text-amber-300 border-warning/40',
  danger: 'bg-danger/10 text-danger border-danger/30',
  info: 'bg-sky/15 text-sky-700 dark:text-sky-300 border-sky/40',
  violet: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30',
};

export function Badge({ tone = 'neutral', icon, className, children, ...rest }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone; icon?: ReactNode }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap', toneClass[tone], className)} {...rest}>
      {icon}
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------- Input */

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ label, hint, error, leading, trailing, className, id, ...rest }, ref) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <div className={clsx('flex flex-col gap-1', className)}>
      {label && (
        <label htmlFor={inputId} className="text-sm font-medium text-fg">
          {label}
        </label>
      )}
      <div className={clsx('flex h-11 items-center gap-2 rounded-xl border bg-card px-3 text-fg focus-within:ring-2 focus-within:ring-brand', error ? 'border-danger' : 'border-line')}>
        {leading}
        <input ref={ref} id={inputId} className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted" aria-invalid={!!error} {...rest} />
        {trailing}
      </div>
      {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
});

export function SearchInput({ value, onChange, onClear, className, ...rest }: Omit<InputProps, 'onChange' | 'value'> & { value: string; onChange: (v: string) => void; onClear?: () => void }) {
  const t = useTranslations();
  return (
    <Input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      leading={<Search className="size-4 shrink-0 text-muted" aria-hidden />}
      trailing={
        value ? (
          <button type="button" className="tap -mr-2 flex items-center justify-center text-muted hover:text-fg" aria-label={t('common.actions.clear')} onClick={() => (onClear ? onClear() : onChange(''))}>
            <X className="size-4" aria-hidden />
          </button>
        ) : null
      }
      className={className}
      autoComplete="off"
      {...rest}
    />
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  options: { value: string; label: string }[];
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ label, options, className, id, ...rest }, ref) {
  const auto = useId();
  const selectId = id ?? auto;
  return (
    <div className={clsx('flex flex-col gap-1', className)}>
      {label && (
        <label htmlFor={selectId} className="text-sm font-medium text-fg">
          {label}
        </label>
      )}
      <div className="relative">
        <select ref={ref} id={selectId} className="h-11 w-full appearance-none rounded-xl border border-line bg-card pl-3 pr-9 text-sm text-fg outline-none focus:ring-2 focus:ring-brand" {...rest}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      </div>
    </div>
  );
});

/* ------------------------------------------------------------------ Switch */

export function Switch({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-sm font-medium text-fg">
          {label}
        </label>
        {description && <p className="text-xs text-muted">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={clsx(
          'relative h-7 w-12 shrink-0 rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50',
          checked ? 'bg-brand' : 'bg-line-strong',
        )}
      >
        <span className={clsx('absolute top-0.5 size-6 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-5.5' : 'translate-x-0.5')} />
        <span className="sr-only">{label}</span>
      </button>
    </div>
  );
}

/* ---------------------------------------------------------- SegmentedControl */

export function SegmentedControl<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; icon?: ReactNode }[]; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={clsx('grid gap-1 rounded-xl bg-card-2 p-1', className)} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={clsx(
              'flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-focus',
              active ? 'bg-card text-fg shadow-sm' : 'text-muted hover:text-fg',
            )}
          >
            {o.icon}
            <span className="truncate">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------- Tabs */

export function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode; count?: number }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="scrollbar-none flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={clsx('-mb-px flex h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm font-medium transition', active ? 'border-brand text-brand-ink' : 'border-transparent text-muted hover:text-fg')}
          >
            {tab.label}
            {tab.count !== undefined && <span className="rounded-full bg-card-2 px-1.5 text-xs text-muted">{tab.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- Chips */

export function Chip({ active, onClick, children, icon, className }: { active?: boolean; onClick?: () => void; children: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-focus',
        active ? 'border-brand bg-brand text-brand-fg' : 'border-line bg-card text-fg hover:bg-card-2',
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

/* ----------------------------------------------------------------- Spinner */

export function Spinner({ className, label }: { className?: string; label?: string }) {
  const t = useTranslations();
  return (
    <div role="status" className={clsx('flex items-center justify-center gap-2 text-muted', className)}>
      <Loader2 className="size-5 animate-spin" aria-hidden />
      <span className="text-sm">{label ?? t('common.labels.loading')}</span>
    </div>
  );
}

/* --------------------------------------------------------------- EmptyState */

export function EmptyState({ icon, title, text, action, className }: { icon?: ReactNode; title: ReactNode; text?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={clsx('flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line p-6 text-center', className)}>
      {icon && <div className="text-muted [&>svg]:size-8">{icon}</div>}
      <p className="text-sm font-semibold text-fg">{title}</p>
      {text && <p className="max-w-sm text-sm text-muted">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- ListItem */

export interface ListItemProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> {
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  as?: 'button' | 'div';
  selected?: boolean;
}

export function ListItem({ leading, title, subtitle, trailing, as = 'button', selected, className, ...rest }: ListItemProps) {
  const inner = (
    <>
      {leading && <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-card-2 text-fg [&>svg]:size-5">{leading}</div>}
      <div className="min-w-0 flex-1 text-left">
        <div className="truncate text-sm font-medium text-fg">{title}</div>
        {subtitle && <div className="truncate text-xs text-muted">{subtitle}</div>}
      </div>
      {trailing && <div className="flex shrink-0 items-center gap-1 text-muted">{trailing}</div>}
    </>
  );
  const cls = clsx('flex w-full items-center gap-3 rounded-xl px-2 py-2 transition', as === 'button' && 'hover:bg-card-2 focus-visible:outline-2 focus-visible:outline-focus', selected && 'bg-brand/10', className);
  if (as === 'div') return <div className={cls}>{inner}</div>;
  return (
    <button type="button" className={cls} aria-pressed={selected} {...rest}>
      {inner}
    </button>
  );
}

/* ------------------------------------------------------------------- Sheet */

export function Sheet({ open, onClose, title, children, side = 'bottom', className, hideHeader }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; side?: 'bottom' | 'right' | 'center'; className?: string; hideHeader?: boolean }) {
  const t = useTranslations();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" style={{ alignItems: side === 'bottom' ? 'flex-end' : side === 'center' ? 'center' : 'stretch', justifyContent: side === 'right' ? 'flex-end' : 'center' }}>
      <button type="button" aria-label={t('a11y.closeDialog')} className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={clsx(
          'relative flex max-h-[92dvh] w-full flex-col bg-card text-fg shadow-float outline-none',
          side === 'bottom' && 'max-w-2xl rounded-t-3xl safe-bottom',
          side === 'center' && 'mx-4 max-w-lg rounded-3xl',
          side === 'right' && 'h-full max-w-md',
          className,
        )}
      >
        {!hideHeader && (
          <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
            <h2 className="text-lg font-semibold">{title}</h2>
            <IconButton label={t('common.actions.close')} variant="ghost" size="sm" onClick={onClose}>
              <X className="size-5" aria-hidden />
            </IconButton>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- Toast */

interface ToastItem {
  id: number;
  message: string;
  tone: Tone;
}
const ToastCtx = createContext<(message: string, tone?: Tone) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((message: string, tone: Tone = 'neutral') => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, message, tone }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4">
        {items.map((x) => (
          <div key={x.id} className={clsx('pointer-events-auto flex items-center gap-2 rounded-xl border px-4 py-2 text-sm shadow-float', toneClass[x.tone], 'bg-card')}>
            {x.tone === 'success' && <Check className="size-4" aria-hidden />}
            {x.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}

/* ------------------------------------------------------------- Disclosure */

export function Disclosure({ summary, children, defaultOpen }: { summary: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <div className="border-b border-line last:border-b-0">
      <button type="button" className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm font-medium text-fg" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {summary}
        <ChevronDown className={clsx('size-4 shrink-0 text-muted transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && <div className="pb-3 text-sm text-muted">{children}</div>}
    </div>
  );
}

/* --------------------------------------------------------------- Section */

export function Section({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('flex flex-col gap-2', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2 px-1">
          {title && <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function KeyValue({ rows, className }: { rows: { label: ReactNode; value: ReactNode }[]; className?: string }) {
  const visible = useMemo(() => rows.filter((r) => r.value !== null && r.value !== undefined && r.value !== ''), [rows]);
  return (
    <dl className={clsx('divide-y divide-line text-sm', className)}>
      {visible.map((r, i) => (
        <div key={i} className="flex items-start justify-between gap-4 py-2">
          <dt className="shrink-0 text-muted">{r.label}</dt>
          <dd className="text-right font-medium text-fg">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
