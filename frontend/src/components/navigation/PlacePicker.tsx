'use client';

import { Accessibility, MapPin } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { PlaceIcon } from '@/components/map/PlaceIcon';
import { Badge, Chip, EmptyState, ListItem, SearchInput, Sheet } from '@/components/ui';
import { formatMetres } from '@/lib/i18n/format';
import type { Locale, MapPackage } from '@/lib/map-package/types';
import { lt } from '@/lib/map-package/types';
import { analytics } from '@/lib/analytics';
import { GROUP_LABEL_KEY, PLACE_GROUPS, collectPlaces, placeGroup, searchPlaces, type Place, type PlaceGroup } from '@/lib/places';

export interface PlacePickerProps {
  open: boolean;
  onClose: () => void;
  onPick: (place: Place) => void;
  pkg: MapPackage;
  locale: Locale;
  title: string;
  hint?: string;
  /** Walking distances from the current start (metres by node id) to sort by and flag reachability. */
  distances?: Map<string, number> | null;
  excludeNodeId?: string | null;
  /** Only show selectable navigation targets (gates, facilities, landmarks) by default. */
  includeInfrastructure?: boolean;
}


export function PlacePicker({ open, onClose, onPick, pkg, locale, title, hint, distances, excludeNodeId, includeInfrastructure = true }: PlacePickerProps) {
  const t = useTranslations();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<PlaceGroup>('all');
  const [terminal, setTerminal] = useState<string>('all');
  const [accessibleOnly, setAccessibleOnly] = useState(false);
  const [nearest, setNearest] = useState(false);

  const categoryLabel = (c: string) => (t.has(`facilities.categories.${c}`) ? t(`facilities.categories.${c}`) : c);

  const results = useMemo(() => {
    let list = collectPlaces(pkg).filter((p) => includeInfrastructure || p.kind === 'gate' || p.kind === 'facility' || p.kind === 'landmark' || p.kind === 'entrance');
    if (excludeNodeId) list = list.filter((p) => p.nodeId !== excludeNodeId);
    if (terminal !== 'all') list = list.filter((p) => p.terminalId === terminal);
    if (group !== 'all') list = list.filter((p) => placeGroup(p) === group);
    if (accessibleOnly) list = list.filter((p) => !p.facility || p.facility.accessibility.wheelchair === 'yes');
    list = searchPlaces(list, query, locale, categoryLabel);
    const order = (p: Place) => (p.kind === 'gate' ? 0 : p.kind === 'facility' ? 1 : 2);
    if (nearest && distances) {
      list = [...list].sort((a, b) => (distances.get(a.nodeId) ?? Infinity) - (distances.get(b.nodeId) ?? Infinity));
    } else {
      list = [...list].sort((a, b) => order(a) - order(b) || lt(a.name, locale).localeCompare(lt(b.name, locale), locale, { numeric: true }));
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkg, query, group, terminal, accessibleOnly, nearest, distances, excludeNodeId, locale, includeInfrastructure]);

  const gates = results.filter((p) => p.kind === 'gate');
  const facilities = results.filter((p) => p.kind === 'facility');
  const other = results.filter((p) => p.kind !== 'gate' && p.kind !== 'facility');
  const floorOf = (id: string) => pkg.floors.find((f) => f.id === id);
  const terminalOf = (id: string | null) => pkg.terminals.find((x) => x.id === id);

  const renderItem = (p: Place) => {
    const d = distances?.get(p.nodeId);
    const floor = floorOf(p.floorId);
    const term = terminalOf(p.terminalId);
    const unreachable = !!distances && d === undefined;
    return (
      <li key={p.key}>
        <ListItem
          leading={<PlaceIcon icon={p.icon} size={18} />}
          title={lt(p.name, locale)}
          subtitle={[term ? t('common.labels.terminalNamed', { code: term.code }) : null, floor ? t('common.labels.level', { level: floor.level }) : null, p.category ? categoryLabel(p.category) : null].filter(Boolean).join(' · ')}
          trailing={
            <>
              {unreachable ? (
                <Badge tone="warning">{t('facilities.reachability.notReachable').split('.')[0]}</Badge>
              ) : d !== undefined ? (
                <span className="text-xs text-muted">{formatMetres(t, d)}</span>
              ) : null}
              {p.facility?.accessibility.wheelchair === 'yes' && <Accessibility className="size-4" aria-label={t('facilities.details.wheelchairYes')} />}
            </>
          }
          onClick={() => {
            onPick(p);
            setQuery('');
          }}
          className={unreachable ? 'opacity-70' : ''}
        />
      </li>
    );
  };

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {hint && <p className="mb-3 text-sm text-muted">{hint}</p>}
      <SearchInput value={query} onChange={setQuery} placeholder={t('map.searchPlaceholder')} autoFocus />
      <div className="scrollbar-none -mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1">
        {PLACE_GROUPS.map((g) => (
          <Chip
            key={g}
            active={group === g}
            onClick={() => {
              setGroup(g);
              if (g !== 'all') analytics.category(g);
            }}
          >
            {t(GROUP_LABEL_KEY[g])}
          </Chip>
        ))}
      </div>
      <div className="scrollbar-none -mx-5 mt-2 flex gap-2 overflow-x-auto px-5 pb-2">
        <Chip active={terminal === 'all'} onClick={() => setTerminal('all')}>
          {t('map.search.allTerminals')}
        </Chip>
        {pkg.terminals.map((term) => (
          <Chip key={term.id} active={terminal === term.id} onClick={() => setTerminal(term.id)}>
            {t('common.labels.terminalNamed', { code: term.code })}
          </Chip>
        ))}
        {distances && (
          <Chip active={nearest} onClick={() => setNearest((v) => !v)} icon={<MapPin className="size-4" aria-hidden />}>
            {t('map.search.filters.nearest')}
          </Chip>
        )}
        <Chip active={accessibleOnly} onClick={() => setAccessibleOnly((v) => !v)} icon={<Accessibility className="size-4" aria-hidden />}>
          {t('map.search.filters.accessible')}
        </Chip>
      </div>
      {results.length === 0 ? (
        <EmptyState title={t('map.search.noResults', { query })} className="mt-4" />
      ) : (
        <div className="mt-2 flex flex-col gap-4">
          {gates.length > 0 && (
            <section>
              <h3 className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{t('map.search.gates')}</h3>
              <ul>{gates.map(renderItem)}</ul>
            </section>
          )}
          {facilities.length > 0 && (
            <section>
              <h3 className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{t('map.search.facilities')}</h3>
              <ul>{facilities.map(renderItem)}</ul>
            </section>
          )}
          {other.length > 0 && (
            <section>
              <h3 className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{t('map.search.landmarks')}</h3>
              <ul>{other.map(renderItem)}</ul>
            </section>
          )}
        </div>
      )}
    </Sheet>
  );
}
