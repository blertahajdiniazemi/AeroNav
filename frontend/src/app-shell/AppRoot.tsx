'use client';

import { type ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { ThemeManager } from '@/components/layout/ThemeManager';
import { MapAssetsProvider, type MapAssets } from '@/components/map/assets';
import { ToastProvider } from '@/components/ui';
import { DataProviderProvider } from '@/lib/data/context';
import type { AirportDataProvider } from '@/lib/data/provider';
import type { Locale } from '@/lib/map-package/types';
import { AppRouterProvider, type AppRouter } from '@/lib/navigation/router';

/**
 * Framework-independent provider stack shared by the Next.js app and the standalone embed.
 * The Next.js app passes `NextIntlClientProvider` instead of the raw `use-intl` provider.
 */
export function AppProviders({
  router,
  dataProvider,
  mapAssets,
  children,
}: {
  router: AppRouter;
  dataProvider: AirportDataProvider;
  mapAssets: MapAssets;
  children: ReactNode;
}) {
  return (
    <AppRouterProvider router={router}>
      <DataProviderProvider provider={dataProvider}>
        <MapAssetsProvider assets={mapAssets}>
          <ToastProvider>
            <ThemeManager />
            {children}
          </ToastProvider>
        </MapAssetsProvider>
      </DataProviderProvider>
    </AppRouterProvider>
  );
}

export function EmbedIntl({ locale, messages, children }: { locale: Locale; messages: Record<string, unknown>; children: ReactNode }) {
  return (
    <IntlProvider locale={locale} messages={messages as never} timeZone="UTC" onError={(e) => console.warn(e.message)}>
      {children}
    </IntlProvider>
  );
}
