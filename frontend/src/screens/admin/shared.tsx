'use client';

import clsx from 'clsx';
import { AlertTriangle } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Badge, Select, Spinner, useToast, type Tone } from '@/components/ui';
import { useAdminQuery } from '@/lib/admin/context';
import { AdminError } from '@/lib/admin/types';
import type { AirportRecord, Locale } from '@/lib/map-package/types';

/* ------------------------------------------------------------- errors */

export function errorMessage(t: (k: string) => string, e: unknown): string {
  if (e instanceof AdminError) {
    if (e.code === 'unauthorized') return t('errors.unauthorized');
    if (e.code === 'network') return t('errors.network');
    return e.message || t('errors.generic');
  }
  if (e instanceof Error && e.message) return e.message;
  return t('errors.generic');
}

/** Runs an async admin action with busy state and a toast on failure. */
export function useAction() {
  const t = useTranslations();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
      setBusy(true);
      try {
        const r = await fn();
        if (success) toast(success, 'success');
        return r;
      } catch (e) {
        toast(errorMessage(t, e), 'danger');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [t, toast],
  );
  return { run, busy };
}

export function ErrorNotice({ error }: { error: unknown }) {
  const t = useTranslations();
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      {errorMessage(t, error)}
    </div>
  );
}

export function Loading({ className }: { className?: string }) {
  const t = useTranslations();
  return (
    <div className={clsx('flex items-center justify-center py-10', className)}>
      <Spinner label={t('common.labels.loading')} />
    </div>
  );
}

/* --------------------------------------------------------------- data */

export function useAdminAirports() {
  return useAdminQuery('airports', (p) => p.listAirports());
}

export function AirportSelect({ value, onChange, airports, label, allowEmpty, className }: { value: string; onChange: (id: string) => void; airports: AirportRecord[] | null; label?: string; allowEmpty?: boolean; className?: string }) {
  const t = useTranslations();
  const options = (airports ?? []).map((a) => ({ value: a.id, label: `${a.iata} · ${a.name}${a.fictional ? ` (${t('common.labels.fictional')})` : ''}` }));
  return <Select label={label ?? t('admin.common.airport')} value={value} onChange={(e) => onChange(e.target.value)} options={allowEmpty ? [{ value: '', label: t('admin.common.selectAirport') }, ...options] : options} className={className} />;
}

/* ------------------------------------------------------------- format */

export function useFormatDate() {
  const locale = useLocale() as Locale;
  return useCallback(
    (iso: string | null | undefined, withTime = true) => {
      if (!iso) return '—';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      const dateOnly = !withTime || /^\d{4}-\d{2}-\d{2}$/.test(iso);
      return new Intl.DateTimeFormat(locale, dateOnly ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' }).format(d);
    },
    [locale],
  );
}

/* --------------------------------------------------------------- ui */

export function StatCard({ label, value, hint, tone = 'neutral', demo }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: Tone; demo?: boolean }) {
  const t = useTranslations();
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-line bg-card p-4">
      <div className="flex items-center justify-between gap-2 text-xs font-medium uppercase tracking-wide text-muted">
        <span>{label}</span>
        {demo && <Badge tone="warning">{t('common.labels.demo')}</Badge>}
      </div>
      <div className={clsx('text-2xl font-semibold tabular-nums', tone === 'danger' && 'text-danger', tone === 'warning' && 'text-amber-700 dark:text-amber-300', tone === 'success' && 'text-success')}>{value}</div>
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  );
}

export interface Column<T> {
  key: string;
  label: ReactNode;
  render: (row: T) => ReactNode;
  className?: string;
}

export function DataTable<T>({ columns, rows, rowKey, empty, dense, label }: { columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; empty?: ReactNode; dense?: boolean; label?: string }) {
  const t = useTranslations();
  if (rows.length === 0 && empty) return <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">{empty}</div>;
  return (
    // The wrapper scrolls horizontally on narrow screens, so keyboard users must be able to focus it (WCAG 2.1.1).
    <div role="region" aria-label={label ?? t('a11y.dataTable')} tabIndex={0} className="overflow-x-auto rounded-2xl border border-line bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-card-2 text-xs uppercase tracking-wide text-muted">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={clsx('px-3 py-2 font-medium', c.className)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} className="border-t border-line align-top">
              {columns.map((c) => (
                <td key={c.key} className={clsx('px-3', dense ? 'py-1.5' : 'py-2.5', c.className)}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const STATUS_TONE: Record<string, Tone> = {
  draft: 'info',
  published: 'success',
  rolled_back: 'warning',
  archived: 'neutral',
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  queued: 'info',
  in_review: 'warning',
  needs_info: 'violet',
  completed: 'success',
  failed: 'danger',
  open: 'success',
  closed: 'danger',
  active: 'success',
  prospect: 'info',
  inactive: 'neutral',
};

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold">{title}</h2>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-fg">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export const inputClass = 'h-11 w-full rounded-xl border border-line-strong bg-card px-3 text-sm text-fg outline-none focus:border-brand focus:ring-2 focus:ring-brand/30';
export const textareaClass = 'min-h-24 w-full rounded-xl border border-line-strong bg-card px-3 py-2 text-sm text-fg outline-none focus:border-brand focus:ring-2 focus:ring-brand/30';
