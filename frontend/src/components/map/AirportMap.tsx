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
  const { containerRef, api, ready, initError } = useAirportMap(options);
  if (onApi) onApi(api);
  return (
    <div className={clsx('h-full w-full overflow-hidden bg-bg', className?.includes('absolute') ? '' : 'relative', className)}>
      {/* Inline positioning: maplibre-gl.css sets `.maplibregl-map { position: relative }` after the utility layer. */}
      <div ref={containerRef} role="region" aria-label={t('a11y.mapRegion')} className="h-full w-full" style={{ position: 'absolute', inset: 0 }} />
      {initError ? (
        <div role="alert" className="absolute inset-0 flex items-center justify-center bg-bg/90 p-6">
          <div className="max-w-md rounded-2xl border border-border bg-card p-5 text-center shadow-sm">
            <p className="font-semibold">{initError === 'webgl' ? t('map.webglUnavailableTitle') : t('errors.mapUnavailable')}</p>
            <p className="mt-2 text-sm text-muted">{initError === 'webgl' ? t('map.webglUnavailable') : t('errors.mapUnavailableHint')}</p>
          </div>
        </div>
      ) : (
        !ready && (
          <div className="absolute inset-0 flex items-center justify-center bg-bg/80">
            <Spinner label={t('map.loadingMap')} />
          </div>
        )
      )}
    </div>
  );
}
