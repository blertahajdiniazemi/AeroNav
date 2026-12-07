'use client';

import clsx from 'clsx';
import { Heart, Home, Map, Plane, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { useSession } from '@/lib/state/session';
import { OfflineBanner } from './Badges';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Logo } from './Logo';

interface Tab {
  key: 'home' | 'map' | 'flights' | 'favorites' | 'settings';
  href: string;
  icon: typeof Home;
  active: (pathname: string) => boolean;
}

export function AppShell({ children, title, back, actions, fullBleed, className }: { children: ReactNode; title?: ReactNode; back?: string; actions?: ReactNode; fullBleed?: boolean; className?: string }) {
  const t = useTranslations();
  const router = useAppRouter();
  const iata = useSession((s) => s.iata);
  const tabs: Tab[] = [
    { key: 'home', href: routes.home(), icon: Home, active: (p) => p === '/app' || p === '/app/' },
    { key: 'map', href: iata ? routes.map(iata) : routes.airports(), icon: Map, active: (p) => p.startsWith('/app/map') || p.startsWith('/app/airports') },
    { key: 'flights', href: routes.flights(), icon: Plane, active: (p) => p.startsWith('/app/flights') },
    { key: 'favorites', href: routes.favorites(), icon: Heart, active: (p) => p.startsWith('/app/favorites') },
    { key: 'settings', href: routes.settings(), icon: Settings, active: (p) => p.startsWith('/app/settings') },
  ];
  return (
    <div className="flex min-h-dvh bg-bg text-fg">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[100] focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">
        {t('nav.skipToContent')}
      </a>
      {/* Desktop sidebar */}
      <nav aria-label={t('a11y.mainNavigation')} className="hidden w-64 shrink-0 flex-col border-r border-line bg-card px-4 py-5 md:flex">
        <AppLink href={routes.landing()} className="mb-6 inline-flex" aria-label={t('nav.landing')}>
          <Logo />
        </AppLink>
        <ul className="flex flex-col gap-1">
          {tabs.map((tab) => {
            const active = tab.active(router.pathname);
            return (
              <li key={tab.key}>
                <AppLink href={tab.href} aria-current={active ? 'page' : undefined} className={clsx('flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition', active ? 'bg-brand/10 text-brand-ink' : 'text-muted hover:bg-card-2 hover:text-fg')}>
                  <tab.icon className="size-5" aria-hidden />
                  {t(`nav.tabs.${tab.key}`)}
                </AppLink>
              </li>
            );
          })}
        </ul>
        <div className="mt-auto flex flex-col gap-3 pt-6">
          <LanguageSwitcher />
          <div className="flex flex-col gap-1 text-xs text-muted">
            <AppLink href={routes.help()} className="hover:text-fg">
              {t('nav.help')}
            </AppLink>
            <AppLink href={routes.admin.root()} className="hover:text-fg">
              {t('nav.admin')}
            </AppLink>
          </div>
        </div>
      </nav>

      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        <header className="safe-top sticky top-0 z-30 border-b border-line glass">
          <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-2 px-3 md:px-6">
            {back ? (
              <AppLink href={back} className="tap -ml-2 flex items-center justify-center rounded-xl text-fg hover:bg-card-2" aria-label={t('common.actions.back')}>
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </AppLink>
            ) : (
              <AppLink href={routes.landing()} className="md:hidden" aria-label={t('nav.landing')}>
                <Logo size={28} withText={false} />
              </AppLink>
            )}
            <h1 className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h1>
            <div className="flex items-center gap-2">
              {actions}
              <LanguageSwitcher variant="chips" className="md:hidden" />
            </div>
          </div>
          <OfflineBanner />
        </header>
        <main id="main" className={clsx('flex-1', fullBleed ? '' : 'mx-auto w-full max-w-5xl px-3 py-4 pb-24 md:px-6 md:pb-8', className)}>
          {children}
        </main>
        {/* Mobile tab bar */}
        <nav aria-label={t('a11y.mainNavigation')} className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line glass md:hidden">
          <ul className="grid grid-cols-5">
            {tabs.map((tab) => {
              const active = tab.active(router.pathname);
              return (
                <li key={tab.key}>
                  <AppLink href={tab.href} aria-current={active ? 'page' : undefined} className={clsx('flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium', active ? 'text-brand-ink' : 'text-muted')}>
                    <tab.icon className="size-5" aria-hidden />
                    {t(`nav.tabs.${tab.key}`)}
                  </AppLink>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}
