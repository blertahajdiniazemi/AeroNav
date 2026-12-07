'use client';

import clsx from 'clsx';
import { ArrowLeft, BarChart3, Building2, Handshake, History, KeyRound, LayoutDashboard, LogOut, MessageSquare, PenTool, Plane, Scale, Search, ShieldCheck, Upload, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { Logo } from '@/components/layout/Logo';
import { Badge, Button } from '@/components/ui';
import { useAdmin } from '@/lib/admin/context';
import type { Role } from '@/lib/admin/types';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { ChangePasswordSheet } from './ChangePasswordSheet';

type NavKey = 'overview' | 'airports' | 'editor' | 'imports' | 'sources' | 'validation' | 'versions' | 'research' | 'community' | 'flights' | 'analytics' | 'partners' | 'users';

interface NavItem {
  key: NavKey;
  href: string;
  icon: typeof Users;
  match: (p: string) => boolean;
  roles?: Role[];
}

const NAV: NavItem[] = [
  { key: 'overview', href: routes.admin.root(), icon: LayoutDashboard, match: (p) => p === '/admin' },
  { key: 'airports', href: routes.admin.airports(), icon: Building2, match: (p) => p.startsWith('/admin/airports') },
  { key: 'editor', href: routes.admin.editor(), icon: PenTool, match: (p) => p.startsWith('/admin/editor') },
  { key: 'imports', href: routes.admin.imports(), icon: Upload, match: (p) => p.startsWith('/admin/imports') },
  { key: 'sources', href: routes.admin.sources(), icon: Scale, match: (p) => p.startsWith('/admin/sources') },
  { key: 'validation', href: routes.admin.validation(), icon: ShieldCheck, match: (p) => p.startsWith('/admin/validation') },
  { key: 'versions', href: routes.admin.versions(), icon: History, match: (p) => p.startsWith('/admin/versions') },
  { key: 'research', href: routes.admin.research(), icon: Search, match: (p) => p.startsWith('/admin/research') },
  { key: 'community', href: routes.admin.community(), icon: MessageSquare, match: (p) => p.startsWith('/admin/community') },
  { key: 'flights', href: routes.admin.flights(), icon: Plane, match: (p) => p.startsWith('/admin/flights') },
  { key: 'analytics', href: routes.admin.analytics(), icon: BarChart3, match: (p) => p.startsWith('/admin/analytics') },
  { key: 'partners', href: routes.admin.partners(), icon: Handshake, match: (p) => p.startsWith('/admin/partners') },
  { key: 'users', href: routes.admin.users(), icon: Users, match: (p) => p.startsWith('/admin/users'), roles: ['super_admin'] },
];

/** Layout for every administration screen: sidebar navigation, header with account and language, demo banner. */
export function AdminShell({ title, subtitle, actions, children, fullBleed, className }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; fullBleed?: boolean; className?: string }) {
  const t = useTranslations();
  const router = useAppRouter();
  const { provider, user, setUser } = useAdmin();
  const items = NAV.filter((n) => !n.roles || (user && n.roles.includes(user.role)));
  const [changingPassword, setChangingPassword] = useState(false);
  const logout = async () => {
    await provider.logout();
    setUser(null);
    router.replace(routes.admin.root());
  };

  return (
    <div className={clsx('flex bg-bg text-fg', fullBleed ? 'h-dvh overflow-hidden' : 'min-h-dvh')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[100] focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">
        {t('nav.skipToContent')}
      </a>
      <nav aria-label={t('a11y.mainNavigation')} className="hidden w-64 shrink-0 flex-col border-r border-line bg-card px-3 py-5 lg:flex">
        <AppLink href={routes.admin.root()} className="mb-1 inline-flex px-2" aria-label={t('admin.title')}>
          <Logo />
        </AppLink>
        <p className="mb-5 px-2 text-xs text-muted">{t('admin.subtitle')}</p>
        <ul className="flex flex-col gap-0.5">
          {items.map((item) => {
            const active = item.match(router.pathname);
            return (
              <li key={item.key}>
                <AppLink href={item.href} aria-current={active ? 'page' : undefined} className={clsx('flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition', active ? 'bg-brand/10 text-brand-ink' : 'text-muted hover:bg-card-2 hover:text-fg')}>
                  <item.icon className="size-4.5" aria-hidden />
                  {t(`admin.nav.${item.key}`)}
                </AppLink>
              </li>
            );
          })}
        </ul>
        <div className="mt-auto flex flex-col gap-3 pt-6">
          <LanguageSwitcher />
          <AppLink href={routes.home()} className="flex items-center gap-2 text-xs text-muted hover:text-fg">
            <ArrowLeft className="size-3.5" aria-hidden />
            {t('admin.nav.backToApp')}
          </AppLink>
        </div>
      </nav>

      <div className={clsx('flex min-w-0 flex-1 flex-col', fullBleed ? 'min-h-0' : 'min-h-dvh')}>
        <header className="safe-top sticky top-0 z-30 border-b border-line glass">
          <div className="flex h-14 items-center gap-3 px-3 md:px-6">
            <AppLink href={routes.admin.root()} className="lg:hidden" aria-label={t('admin.title')}>
              <Logo size={28} withText={false} />
            </AppLink>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-semibold leading-tight">{title ?? t('admin.title')}</h1>
              {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
            </div>
            <div className="flex items-center gap-2">
              {actions}
              <LanguageSwitcher variant="chips" className="lg:hidden" />
              {user && (
                <>
                  <span className="hidden items-center gap-2 text-xs text-muted md:flex" title={user.email}>
                    <span className="max-w-40 truncate">{user.email}</span>
                    <Badge tone="brand">{t(`admin.roles.${user.role}`)}</Badge>
                  </span>
                  <Button variant="ghost" size="sm" icon={<KeyRound className="size-4" aria-hidden />} onClick={() => setChangingPassword(true)} aria-label={t('admin.account.changePassword')}>
                    <span className="hidden xl:inline">{t('admin.account.changePassword')}</span>
                  </Button>
                  <Button variant="ghost" size="sm" icon={<LogOut className="size-4" aria-hidden />} onClick={logout} aria-label={t('common.actions.logout')}>
                    <span className="hidden sm:inline">{t('common.actions.logout')}</span>
                  </Button>
                </>
              )}
            </div>
          </div>
          {user && <ChangePasswordSheet open={changingPassword} onClose={() => setChangingPassword(false)} />}
          {provider.mode === 'demo' && (
            <div className="border-t border-warning/40 bg-warning/15 px-3 py-1.5 text-center text-xs text-amber-800 dark:text-amber-200 md:px-6">{t('admin.demoModeBanner')}</div>
          )}
          {/* Compact navigation on narrow screens */}
          <nav aria-label={t('a11y.mainNavigation')} className="scrollbar-none flex gap-1 overflow-x-auto border-t border-line px-2 py-1.5 lg:hidden">
            {items.map((item) => {
              const active = item.match(router.pathname);
              return (
                <AppLink key={item.key} href={item.href} aria-current={active ? 'page' : undefined} className={clsx('flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium', active ? 'bg-brand/10 text-brand-ink' : 'text-muted hover:bg-card-2 hover:text-fg')}>
                  <item.icon className="size-3.5" aria-hidden />
                  {t(`admin.nav.${item.key}`)}
                </AppLink>
              );
            })}
          </nav>
        </header>
        <main id="main" className={clsx('flex-1', fullBleed ? 'flex min-h-0 flex-col overflow-hidden' : 'mx-auto w-full max-w-6xl px-3 py-4 md:px-6 md:py-6', className)}>
          {children}
        </main>
      </div>
    </div>
  );
}
