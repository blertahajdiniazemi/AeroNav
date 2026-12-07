'use client';

import { Building2, PenTool, Scale, Search, Upload } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Badge, Button, Card, CardHeader } from '@/components/ui';
import { useAdminQuery } from '@/lib/admin/context';
import { AppLink } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { AdminShell } from './AdminShell';
import { DataTable, PageHeader, StatCard, useAdminAirports, useFormatDate } from './shared';

export function OverviewScreen() {
  const t = useTranslations();
  const fmt = useFormatDate();
  const airports = useAdminAirports();
  const sources = useAdminQuery('sources', (p) => p.listSources());
  const reports = useAdminQuery('reports', (p) => p.listReports());
  const audit = useAdminQuery('audit', (p) => p.listAudit());

  const list = airports.data ?? [];
  const published = list.filter((a) => a.navigationAvailable && a.mapVersion);
  const pendingLicences = (sources.data ?? []).filter((s) => s.approvalStatus !== 'approved').length;
  const openReports = reports.data ? reports.data.filter((r) => r.status === 'queued' || r.status === 'in_review' || r.status === 'needs_info').length : null;

  return (
    <AdminShell title={t('admin.overview.title')} subtitle={t('admin.subtitle')}>
      <PageHeader title={t('admin.overview.title')} subtitle={t('admin.overview.demoDataNote')} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t('admin.overview.airports')} value={airports.loading ? '…' : list.length} />
        <StatCard label={t('admin.overview.mapped')} value={airports.loading ? '…' : published.length} hint={published.map((a) => `${a.iata}${a.fictional ? ` (${t('common.labels.fictional')})` : ''}`).join(', ')} tone={published.length ? 'success' : 'neutral'} />
        <StatCard label={t('admin.overview.pendingLicences')} value={sources.loading ? '…' : pendingLicences} tone={pendingLicences ? 'warning' : 'success'} />
        <StatCard label={t('admin.overview.openReports')} value={reports.loading ? '…' : openReports ?? '—'} tone={openReports ? 'warning' : 'neutral'} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-1">
          <CardHeader title={t('admin.overview.quickActions')} />
          <div className="mt-3 flex flex-col gap-2">
            <AppLink href={routes.admin.airports()}>
              <Button variant="outline" block icon={<Building2 className="size-4" aria-hidden />}>
                {t('admin.nav.airports')}
              </Button>
            </AppLink>
            <AppLink href={routes.admin.editor()}>
              <Button variant="outline" block icon={<PenTool className="size-4" aria-hidden />}>
                {t('admin.nav.editor')}
              </Button>
            </AppLink>
            <AppLink href={routes.admin.imports()}>
              <Button variant="outline" block icon={<Upload className="size-4" aria-hidden />}>
                {t('admin.nav.imports')}
              </Button>
            </AppLink>
            <AppLink href={routes.admin.sources()}>
              <Button variant="outline" block icon={<Scale className="size-4" aria-hidden />}>
                {t('admin.nav.sources')}
              </Button>
            </AppLink>
            <AppLink href={routes.admin.research()}>
              <Button variant="outline" block icon={<Search className="size-4" aria-hidden />}>
                {t('admin.nav.research')}
              </Button>
            </AppLink>
          </div>
          <p className="mt-4 text-xs text-muted">{t('admin.overview.demoAirportHint')}</p>
        </Card>
        <Card className="p-4 lg:col-span-2">
          <CardHeader title={t('admin.overview.recentAudit')} subtitle={t('admin.common.auditLog')} />
          <div className="mt-3">
            <DataTable
              dense
              rows={(audit.data ?? []).slice(0, 10)}
              rowKey={(r) => r.id}
              empty={audit.error ? t('errors.unauthorized') : t('admin.overview.noActivity')}
              columns={[
                { key: 'at', label: t('admin.common.date'), render: (r) => <span className="whitespace-nowrap text-muted">{fmt(r.at)}</span> },
                { key: 'actor', label: t('admin.users.email'), render: (r) => r.actor || '—' },
                { key: 'action', label: t('admin.common.action'), render: (r) => <Badge>{r.action}</Badge> },
                { key: 'target', label: t('admin.common.target'), render: (r) => <span className="break-all">{r.target}{r.details ? <span className="text-muted"> · {r.details}</span> : null}</span> },
              ]}
            />
          </div>
        </Card>
      </div>
    </AdminShell>
  );
}
