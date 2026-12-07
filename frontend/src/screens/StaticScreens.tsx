'use client';

import { LifeBuoy } from 'lucide-react';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { AppShell } from '@/components/layout/AppShell';
import { Button, Card, Disclosure, EmptyState, Input, Select, useToast } from '@/components/ui';
import { adminProvider } from '@/lib/admin/context';
import type { Locale } from '@/lib/map-package/types';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { useSession } from '@/lib/state/session';
import { routes } from '@/lib/navigation/routes';

const HELP_TOPICS = ['start', 'route', 'accessible', 'language', 'offline', 'flights', 'report'] as const;
const REPORT_TYPES = ['wrong_gate_location', 'outdated_floor_plan', 'closed_facility', 'new_facility', 'wrong_directions', 'closed_corridor', 'accessibility_issue', 'wrong_hours', 'other'] as const;

export function HelpScreen() {
  const t = useTranslations();
  const toast = useToast();
  const locale = useLocale() as Locale;
  const iata = useSession((s) => s.iata);
  const [type, setType] = useState<string>(REPORT_TYPES[0]);
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await adminProvider().submitReport({ iata: iata ?? 'N/A', type, description: text.trim(), targetType: 'other', targetId: null, locale });
      setSent(true);
      toast(t('community.submitted'), 'success');
    } catch {
      toast(t('community.failed'), 'danger');
    } finally {
      setBusy(false);
    }
  };
  return (
    <AppShell title={t('help.title')} back={routes.home()}>
      <div className="flex flex-col gap-5">
        <p className="text-muted">{t('help.intro')}</p>
        <Card className="px-4">
          {HELP_TOPICS.map((k) => (
            <Disclosure key={k} summary={t(`help.topics.${k}.title`)}>
              {t(`help.topics.${k}.text`)}
            </Disclosure>
          ))}
        </Card>
        <Card className="p-4">
          <h2 className="font-semibold">{t('community.title')}</h2>
          <p className="text-sm text-muted">{t('community.intro')}</p>
          {sent ? (
            <p className="mt-3 rounded-xl bg-success/10 p-3 text-sm">{t('community.submitted')}</p>
          ) : (
            <form
              className="mt-3 flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <Select label={t('common.labels.category')} value={type} onChange={(e) => setType(e.target.value)} options={REPORT_TYPES.map((r) => ({ value: r, label: t(`community.types.${r}`) }))} />
              <Input label={t('community.describe')} value={text} onChange={(e) => setText(e.target.value)} required />
              <Button type="submit" className="w-fit" loading={busy}>
                {t('community.submit')}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </AppShell>
  );
}

export function LegalScreen({ kind }: { kind: 'privacy' | 'terms' }) {
  const t = useTranslations();
  const router = useAppRouter();
  return (
    <AppShell title={t(`legal.${kind}.title`)} back={routes.home()}>
      <article className="prose-sm mx-auto flex max-w-2xl flex-col gap-5">
        <p className="text-xs text-muted">{t(`legal.${kind}.updated`, { date: new Date('2026-12-01').toLocaleDateString(router.locale) })}</p>
        {([1, 2, 3, 4, 5, 6] as const).map((n) => (
          <section key={n}>
            <h2 className="text-lg font-semibold">{t(`legal.${kind}.sections.${n}.title`)}</h2>
            <p className="mt-1 text-sm text-muted">{t(`legal.${kind}.sections.${n}.text`)}</p>
          </section>
        ))}
      </article>
    </AppShell>
  );
}

export function NotFoundScreen() {
  const t = useTranslations();
  return (
    <AppShell title={t('common.appName')}>
      <EmptyState
        icon={<LifeBuoy />}
        title={t('errors.notFound')}
        action={
          <AppLink href={routes.home()} className="inline-flex h-11 items-center rounded-xl bg-brand px-4 text-sm font-semibold text-brand-fg">
            {t('nav.tabs.home')}
          </AppLink>
        }
      />
    </AppShell>
  );
}
