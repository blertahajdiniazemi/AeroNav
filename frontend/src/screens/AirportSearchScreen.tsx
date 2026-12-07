'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { AppShell } from '@/components/layout/AppShell';
import { Card, Chip, EmptyState, SearchInput, Spinner } from '@/components/ui';
import { useAirports } from '@/lib/data/context';
import { useSearchCounter } from '@/lib/analytics';
import { searchAirports } from '@/lib/data/search';
import type { MappingStatus } from '@/lib/map-package/types';
import { useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { AirportItem } from './HomeScreen';

export function AirportSearchScreen() {
  const t = useTranslations();
  const router = useAppRouter();
  const { data: airports, loading } = useAirports();
  const [query, setQuery] = useState(router.search.get('q') ?? '');
  useSearchCounter(query);
  const [filter, setFilter] = useState<'all' | 'navigation' | MappingStatus>('all');
  const results = useMemo(() => {
    if (!airports) return [];
    let list = searchAirports(airports, query, 200);
    if (filter === 'navigation') list = list.filter((a) => a.navigationAvailable);
    else if (filter !== 'all') list = list.filter((a) => a.mappingStatus === filter);
    return list;
  }, [airports, query, filter]);

  return (
    <AppShell title={t('airports.title')} back={routes.home()}>
      <div className="flex flex-col gap-3">
        <SearchInput value={query} onChange={setQuery} placeholder={t('home.searchPlaceholder')} autoFocus />
        <div className="scrollbar-none -mx-3 flex gap-2 overflow-x-auto px-3 pb-1">
          <Chip active={filter === 'all'} onClick={() => setFilter('all')}>
            {t('facilities.categories.all')}
          </Chip>
          <Chip active={filter === 'navigation'} onClick={() => setFilter('navigation')}>
            {t('airports.indoorNavigation')}
          </Chip>
          {(['fully_mapped_verified', 'partially_mapped', 'mapping_in_progress', 'basic_information'] as MappingStatus[]).map((s) => (
            <Chip key={s} active={filter === s} onClick={() => setFilter(s)}>
              {t(`coverage.${s}.label`)}
            </Chip>
          ))}
        </div>
        <p className="px-1 text-xs text-muted">{t('airports.results', { count: results.length })}</p>
        {loading && !airports ? (
          <Spinner />
        ) : results.length === 0 ? (
          <EmptyState title={t('airports.noResults', { query })} />
        ) : (
          <Card className="p-1">
            <ul>
              {results.map((a) => (
                <li key={a.id}>
                  <AirportItem a={a} />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
