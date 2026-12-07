'use client';

import { Bell, Languages, MapPin, Navigation, Plane } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { CoverageBadge } from '@/components/layout/Badges';
import { LOCALES } from '@/components/layout/LanguageSwitcher';
import { Logo } from '@/components/layout/Logo';
import { Button, ListItem, SearchInput } from '@/components/ui';
import { useAirports } from '@/lib/data/context';
import { searchAirports } from '@/lib/data/search';
import type { Locale } from '@/lib/map-package/types';
import { useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { usePreferences } from '@/lib/state/preferences';

const TOTAL = 5;

export function OnboardingScreen() {
  const t = useTranslations();
  const router = useAppRouter();
  const prefs = usePreferences();
  const [step, setStep] = useState(0);
  const [query, setQuery] = useState('');
  const { data: airports } = useAirports();
  const results = useMemo(() => (airports ? searchAirports(airports, query, 6) : []), [airports, query]);

  const finish = (href = routes.home()) => {
    prefs.set('onboardingDone', true);
    router.replace(href);
  };

  const Icon = [Languages, Navigation, Plane, Bell, MapPin][step];
  const titles = ['onboarding.language.title', 'onboarding.navigation.title', 'onboarding.flights.title', 'onboarding.permissions.title', 'onboarding.start.title'];
  const texts = ['onboarding.language.text', 'onboarding.navigation.text', 'onboarding.flights.text', 'onboarding.permissions.text', 'onboarding.start.text'];

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-fg">
      <header className="safe-top flex items-center justify-between px-5 pt-5">
        <Logo />
        <button type="button" className="text-sm font-medium text-muted hover:text-fg" onClick={() => finish()}>
          {t('common.actions.skip')}
        </button>
      </header>
      <main id="main" className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-5 py-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('onboarding.progress', { current: step + 1, total: TOTAL })}</p>
        <div className="flex gap-1" aria-hidden>
          {Array.from({ length: TOTAL }).map((_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-brand' : 'bg-line'}`} />
          ))}
        </div>
        <span className="flex size-14 items-center justify-center rounded-2xl bg-brand/10 text-brand-ink">
          <Icon className="size-7" aria-hidden />
        </span>
        <h1 className="text-3xl font-bold tracking-tight">{t(titles[step])}</h1>
        <p className="text-muted">{t(texts[step])}</p>

        {step === 0 && (
          <div role="radiogroup" aria-label={t('a11y.languageSelector')} className="flex flex-col gap-2">
            {LOCALES.map((l: Locale) => (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={router.locale === l}
                lang={l}
                onClick={() => {
                  prefs.set('preferredLocale', l);
                  router.setLocale(l);
                }}
                className={`flex h-12 items-center justify-between rounded-xl border px-4 text-left font-medium ${router.locale === l ? 'border-brand bg-brand/10 text-brand-ink' : 'border-line bg-card'}`}
              >
                {t(`common.languages.${l}`)}
                <span className="text-xs uppercase text-muted">{l}</span>
              </button>
            ))}
          </div>
        )}
        {step === 3 && (
          <ul className="flex flex-col gap-2 text-sm">
            <li className="flex gap-2 rounded-xl border border-line bg-card p-3">
              <MapPin className="size-5 shrink-0 text-muted" aria-hidden /> {t('onboarding.permissions.location')}
            </li>
            <li className="flex gap-2 rounded-xl border border-line bg-card p-3">
              <Bell className="size-5 shrink-0 text-muted" aria-hidden /> {t('onboarding.permissions.notifications')}
            </li>
          </ul>
        )}
        {step === 4 && (
          <div className="flex flex-col gap-2">
            <SearchInput value={query} onChange={setQuery} placeholder={t('onboarding.start.searchPlaceholder')} />
            <ul className="flex flex-col">
              {results.map((a) => (
                <li key={a.id}>
                  <ListItem title={a.name} subtitle={`${a.city}, ${a.country} · ${a.iata}`} trailing={<CoverageBadge status={a.mappingStatus} short />} onClick={() => finish(routes.airport(a.iata))} />
                </li>
              ))}
            </ul>
            <Button variant="outline" disabled title={t('home.scanComingSoon')}>
              {t('onboarding.start.scan')} · {t('common.labels.comingSoon')}
            </Button>
          </div>
        )}

        <div className="mt-2 flex items-center gap-2">
          {step > 0 && (
            <Button variant="outline" onClick={() => setStep((s) => s - 1)}>
              {t('common.actions.back')}
            </Button>
          )}
          {step < TOTAL - 1 ? (
            <Button block onClick={() => setStep((s) => s + 1)}>
              {step === 3 ? t('onboarding.permissions.notNow') : t('common.actions.next')}
            </Button>
          ) : (
            <Button block onClick={() => finish()}>
              {t('onboarding.finish')}
            </Button>
          )}
        </div>
      </main>
    </div>
  );
}
