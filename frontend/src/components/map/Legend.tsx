'use client';

import { useTranslations } from 'use-intl';
import type { ZoneKind } from '@/lib/map-package/types';
import { BASE, zoneColors, type MapTheme } from './palette';

const ZONES: ZoneKind[] = ['landside', 'airside', 'airside_international', 'arrivals', 'arrivals_international', 'restricted'];

export function Legend({ theme, colorBlind }: { theme: MapTheme; colorBlind: boolean }) {
  const t = useTranslations();
  const zc = zoneColors(theme, colorBlind);
  const base = BASE[theme];
  return (
    <ul className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
      {ZONES.map((z) => (
        <li key={z} className="flex items-center gap-2">
          <span className="size-4 shrink-0 rounded border" style={{ background: zc[z].fill, borderColor: zc[z].line }} aria-hidden />
          <span>{t(`map.legend.${z}`)}</span>
        </li>
      ))}
      <li className="flex items-center gap-2">
        <span className="size-4 shrink-0 rounded border" style={{ background: base.corridor, borderColor: base.roomLine }} aria-hidden />
        <span>{t('map.legend.corridor')}</span>
      </li>
      <li className="flex items-center gap-2">
        <span className="size-4 shrink-0 rounded border" style={{ background: base.room, borderColor: base.roomLine }} aria-hidden />
        <span>{t('map.legend.room')}</span>
      </li>
      <li className="flex items-center gap-2">
        <span className="size-4 shrink-0 rounded border" style={{ background: base.checkpointArea, borderColor: base.roomLine }} aria-hidden />
        <span>{t('map.legend.checkpoint')}</span>
      </li>
      <li className="flex items-center gap-2">
        <span className="h-1 w-4 shrink-0 rounded" style={{ background: base.wall }} aria-hidden />
        <span>{t('map.legend.wall')}</span>
      </li>
      <li className="flex items-center gap-2">
        <span className="h-1.5 w-4 shrink-0 rounded-full" style={{ background: base.route }} aria-hidden />
        <span>{t('map.legend.route')}</span>
      </li>
      <li className="flex items-center gap-2">
        <span className="size-3 shrink-0 rounded-full border-2 border-white bg-brand shadow" aria-hidden />
        <span>{t('map.legend.start')}</span>
      </li>
      <li className="flex items-center gap-2">
        <span className="size-3 shrink-0 rounded-full border-2 border-white bg-danger shadow" aria-hidden />
        <span>{t('map.legend.destination')}</span>
      </li>
    </ul>
  );
}
