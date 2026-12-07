'use client';

import clsx from 'clsx';
import { Compass, Layers, Locate, Minus, Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { IconButton } from '@/components/ui';
import type { AirportMapApi } from './useAirportMap';

export function MapControls({ api, onLayers, layersOpen, className, onRecenter }: { api: AirportMapApi | null; onLayers?: () => void; layersOpen?: boolean; className?: string; onRecenter?: () => void }) {
  const t = useTranslations();
  return (
    <div className={clsx('flex flex-col gap-2', className)}>
      <div className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-float">
        <IconButton label={t('map.controls.zoomIn')} variant="ghost" className="rounded-none" onClick={() => api?.zoomIn()}>
          <Plus className="size-5" aria-hidden />
        </IconButton>
        <div className="mx-2 border-t border-line" />
        <IconButton label={t('map.controls.zoomOut')} variant="ghost" className="rounded-none" onClick={() => api?.zoomOut()}>
          <Minus className="size-5" aria-hidden />
        </IconButton>
      </div>
      <IconButton label={t('map.controls.resetBearing')} onClick={() => api?.resetBearing()}>
        <Compass className="size-5" aria-hidden />
      </IconButton>
      <IconButton label={t('map.controls.recenter')} onClick={() => (onRecenter ? onRecenter() : api?.fitAll())}>
        <Locate className="size-5" aria-hidden />
      </IconButton>
      {onLayers && (
        <IconButton label={t('map.controls.layers')} onClick={onLayers} active={layersOpen} aria-expanded={layersOpen}>
          <Layers className="size-5" aria-hidden />
        </IconButton>
      )}
    </div>
  );
}
