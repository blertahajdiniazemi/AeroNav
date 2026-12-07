'use client';

import { ArrowRight, Download, Heart, History, Luggage, Map as MapIcon, Plane, QrCode, Search, Sofa, Train, Utensils } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { AppShell } from '@/components/layout/AppShell';
import { CoverageBadge, FictionalBadge } from '@/components/layout/Badges';
import { Badge, Button, Card, EmptyState, ListItem, SearchInput, Section, useToast } from '@/components/ui';
import { useAirports } from '@/lib/data/context';
import { offlineStore, type StoredPackageMeta } from '@/lib/data/offline-store';
import { useSearchCounter } from '@/lib/analytics';
import { searchAirports } from '@/lib/data/search';
import { greetingKey } from '@/lib/i18n/format';
import type { AirportRecord } from '@/lib/map-package/types';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { useFavorites } from '@/lib/state/favorites';
import { usePreferences } from '@/lib/state/preferences';
import { useSession } from '@/lib/state/session';

export function HomeScreen() {
  const t = useTranslations();
  const router = useAppRouter();
  const toast = useToast();
  const { data: airports } = useAirports();
  const recent = usePreferences((s) => s.recentAirports);
  const saved = useFavorites((s) => s.airports);
  const sessionIata = useSession((s) => s.iata);
  const followedFlight = useSession((s) => s.followedFlight);
  const [query, setQuery] = useState('');
  useSearchCounter(query);
  const [downloads, setDownloads] = useState<StoredPackageMeta[]>([]);
  useEffect(() => {
    offlineStore.list().then(setDownloads);
  }, []);

  const byIata = useMemo(() => new Map((airports ?? []).map((a) => [a.iata, a])), [airports]);
  const results = useMemo(() => (airports && query.trim() ? searchAirports(airports, query, 8) : []), [airports, query]);
  const demo = airports?.find((a) => a.fictional);
  const current = sessionIata ? byIata.get(sessionIata) : undefined;
  const greeting = t(`home.welcome.${greetingKey()}`);

  const shortcuts = [
    { key: 'gates', icon: Plane },
    { key: 'toilets', icon: Search },
    { key: 'restaurants', icon: Utensils },
    { key: 'lounges', icon: Sofa },
    { key: 'baggage', icon: Luggage },
    { key: 'transport', icon: Train },
  ] as const;

  return (
    <AppShell title={t('common.appName')}>
      <div className="flex flex-col gap-6">
        <div>
          <p className="text-sm text-muted">{greeting}</p>
          <h2 className="text-2xl font-bold tracking-tight">{t('home.subtitle')}</h2>
        </div>
        <div className="flex flex-col gap-2">
          <SearchInput value={query} onChange={setQuery} placeholder={t('home.searchPlaceholder')} aria-label={t('home.searchPlaceholder')} />
          {results.length > 0 && (
            <Card className="overflow-hidden p-1">
              <ul>
                {results.map((a) => (
                  <li key={a.id}>
                    <AirportItem a={a} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {query.trim() && results.length === 0 && <p className="px-1 text-sm text-muted">{t('airports.noResults', { query })}</p>}
          <Button variant="outline" icon={<QrCode className="size-4" aria-hidden />} onClick={() => toast(t('home.scanComingSoon'))}>
            {t('home.scanBoardingPass')}
          </Button>
        </div>

        {current && (
          <Section title={t('home.sections.currentAirport')}>
            <Card className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate font-semibold">{current.name}</h3>
                    {current.fictional && <FictionalBadge />}
                  </div>
                  <p className="text-sm text-muted">
                    {current.city}, {current.country} · {current.iata}
                  </p>
                </div>
                <CoverageBadge status={current.mappingStatus} short />
              </div>
              <div className="mt-3 flex gap-2">
                <Button icon={<MapIcon className="size-4" aria-hidden />} onClick={() => router.push(routes.map(current.iata))} disabled={!current.navigationAvailable}>
                  {t('common.actions.openMap')}
                </Button>
                <Button variant="outline" onClick={() => router.push(routes.airport(current.iata))}>
                  {t('landing.coverage.viewAirport')}
                </Button>
              </div>
              {current.navigationAvailable && (
                <div className="scrollbar-none -mx-1 mt-3 flex gap-2 overflow-x-auto px-1">
                  {shortcuts.map((s) => (
                    <AppLink key={s.key} href={routes.map(current.iata)} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line bg-card-2 px-3 text-xs font-medium hover:bg-line">
                      <s.icon className="size-4" aria-hidden /> {t(`home.shortcuts.${s.key}`)}
                    </AppLink>
                  ))}
                </div>
              )}
            </Card>
          </Section>
        )}

        <Section title={t('home.sections.upcomingFlight')}>
          {followedFlight ? (
            <Card className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">{followedFlight.flightNumber}</p>
                  <p className="text-sm text-muted">
                    {followedFlight.date} · {followedFlight.iata}
                  </p>
                </div>
                <Badge tone="warning">{t('common.labels.simulated')}</Badge>
              </div>
              <AppLink href={routes.flights()} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-brand-ink">
                {t('nav.tabs.flights')} <ArrowRight className="size-4" aria-hidden />
              </AppLink>
            </Card>
          ) : (
            <EmptyState icon={<Plane />} title={t('home.noFlight')} action={<Button variant="outline" size="sm" onClick={() => router.push(routes.flights())}>{t('flights.manualEntry')}</Button>} />
          )}
        </Section>

        {demo && (
          <Section title={t('home.sections.demo')}>
            <Card className="p-1">
              <AirportItem a={demo} />
            </Card>
          </Section>
        )}

        <Section title={t('home.sections.recent')}>
          {recent.length ? (
            <Card className="p-1">
              <ul>
                {recent.map((i) => byIata.get(i)).filter(Boolean).map((a) => (
                  <li key={a!.id}>
                    <AirportItem a={a!} icon={<History />} />
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            <p className="px-1 text-sm text-muted">{t('home.noRecent')}</p>
          )}
        </Section>

        <Section title={t('home.sections.saved')} action={<AppLink href={routes.favorites()} className="text-sm font-semibold text-brand-ink">{t('common.actions.viewAll')}</AppLink>}>
          {saved.length ? (
            <Card className="p-1">
              <ul>
                {saved.map((i) => byIata.get(i)).filter(Boolean).map((a) => (
                  <li key={a!.id}>
                    <AirportItem a={a!} icon={<Heart />} />
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            <p className="px-1 text-sm text-muted">{t('home.noSaved')}</p>
          )}
        </Section>

        <Section title={t('home.sections.downloaded')}>
          {downloads.length ? (
            <Card className="p-1">
              <ul>
                {downloads.map((d) => {
                  const a = byIata.get(d.iata);
                  return (
                    <li key={d.iata}>
                      <ListItem leading={<Download />} title={a?.name ?? d.name} subtitle={`${t('common.labels.version')} ${d.version}`} trailing={<Badge tone="success">{t('airports.detail.offlineReady')}</Badge>} onClick={() => router.push(routes.map(d.iata))} />
                    </li>
                  );
                })}
              </ul>
            </Card>
          ) : (
            <p className="px-1 text-sm text-muted">{t('home.noDownloads')}</p>
          )}
        </Section>

        <Section title={t('home.sections.nearby')}>
          <p className="px-1 text-sm text-muted">{t('home.nearbyNeedsLocation')}</p>
          <NearbyAirports airports={airports ?? []} />
        </Section>
      </div>
    </AppShell>
  );
}

function NearbyAirports({ airports }: { airports: AirportRecord[] }) {
  const t = useTranslations();
  const [state, setState] = useState<'idle' | 'loading' | 'denied' | 'ready'>('idle');
  const [nearby, setNearby] = useState<{ a: AirportRecord; km: number }[]>([]);
  const locate = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setState('denied');
      return;
    }
    setState('loading');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const here: [number, number] = [pos.coords.longitude, pos.coords.latitude];
        const R = 6371;
        const rows = airports
          .filter((a) => !a.fictional)
          .map((a) => {
            const dLat = ((a.coordinates[1] - here[1]) * Math.PI) / 180;
            const dLon = ((a.coordinates[0] - here[0]) * Math.PI) / 180;
            const h = Math.sin(dLat / 2) ** 2 + Math.cos((here[1] * Math.PI) / 180) * Math.cos((a.coordinates[1] * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
            return { a, km: 2 * R * Math.asin(Math.sqrt(h)) };
          })
          .sort((x, y) => x.km - y.km)
          .slice(0, 5);
        setNearby(rows);
        setState('ready');
      },
      () => setState('denied'),
      { timeout: 10000, maximumAge: 300000 },
    );
  };
  if (state === 'ready') {
    return (
      <Card className="p-1">
        <ul>
          {nearby.map(({ a, km }) => (
            <li key={a.id}>
              <AirportItem a={a} subtitleExtra={t('home.distanceAway', { distance: Math.round(km) })} />
            </li>
          ))}
        </ul>
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-2 px-1">
      {state === 'denied' && <p className="text-sm text-muted">{t('home.locationDenied')}</p>}
      <Button variant="outline" size="sm" loading={state === 'loading'} onClick={locate} className="w-fit">
        {t('home.enableLocation')}
      </Button>
    </div>
  );
}

export function AirportItem({ a, icon, subtitleExtra }: { a: AirportRecord; icon?: React.ReactNode; subtitleExtra?: string }) {
  const t = useTranslations();
  const router = useAppRouter();
  return (
    <ListItem
      leading={icon ?? <span className="text-xs font-bold">{a.iata}</span>}
      title={
        <span className="flex items-center gap-2">
          <span className="truncate">{a.name}</span>
          {a.fictional && <Badge tone="violet">{t('common.labels.fictional')}</Badge>}
        </span>
      }
      subtitle={[`${a.city}, ${a.country}`, a.iata, subtitleExtra].filter(Boolean).join(' · ')}
      trailing={<CoverageBadge status={a.mappingStatus} short />}
      onClick={() => router.push(routes.airport(a.iata))}
    />
  );
}
