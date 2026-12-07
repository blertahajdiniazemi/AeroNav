'use client';

import clsx from 'clsx';
import { useTranslations } from 'use-intl';
import { Spinner } from '@/components/ui';
import { useAirportMap, type AirportMapApi, type AirportMapOptions } from './useAirportMap';

export interface AirportMapProps extends AirportMapOptions {
  className?: string;
  onApi?: (api: AirportMapApi) => void;
}

/** The interactive indoor map. Rendering happens entirely in the browser; data comes from the map package. */
export function AirportMap({ className, onApi, ...options }: AirportMapProps) {
  const t = useTranslations();
  const { containerRef, api, ready } = useAirportMap(options);
  if (onApi) onApi(api);
  return (
    <div className={clsx('h-full w-full overflow-hidden bg-bg', className?.includes('absolute') ? '' : 'relative', className)}>
      {/* Inline positioning: maplibre-gl.css sets `.maplibregl-map { position: relative }` after the utility layer. */}
      <div ref={containerRef} role="region" aria-label={t('a11y.mapRegion')} className="h-full w-full" style={{ position: 'absolute', inset: 0 }} />
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-bg/80">
          <Spinner label={t('map.loadingMap')} />
        </div>
      )}
    </div>
  );
}
