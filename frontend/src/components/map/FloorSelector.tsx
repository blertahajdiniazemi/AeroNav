'use client';

import clsx from 'clsx';
import { useTranslations } from 'use-intl';
import type { Floor, Locale } from '@/lib/map-package/types';
import { lt } from '@/lib/map-package/types';

export function FloorSelector({
  floors,
  value,
  onChange,
  locale,
  marks,
  className,
}: {
  floors: Floor[];
  value: string | null;
  onChange: (floorId: string) => void;
  locale: Locale;
  /** Floors carrying the start (S), destination (D) or route (•). */
  marks?: Record<string, ('start' | 'destination' | 'route')[]>;
  className?: string;
}) {
  const t = useTranslations();
  const sorted = [...floors].sort((a, b) => b.ordinal - a.ordinal);
  return (
    <div role="radiogroup" aria-label={t('a11y.floorSelector')} className={clsx('flex flex-col gap-1 rounded-2xl bg-card p-1 shadow-float', className)}>
      {sorted.map((f) => {
        const active = f.id === value;
        const m = marks?.[f.id] ?? [];
        return (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${t('common.labels.level', { level: f.level })} – ${lt(f.name, locale)}`}
            title={lt(f.name, locale)}
            onClick={() => onChange(f.id)}
            className={clsx(
              'relative flex size-11 items-center justify-center rounded-xl text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-focus',
              active ? 'bg-brand text-brand-fg' : 'text-fg hover:bg-card-2',
            )}
          >
            {f.shortLabel}
            {m.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex gap-0.5">
                {m.includes('start') && <span className="size-2.5 rounded-full border border-white bg-brand" aria-hidden />}
                {m.includes('destination') && <span className="size-2.5 rounded-full border border-white bg-danger" aria-hidden />}
                {!m.includes('start') && !m.includes('destination') && m.includes('route') && <span className="size-2.5 rounded-full border border-white bg-sky" aria-hidden />}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
