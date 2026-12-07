'use client';

import { Heart, MapPin } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslations } from 'use-intl';
import { AppShell } from '@/components/layout/AppShell';
import { Card, EmptyState, ListItem, Section } from '@/components/ui';
import { useAirports } from '@/lib/data/context';
import { useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { useFavorites } from '@/lib/state/favorites';
import { AirportItem } from './HomeScreen';

export function FavoritesScreen() {
  const t = useTranslations();
  const router = useAppRouter();
  const { data: airports } = useAirports();
  const saved = useFavorites((s) => s.airports);
  const places = useFavorites((s) => s.places);
  const togglePlace = useFavorites((s) => s.togglePlace);
  const byIata = useMemo(() => new Map((airports ?? []).map((a) => [a.iata, a])), [airports]);
  const savedAirports = saved.map((i) => byIata.get(i)).filter(Boolean);

  return (
    <AppShell title={t('favorites.title')}>
      <div className="flex flex-col gap-6">
        <Section title={t('favorites.airports')}>
          {savedAirports.length ? (
            <Card className="p-1">
              <ul>
                {savedAirports.map((a) => (
                  <li key={a!.id}>
                    <AirportItem a={a!} icon={<Heart />} />
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            <EmptyState icon={<Heart />} title={t('favorites.emptyAirports')} />
          )}
        </Section>
        <Section title={t('favorites.places')}>
          {places.length ? (
            <Card className="p-1">
              <ul>
                {places.map((p) => (
                  <li key={`${p.iata}:${p.id}`}>
                    <ListItem
                      leading={<MapPin />}
                      title={p.label}
                      subtitle={`${byIata.get(p.iata)?.name ?? p.iata} · ${t(`facilities.categories.${p.kind === 'gate' ? 'gate' : p.kind === 'facility' ? 'all' : p.kind === 'vertical' ? 'elevator' : p.kind === 'checkpoint' ? 'security' : p.kind}`)}`}
                      trailing={
                        <button type="button" className="tap flex items-center justify-center text-danger" aria-label={t('common.actions.remove')} onClick={(e) => { e.stopPropagation(); togglePlace(p); }}>
                          <Heart className="size-5" fill="currentColor" aria-hidden />
                        </button>
                      }
                      onClick={() => router.push(routes.map(p.iata, { to: p.id }))}
                    />
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            <EmptyState icon={<MapPin />} title={t('favorites.emptyPlaces')} />
          )}
        </Section>
        <p className="px-1 text-xs text-muted">{t('favorites.savedLocally')}</p>
      </div>
    </AppShell>
  );
}
