'use client';

import { Plane } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Badge, Card, CardHeader } from '@/components/ui';
import { useAdmin } from '@/lib/admin/context';
import { AdminShell } from './AdminShell';
import { PageHeader } from './shared';

const CRITERIA = ['availability', 'cost', 'licensing', 'rateLimits', 'coverage', 'gateData', 'privacy'] as const;

export function FlightsAdminScreen() {
  const t = useTranslations();
  const { provider } = useAdmin();
  const providers = [
    { key: 'simulated', configured: true, note: t('admin.flights.simulatedNote') },
    { key: 'aerodatabox', configured: null, note: provider.mode === 'demo' ? t('admin.flights.notConfigured') : t('admin.flights.serverManaged') },
  ];
  return (
    <AdminShell title={t('admin.flights.title')}>
      <PageHeader title={t('admin.flights.title')} subtitle={t('admin.flights.note')} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <CardHeader title={t('admin.flights.provider')} />
          <ul className="mt-3 flex flex-col divide-y divide-line">
            {providers.map((p) => (
              <li key={p.key} className="flex items-start gap-3 py-3">
                <span className="mt-0.5 flex size-8 items-center justify-center rounded-lg bg-card-2 text-muted">
                  <Plane className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{t(`admin.flights.providers.${p.key}`)}</span>
                    {p.configured === true ? <Badge tone="success">{t('admin.flights.configured')}</Badge> : <Badge tone="warning">{p.configured === null && provider.mode !== 'demo' ? t('admin.flights.serverManagedShort') : t('admin.flights.notConfiguredShort')}</Badge>}
                  </div>
                  <p className="mt-1 text-sm text-muted">{p.note}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">{t('admin.flights.noKeys')}</p>
        </Card>
        <Card className="p-4">
          <CardHeader title={t('admin.flights.criteria')} />
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {CRITERIA.map((c) => (
              <li key={c} className="flex gap-2">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
                <span>{t(`admin.flights.criteriaList.${c}`)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 rounded-xl bg-card-2 p-3 text-xs text-muted">{t('admin.flights.neverLive')}</p>
        </Card>
      </div>
    </AdminShell>
  );
}
