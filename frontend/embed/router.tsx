import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Locale } from '@/lib/map-package/types';
import type { AppRouter } from '@/lib/navigation/router';
import { usePreferences } from '@/lib/state/preferences';

export interface Location {
  locale: Locale;
  pathname: string;
  search: string;
}

const LOCALES: Locale[] = ['en', 'sq', 'de'];

/**
 * In-memory router for the standalone preview. The sandboxed preview frame does not allow
 * history navigation to other paths, so the location is kept in state and mirrored into the hash
 * as a plain view name (`#map`, `#home`, …) purely for orientation.
 */
function parseInitial(): Location {
  let locale: Locale = 'en';
  if (typeof navigator !== 'undefined') {
    const pref = usePreferences.getState().preferredLocale;
    const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
    locale = pref ?? (LOCALES.includes(nav as Locale) ? (nav as Locale) : 'en');
  }
  return { locale, pathname: '/', search: '' };
}

function viewName(pathname: string): string {
  if (pathname === '/') return 'landing';
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/app/map/')) return 'map';
  if (pathname.startsWith('/app/airports/')) return 'airport';
  const last = pathname.split('/').filter(Boolean).pop() ?? 'home';
  return last === 'app' ? 'home' : last;
}

export function useMemoryRouter(): { router: AppRouter; location: Location } {
  const [stack, setStack] = useState<Location[]>(() => [parseInitial()]);
  const location = stack[stack.length - 1];

  useEffect(() => {
    try {
      const name = viewName(location.pathname);
      if (window.location.hash !== `#${name}`) window.history.replaceState(null, '', `#${name}`);
    } catch {
      /* the preview sandbox may refuse history access */
    }
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  const split = (href: string) => {
    const [pathname, search = ''] = href.split('?');
    return { pathname: pathname || '/', search: search ? `?${search}` : '' };
  };
  const push = useCallback((href: string) => setStack((s) => [...s, { ...s[s.length - 1], ...split(href) }].slice(-50)), []);
  const replace = useCallback((href: string) => setStack((s) => [...s.slice(0, -1), { ...s[s.length - 1], ...split(href) }]), []);
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), []);
  const setLocale = useCallback((locale: Locale) => setStack((s) => s.map((l) => ({ ...l, locale }))), []);

  const router = useMemo<AppRouter>(
    () => ({
      locale: location.locale,
      pathname: location.pathname,
      search: new URLSearchParams(location.search),
      push,
      replace,
      back,
      setLocale,
      hrefFor: (href) => `#${viewName(split(href).pathname)}`,
    }),
    [location, push, replace, back, setLocale],
  );
  return { router, location };
}

export function Html({ locale, children }: { locale: Locale; children: ReactNode }) {
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return <>{children}</>;
}
