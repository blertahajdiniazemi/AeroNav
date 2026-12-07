'use client';

import { Suspense, useEffect, useMemo, type ReactNode } from 'react';
import { useLocale } from 'use-intl';
import { usePathname, useRouter } from '@/i18n/navigation';
import { useSearchParams } from 'next/navigation';
import { NEXT_MAP_ASSETS } from '@/components/map/assets';
import { configureAdminApi } from '@/lib/admin/context';
import { createApiProvider } from '@/lib/data/api-provider';
import { staticProvider } from '@/lib/data/static-provider';
import type { Locale } from '@/lib/map-package/types';
import type { AppRouter } from '@/lib/navigation/router';
import { AppProviders } from './AppRoot';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? '';
configureAdminApi(API_BASE);

function NextRouterBridge({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const locale = useLocale() as Locale;
  const search = searchParams.toString();

  const appRouter = useMemo<AppRouter>(
    () => ({
      locale,
      pathname,
      search: new URLSearchParams(search),
      push: (href) => router.push(href),
      replace: (href) => router.replace(href, { scroll: false }),
      back: () => router.back(),
      // Soft navigation to the same screen under another prefix: stores and map state are untouched.
      setLocale: (next) => router.replace(`${pathname}${search ? `?${search}` : ''}`, { locale: next, scroll: false }),
      hrefFor: (href, l = locale) => `/${l}${href === '/' ? '' : href}` || '/',
    }),
    [locale, pathname, search, router],
  );

  const dataProvider = useMemo(() => (API_BASE ? createApiProvider(API_BASE) : staticProvider), []);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }, []);

  return (
    <AppProviders router={appRouter} dataProvider={dataProvider} mapAssets={NEXT_MAP_ASSETS}>
      {children}
    </AppProviders>
  );
}

export function NextAppProviders({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <NextRouterBridge>{children}</NextRouterBridge>
    </Suspense>
  );
}
