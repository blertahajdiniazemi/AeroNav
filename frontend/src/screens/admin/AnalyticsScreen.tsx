'use client';

import { useTranslations } from 'use-intl';
import { Badge, Card, CardHeader } from '@/components/ui';
import { locales } from '@/i18n/routing';
import { useAdminQuery } from '@/lib/admin/context';
import { GROUP_LABEL_KEY, type PlaceGroup } from '@/lib/places';
import { AdminShell } from './AdminShell';
import { ErrorNotice, Loading, PageHeader, StatCard } from './shared';

function Bars({ data, labelFor }: { data: Record<string, number>; labelFor: (k: string) => string }) {
  const t = useTranslations();
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map((e) => e[1]));
  if (entries.length === 0) return <p className="text-sm text-muted">{t('admin.analytics.noData')}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {entries.map(([k, v]) => (
        <li key={k} className="text-sm">
          <div className="mb-1 flex justify-between">
            <span>{labelFor(k)}</span>
            <span className="tabular-nums text-muted">{v}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-card-2">
            <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round((100 * v) / max)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function AnalyticsScreen() {
  const t = useTranslations();
  const summary = useAdminQuery('analytics', (p) => p.analytics());
  const s = summary.data;
  const demo = s?.dataMode === 'demo';
  const empty = !!s && (s.searches ?? 0) === 0 && s.routes === 0 && (s.downloads ?? 0) === 0;
  const notTracked = t('admin.analytics.notTracked');
  const languageLabel = (k: string) => ((locales as readonly string[]).includes(k) ? t(`common.languages.${k}`) : k);
  return (
    <AdminShell title={t('admin.analytics.title')}>
      <PageHeader title={t('admin.analytics.title')} subtitle={demo ? t('admin.analytics.localOnly') : undefined} actions={demo ? <Badge tone="warning">{t('admin.analytics.demoLabel')}</Badge> : undefined} />
      <ErrorNotice error={summary.error} />
      {summary.loading && !s ? (
        <Loading />
      ) : s ? (
        <>
          {empty && <p className="mb-3 rounded-xl bg-card-2 p-3 text-sm text-muted">{t('admin.analytics.noData')}</p>}
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label={t('admin.analytics.searches')} value={s.searches ?? '—'} hint={s.searches === null ? notTracked : undefined} demo={demo} />
            <StatCard label={t('admin.analytics.routes')} value={s.routes} demo={demo} />
            <StatCard label={t('admin.analytics.downloads')} value={s.downloads ?? '—'} hint={s.downloads === null ? notTracked : undefined} demo={demo} />
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <CardHeader title={t('admin.analytics.languages')} />
              <div className="mt-3">
                <Bars data={s.languages} labelFor={languageLabel} />
              </div>
            </Card>
            <Card className="p-4">
              <CardHeader title={t('admin.analytics.categories')} />
              <div className="mt-3">
                {s.categories ? <Bars data={s.categories} labelFor={(k) => (k in GROUP_LABEL_KEY ? t(GROUP_LABEL_KEY[k as PlaceGroup]) : k)} /> : <p className="text-sm text-muted">{notTracked}</p>}
              </div>
            </Card>
          </div>
          <p className="mt-4 text-xs text-muted">{t('admin.analytics.privacyNote')}</p>
        </>
      ) : null}
    </AdminShell>
  );
}
