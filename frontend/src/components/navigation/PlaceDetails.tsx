'use client';

import { Accessibility, Clock, Flag, Heart, Navigation, ShieldAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { PlaceIcon } from '@/components/map/PlaceIcon';
import { Badge, Button, KeyValue, Sheet } from '@/components/ui';
import { formatMetres, formatMinutes } from '@/lib/i18n/format';
import type { Locale, MapPackage } from '@/lib/map-package/types';
import { lt } from '@/lib/map-package/types';
import type { Place } from '@/lib/places';
import { useFavorites } from '@/lib/state/favorites';

export function PlaceDetails({
  place,
  pkg,
  locale,
  onClose,
  onSetStart,
  onSetDestination,
  distanceM,
  reachable,
  walkingSpeedMps,
}: {
  place: Place | null;
  pkg: MapPackage;
  locale: Locale;
  onClose: () => void;
  onSetStart: (p: Place) => void;
  onSetDestination: (p: Place) => void;
  distanceM?: number | null;
  reachable?: boolean | null;
  walkingSpeedMps: number;
}) {
  const t = useTranslations();
  const togglePlace = useFavorites((s) => s.togglePlace);
  const isSaved = useFavorites((s) => s.isPlaceSaved);
  if (!place) return null;
  const floor = pkg.floors.find((f) => f.id === place.floorId);
  const terminal = pkg.terminals.find((x) => x.id === place.terminalId);
  const f = place.facility;
  const saved = isSaved(pkg.airport.iata, place.key);
  const categoryKey = place.category ?? (place.kind === 'gate' ? 'gate' : place.icon);
  const category = t.has(`facilities.categories.${categoryKey}`) ? t(`facilities.categories.${categoryKey}`) : categoryKey;
  const wheelchair = f ? f.accessibility.wheelchair : pkg.nodes.find((n) => n.id === place.nodeId)?.accessible ? 'yes' : 'unknown';
  return (
    <Sheet open={!!place} onClose={onClose} hideHeader>
      <div className="flex items-start gap-3 pt-4">
        <PlaceIcon icon={place.icon} size={22} />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold leading-tight">{lt(place.name, locale)}</h2>
          <p className="text-sm text-muted">
            {[category, terminal ? t('common.labels.terminalNamed', { code: terminal.code }) : null, floor ? `${t('common.labels.level', { level: floor.level })} · ${lt(floor.name, locale)}` : null].filter(Boolean).join(' · ')}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Badge tone="neutral">{t(`map.zones.${place.zone}`)}</Badge>
            {f?.sponsored && <Badge tone="warning">{t('common.labels.sponsored')}</Badge>}
            {place.gate && place.gate.status === 'closed' && <Badge tone="danger">{t('common.labels.closed')}</Badge>}
            {wheelchair === 'yes' && (
              <Badge tone="success" icon={<Accessibility className="size-3.5" aria-hidden />}>
                {t('facilities.details.wheelchairYes')}
              </Badge>
            )}
            {wheelchair === 'no' && <Badge tone="danger">{t('facilities.details.wheelchairNo')}</Badge>}
            {wheelchair === 'unknown' && <Badge tone="neutral">{t('facilities.details.wheelchairUnknown')}</Badge>}
          </div>
        </div>
        <button type="button" className="tap flex items-center justify-center rounded-xl text-muted hover:text-danger" aria-pressed={saved} aria-label={saved ? t('common.actions.remove') : t('common.actions.save')} onClick={() => togglePlace({ iata: pkg.airport.iata, kind: place.kind, id: place.key, label: lt(place.name, 'en') })}>
          <Heart className="size-5" fill={saved ? 'currentColor' : 'none'} aria-hidden />
        </button>
      </div>

      {f?.description && <p className="mt-3 text-sm text-fg">{lt(f.description, locale)}</p>}
      {f?.sponsored && <p className="mt-1 text-xs text-muted">{t('facilities.details.sponsoredNote')}</p>}

      <KeyValue
        className="mt-3"
        rows={[
          { label: t('facilities.details.openingHours'), value: f ? f.openingHours?.text ?? t('facilities.details.hoursUnknown') : null },
          { label: t('facilities.details.contact'), value: f?.contact ?? null },
          { label: t('facilities.details.source'), value: f ? (pkg.version.sources.find((s) => s.id === f.source)?.name ?? f.source) : null },
          { label: t('facilities.details.lastVerified'), value: f ? (f.verifiedAt ? new Date(f.verifiedAt).toLocaleDateString(locale) : t('facilities.details.notVerified')) : null },
          {
            label: t('facilities.details.distance'),
            value:
              distanceM === undefined ? null : distanceM === null ? (
                <span className="inline-flex items-center gap-1 text-warning">
                  <ShieldAlert className="size-4" aria-hidden /> {t('facilities.reachability.notReachable')}
                </span>
              ) : (
                `${formatMetres(t, distanceM)} · ${formatMinutes(t, distanceM / walkingSpeedMps)}`
              ),
          },
        ]}
      />
      {reachable === false && distanceM === undefined && (
        <p className="mt-2 flex items-center gap-1 text-xs text-warning">
          <Clock className="size-4" aria-hidden /> {t('facilities.reachability.unknown')}
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="outline" icon={<Flag className="size-4" aria-hidden />} onClick={() => onSetStart(place)}>
          {t('map.panel.setAsStart')}
        </Button>
        <Button icon={<Navigation className="size-4" aria-hidden />} onClick={() => onSetDestination(place)}>
          {t('map.panel.setAsDestination')}
        </Button>
      </div>
    </Sheet>
  );
}
