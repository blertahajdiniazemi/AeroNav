'use client';

import { AlertTriangle, ArrowUpDown, Footprints, ShieldCheck, Timer } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Badge } from '@/components/ui';
import { formatMetres, formatMinutes } from '@/lib/i18n/format';
import type { Locale, MapPackage } from '@/lib/map-package/types';
import { lt } from '@/lib/map-package/types';
import type { RouteResult } from '@/lib/routing/types';

export function RouteSummary({ route, pkg, locale, compact }: { route: RouteResult; pkg: MapPackage; locale: Locale; compact?: boolean }) {
  const t = useTranslations();
  const hasSecurity = route.checkpoints.some((c) => c.type === 'security');
  const hasPassport = route.checkpoints.some((c) => c.type === 'passport');
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-x-5 gap-y-1">
        <div>
          <div className="text-xs text-muted">{t('map.panel.walkingTime')}</div>
          <div className="flex items-center gap-1.5 text-2xl font-bold leading-none">
            <Timer className="size-5 text-brand-ink" aria-hidden />
            {formatMinutes(t, route.durationS)}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted">{t('map.panel.walkingDistance')}</div>
          <div className="flex items-center gap-1.5 text-lg font-semibold leading-none">
            <Footprints className="size-4 text-muted" aria-hidden />
            {formatMetres(t, route.distanceM)}
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-sm text-muted">
          <ArrowUpDown className="size-4" aria-hidden />
          {t('map.panel.floorsNote', { count: route.floorChanges })}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {hasSecurity && (
          <Badge tone="warning" icon={<ShieldCheck className="size-3.5" aria-hidden />}>
            {t('route.summary.securityRequired')}
          </Badge>
        )}
        {hasPassport && (
          <Badge tone="violet" icon={<ShieldCheck className="size-3.5" aria-hidden />}>
            {t('route.summary.passportRequired')}
          </Badge>
        )}
        {route.oneWay && (
          <Badge tone="info" icon={<AlertTriangle className="size-3.5" aria-hidden />}>
            {t('route.summary.oneWay').split('(')[0].trim()}
          </Badge>
        )}
        <Badge tone="neutral">{t('map.panel.zonesNote', { zones: route.zones.map((z) => t(`map.zones.${z}`)).join(' → ') })}</Badge>
      </div>
      {!compact && route.checkpoints.length > 0 && (
        <p className="text-xs text-muted">
          {t('map.panel.passesThrough')}: {route.checkpoints.map((c) => lt(c.name, locale)).join(', ')}. {t('map.panel.checkpointNote')}
        </p>
      )}
      {!compact && <p className="text-xs text-muted">{t('map.panel.estimateNote')}</p>}
    </div>
  );
}
