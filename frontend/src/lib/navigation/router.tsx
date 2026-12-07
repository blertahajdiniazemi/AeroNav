'use client';

import { createContext, useContext, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import type { Locale } from '@/lib/map-package/types';

/**
 * Framework-agnostic navigation contract. The Next.js app and the standalone embed each provide an
 * implementation, so every screen and component below this layer stays portable (web, kiosk,
 * future React Native shell).
 */
export interface AppRouter {
  locale: Locale;
  /** Locale-less pathname, e.g. `/app/map/DMO`. */
  pathname: string;
  search: URLSearchParams;
  push(href: string): void;
  replace(href: string): void;
  back(): void;
  /** Switch language without changing the current screen or any in-memory state. */
  setLocale(locale: Locale): void;
  /** Full href usable in an anchor (with locale prefix / hash as the implementation requires). */
  hrefFor(href: string, locale?: Locale): string;
}

const RouterContext = createContext<AppRouter | null>(null);

export function AppRouterProvider({ router, children }: { router: AppRouter; children: ReactNode }) {
  return <RouterContext.Provider value={router}>{children}</RouterContext.Provider>;
}

export function useAppRouter(): AppRouter {
  const r = useContext(RouterContext);
  if (!r) throw new Error('AppRouterProvider is missing');
  return r;
}

export interface AppLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  href: string;
  replace?: boolean;
  children: ReactNode;
}

export function AppLink({ href, replace, children, onClick, ...rest }: AppLinkProps) {
  const router = useAppRouter();
  const external = /^(https?:|mailto:|tel:)/.test(href);
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (external || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (replace) router.replace(href);
    else router.push(href);
  };
  return (
    <a href={external ? href : router.hrefFor(href)} onClick={handle} {...(external ? { target: '_blank', rel: 'noreferrer noopener' } : {})} {...rest}>
      {children}
    </a>
  );
}
