'use client';

import { History, Rocket, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import { Badge, Button, Card, CardHeader, Input, Sheet } from '@/components/ui';
import { useAdmin, useAdminQuery } from '@/lib/admin/context';
import type { MapVersionRow } from '@/lib/admin/types';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { AdminShell } from './AdminShell';
import { AirportSelect, DataTable, ErrorNotice, Field, PageHeader, STATUS_TONE, textareaClass, useAction, useAdminAirports, useFormatDate } from './shared';
import { ReadinessBreakdown } from './ValidationScreen';

function bump(v: string): string {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
  if (!m) return '1.0.0';
  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

export function VersionsScreen() {
  const t = useTranslations();
  const fmt = useFormatDate();
  const router = useAppRouter();
  const { provider, user } = useAdmin();
  const airports = useAdminAirports();
  const { run, busy } = useAction();
  const [airportId, setAirportId] = useState(router.search.get('airport') ?? '');
  const versions = useAdminQuery(`versions:${airportId}`, (p) => (airportId ? p.listVersions(airportId) : Promise.resolve([])), [airportId]);
  const report = useAdminQuery(`report:${airportId}`, (p) => (airportId ? p.validate(airportId).catch(() => null) : Promise.resolve(null)), [airportId]);
  const [version, setVersion] = useState('');
  const [changelog, setChangelog] = useState('');
  const [rollbackTarget, setRollbackTarget] = useState<MapVersionRow | null>(null);

  useEffect(() => {
    if (!airportId && airports.data?.length) setAirportId(airports.data.find((a) => a.navigationAvailable)?.id ?? airports.data[0].id);
  }, [airports.data, airportId]);
  useEffect(() => {
    if (versions.data) {
      const published = versions.data.find((v) => v.status === 'published');
      setVersion(bump(published?.version ?? '0.0.0'));
    }
  }, [versions.data]);

  const select = (id: string) => {
    setAirportId(id);
    router.replace(routes.admin.versions(id));
  };
  const refreshAll = () => {
    versions.refresh();
    report.refresh();
    airports.refresh();
  };
  const publish = async () => {
    const r = await run(() => provider.publish(airportId, version.trim(), changelog.trim()), t('admin.versions.published_success'));
    if (r) {
      setChangelog('');
      refreshAll();
    }
  };
  const rollback = async () => {
    if (!rollbackTarget) return;
    const r = await run(() => provider.rollback(airportId, rollbackTarget.id), t('admin.versions.rolled_back_success'));
    setRollbackTarget(null);
    if (r) refreshAll();
  };

  const rep = report.data;
  const blockedByLicence = !!rep?.licenceBlocked;
  const blockedByValidation = !rep || !rep.passed;
  const canPublish = !!rep && !blockedByLicence && !blockedByValidation && version.trim().length > 0;
  const published = versions.data?.find((v) => v.status === 'published');

  return (
    <AdminShell title={t('admin.versions.title')}>
      <PageHeader title={t('admin.versions.title')} subtitle={t('admin.versions.intro')} />
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-64 flex-1">
          <AirportSelect value={airportId} onChange={select} airports={airports.data} />
        </div>
        {published && (
          <div className="text-sm">
            <span className="text-muted">{t('admin.versions.current')}: </span>
            <span className="font-mono font-semibold">{published.version}</span>
          </div>
        )}
      </Card>
      <ErrorNotice error={versions.error} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <DataTable
            rows={versions.data ?? []}
            rowKey={(v) => v.id}
            empty={t('admin.versions.noVersions')}
            columns={[
              { key: 'version', label: t('common.labels.version'), render: (v) => <span className="font-mono font-semibold">{v.version}</span> },
              { key: 'status', label: t('common.labels.status'), render: (v) => <Badge tone={STATUS_TONE[v.status]}>{t(`admin.versions.${v.status}`)}</Badge> },
              { key: 'published', label: t('admin.versions.publishedAt'), render: (v) => <span className="whitespace-nowrap">{fmt(v.publishedAt)}</span> },
              { key: 'readiness', label: t('admin.versions.readiness'), render: (v) => <span className="tabular-nums">{v.readinessScore ?? '—'}</span> },
              { key: 'changelog', label: t('admin.versions.changelog'), render: (v) => <span className="text-muted">{v.changelog || '—'}</span> },
              { key: 'sources', label: t('common.labels.source'), render: (v) => (v.sources ?? []).map((s) => s.name).join(', ') || '—' },
              {
                key: 'actions',
                label: t('admin.common.actions'),
                className: 'text-right',
                render: (v) =>
                  v.status === 'archived' || v.status === 'rolled_back' ? (
                    <Button size="sm" variant="outline" icon={<Undo2 className="size-4" aria-hidden />} onClick={() => setRollbackTarget(v)} disabled={busy || user?.role !== 'super_admin'}>
                      {t('admin.versions.rollbackTo')}
                    </Button>
                  ) : null,
              },
            ]}
          />
        </div>
        <div className="flex flex-col gap-4">
          <Card className="p-4">
            <CardHeader title={t('admin.versions.publish')} />
            <form
              className="mt-3 flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (canPublish) void publish();
              }}
            >
              <Input label={t('admin.versions.version')} value={version} onChange={(e) => setVersion(e.target.value)} required pattern="\d+\.\d+\.\d+.*" />
              <Field label={t('admin.versions.changelog')}>
                <textarea className={textareaClass} value={changelog} onChange={(e) => setChangelog(e.target.value)} />
              </Field>
              {rep && blockedByLicence && <p className="rounded-xl bg-danger/10 p-2 text-xs text-danger">{t('admin.versions.blockedByLicence')}</p>}
              {rep && !rep.passed && <p className="rounded-xl bg-danger/10 p-2 text-xs text-danger">{t('admin.versions.blockedByValidation')}</p>}
              {!rep && !report.loading && <p className="text-xs text-muted">{t('admin.versions.noDraftToPublish')}</p>}
              <Button type="submit" disabled={!canPublish} loading={busy} icon={<Rocket className="size-4" aria-hidden />}>
                {t('common.actions.publish')}
              </Button>
              <AppLink href={routes.admin.validation(airportId)} className="text-xs text-brand-ink hover:underline">
                {t('admin.common.openValidation')} →
              </AppLink>
            </form>
          </Card>
          {rep && (
            <Card className="p-4">
              <CardHeader title={t('admin.versions.readiness')} subtitle={`${t('admin.versions.draft')} · ${rep.versionId ?? ''}`} />
              <div className="mt-3">
                <ReadinessBreakdown score={rep.readinessScore} />
              </div>
            </Card>
          )}
        </div>
      </div>
      <Sheet open={!!rollbackTarget} onClose={() => setRollbackTarget(null)} title={t('admin.versions.rollbackTo')} side="center">
        <p className="text-sm">{t('admin.versions.confirmRollback', { version: rollbackTarget?.version ?? '' })}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setRollbackTarget(null)}>
            {t('common.actions.cancel')}
          </Button>
          <Button variant="danger" onClick={rollback} loading={busy} icon={<History className="size-4" aria-hidden />}>
            {t('common.actions.rollback')}
          </Button>
        </div>
      </Sheet>
    </AdminShell>
  );
}
