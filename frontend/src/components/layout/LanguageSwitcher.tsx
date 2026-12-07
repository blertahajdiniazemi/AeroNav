'use client';

import clsx from 'clsx';
import { Globe } from 'lucide-react';
import { useTranslations } from 'use-intl';
import type { Locale } from '@/lib/map-package/types';
import { useAppRouter } from '@/lib/navigation/router';
import { usePreferences } from '@/lib/state/preferences';

export const LOCALES: Locale[] = ['en', 'sq', 'de'];

/**
 * Switches the interface language. The active route, start, destination and map state live in
 * stores outside the component tree, so switching never interrupts navigation.
 */
export function LanguageSwitcher({ variant = 'select', className }: { variant?: 'select' | 'chips'; className?: string }) {
  const t = useTranslations();
  const router = useAppRouter();
  const setPref = usePreferences((s) => s.set);
  const change = (l: Locale) => {
    setPref('preferredLocale', l);
    router.setLocale(l);
  };
  if (variant === 'chips') {
    return (
      <div role="radiogroup" aria-label={t('a11y.languageSelector')} className={clsx('flex gap-1 rounded-full bg-card-2 p-1', className)}>
        {LOCALES.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={router.locale === l}
            lang={l}
            onClick={() => change(l)}
            className={clsx('h-8 rounded-full px-3 text-xs font-semibold uppercase transition', router.locale === l ? 'bg-card text-fg shadow-sm' : 'text-muted hover:text-fg')}
          >
            {l}
          </button>
        ))}
      </div>
    );
  }
  return (
    <label className={clsx('relative inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-card pl-2 pr-1 text-sm', className)}>
      <Globe className="size-4 text-muted" aria-hidden />
      <span className="sr-only">{t('a11y.languageSelector')}</span>
      <select value={router.locale} onChange={(e) => change(e.target.value as Locale)} className="h-full bg-transparent pr-1 font-medium text-fg outline-none" aria-label={t('common.selectLanguage')}>
        {LOCALES.map((l) => (
          <option key={l} value={l} lang={l}>
            {t(`common.languages.${l}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
