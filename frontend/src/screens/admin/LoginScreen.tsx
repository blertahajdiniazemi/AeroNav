'use client';

import { LockKeyhole } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslations } from 'use-intl';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { Logo } from '@/components/layout/Logo';
import { Button, Card, Input } from '@/components/ui';
import { useAdmin } from '@/lib/admin/context';
import { DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD } from '@/lib/admin/demo-provider';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { errorMessage } from './shared';

export function LoginScreen() {
  const t = useTranslations();
  const router = useAppRouter();
  const { provider, setUser } = useAdmin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await provider.login(email, password);
      setUser(user);
      if (router.pathname === routes.admin.login()) router.replace(routes.admin.root());
    } catch (err) {
      setError(err instanceof Error && /credentials|unauthorized/i.test(err.message) ? t('admin.auth.invalid') : errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-fg">
      <header className="flex h-14 items-center justify-between px-4 md:px-8">
        <AppLink href={routes.landing()} aria-label={t('nav.landing')}>
          <Logo />
        </AppLink>
        <LanguageSwitcher variant="chips" />
      </header>
      <main id="main" className="flex flex-1 items-center justify-center px-4 py-10">
        <Card className="w-full max-w-md p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-brand/10 text-brand-ink">
              <LockKeyhole className="size-5" aria-hidden />
            </span>
            <div>
              <h1 className="text-lg font-semibold">{t('admin.auth.title')}</h1>
              <p className="text-xs text-muted">{t('admin.subtitle')}</p>
            </div>
          </div>
          <form onSubmit={submit} className="flex flex-col gap-3">
            <Input label={t('admin.auth.email')} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <Input label={t('admin.auth.password')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required error={error ?? undefined} />
            <Button type="submit" loading={busy} block>
              {t('admin.auth.login')}
            </Button>
          </form>
          {provider.mode === 'demo' ? (
            <div className="mt-4 rounded-xl bg-card-2 p-3 text-xs text-muted">
              <p>{t('admin.auth.demoCredentials', { email: DEMO_ADMIN_EMAIL, password: DEMO_ADMIN_PASSWORD })}</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => {
                  setEmail(DEMO_ADMIN_EMAIL);
                  setPassword(DEMO_ADMIN_PASSWORD);
                }}
              >
                {t('admin.auth.useDemo')}
              </Button>
            </div>
          ) : (
            <p className="mt-4 text-xs text-muted">{t('admin.auth.demoHint')}</p>
          )}
          <AppLink href={routes.home()} className="mt-4 inline-block text-xs text-muted hover:text-fg">
            ← {t('admin.nav.backToApp')}
          </AppLink>
        </Card>
      </main>
    </div>
  );
}
