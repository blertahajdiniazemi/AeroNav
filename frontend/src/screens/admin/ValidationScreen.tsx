'use client';

import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, PenTool, ShieldCheck, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { Badge, Button, Card, CardHeader, Disclosure } from '@/components/ui';
import { useAdmin } from '@/lib/admin/context';
import type { AdminValidationReport } from '@/lib/admin/types';
import type { ValidationIssue } from '@/lib/routing/validation';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { AdminShell } from './AdminShell';
import { AirportSelect, PageHeader, useAction, useAdminAirports } from './shared';

export const READINESS_MAX: Record<string, number> = { licence: 20, floorGeometry: 20, gateCoverage: 15, routingConnectivity: 20, facilityCoverage: 10, accessibility: 10, freshness: 5 };

export function ReadinessBreakdown({ score }: { score: AdminValidationReport['readinessScore'] }) {
  const t = useTranslations();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end gap-3">
        <span className={clsx('text-4xl font-semibold tabular-nums', score.total >= 80 ? 'text-success' : score.total >= 50 ? 'text-amber-600 dark:text-amber-300' : 'text-danger')}>{score.total}</span>
        <span className="pb-1 text-sm text-muted">/ 100</span>
        {score.licenceBlocked && <Badge tone="danger">{t('admin.validation.licenceBlocked')}</Badge>}
      </div>
      <ul className="flex flex-col gap-2">
        {Object.entries(READINESS_MAX).map(([key, max]) => {
          const v = score.breakdown[key] ?? 0;
          return (
            <li key={key} className="text-xs">
              <div className="mb-1 flex justify-between">
                <span>{t(`admin.validation.breakdown.${key}`)}</span>
                <span className="tabular-nums text-muted">
                  {v} / {max}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-card-2">
                <div className={clsx('h-full rounded-full', v >= max ? 'bg-success' : v > 0 ? 'bg-brand' : 'bg-line-strong')} style={{ width: `${Math.round((100 * v) / max)}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">{t('admin.versions.readinessHint')}</p>
    </div>
  );
}

export function ValidationScreen() {
  const t = useTranslations();
  const router = useAppRouter();
  const { provider } = useAdmin();
  const airports = useAdminAirports();
  const { run, busy } = useAction();
  const [airportId, setAirportId] = useState(router.search.get('airport') ?? '');
  const [report, setReport] = useState<AdminValidationReport | null>(null);

  useEffect(() => {
    if (!airportId && airports.data?.length) setAirportId(airports.data.find((a) => a.navigationAvailable)?.id ?? airports.data[0].id);
  }, [airports.data, airportId]);

  const select = (id: string) => {
    setAirportId(id);
    setReport(null);
    router.replace(routes.admin.validation(id));
  };
  const validate = async () => {
    const r = await run(() => provider.validate(airportId));
    if (r) setReport(r);
  };

  const groups = useMemo(() => {
    if (!report) return [];
    const map = new Map<string, { level: 'error' | 'warning'; issues: ValidationIssue[] }>();
    for (const i of report.errors) (map.get(i.rule) ?? map.set(i.rule, { level: 'error', issues: [] }).get(i.rule)!).issues.push(i);
    for (const i of report.warnings) (map.get(i.rule) ?? map.set(i.rule, { level: 'warning', issues: [] }).get(i.rule)!).issues.push(i);
    return [...map.entries()].sort((a, b) => (a[1].level === b[1].level ? 0 : a[1].level === 'error' ? -1 : 1));
  }, [report]);

  return (
    <AdminShell title={t('admin.validation.title')}>
      <PageHeader title={t('admin.validation.title')} subtitle={t('admin.validation.requiredBeforePublish')} />
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-64 flex-1">
          <AirportSelect value={airportId} onChange={select} airports={airports.data} />
        </div>
        <Button onClick={validate} loading={busy} disabled={!airportId} icon={<ShieldCheck className="size-4" aria-hidden />}>
          {t('admin.validation.run')}
        </Button>
        {airportId && (
          <AppLink href={routes.admin.editor(airportId)}>
            <Button variant="outline" icon={<PenTool className="size-4" aria-hidden />}>
              {t('admin.common.openEditor')}
            </Button>
          </AppLink>
        )}
      </Card>

      {!report ? (
        <p className="text-sm text-muted">{t('admin.validation.noReport')}</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-4 lg:col-span-2">
            <div className="flex flex-wrap items-center gap-2">
              {report.passed ? (
                <Badge tone="success" icon={<CheckCircle2 className="size-3.5" aria-hidden />}>
                  {t('admin.validation.passed')}
                </Badge>
              ) : (
                <Badge tone="danger" icon={<XCircle className="size-3.5" aria-hidden />}>
                  {t('admin.validation.failed')}
                </Badge>
              )}
              <Badge tone={report.errors.length ? 'danger' : 'neutral'}>{t('admin.validation.errors', { count: report.errors.length })}</Badge>
              <Badge tone={report.warnings.length ? 'warning' : 'neutral'}>{t('admin.validation.warnings', { count: report.warnings.length })}</Badge>
            </div>
            {report.licenceBlocked && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div>
                  {t('admin.versions.blockedByLicence')}
                  {report.unapprovedSources.length > 0 && <div className="mt-1 text-xs">{t('admin.validation.unapprovedSources', { ids: report.unapprovedSources.join(', ') })}</div>}
                  <AppLink href={routes.admin.sources()} className="mt-1 inline-block text-xs font-medium underline">
                    {t('admin.nav.sources')} →
                  </AppLink>
                </div>
              </div>
            )}
            <h3 className="mb-2 mt-4 text-sm font-semibold">{t('admin.validation.issues')}</h3>
            {groups.length === 0 ? (
              <p className="text-sm text-muted">{t('admin.validation.noIssues')}</p>
            ) : (
              <div className="rounded-xl border border-line">
                {groups.map(([rule, g]) => (
                  <Disclosure
                    key={rule}
                    summary={
                      <span className="flex items-center gap-2">
                        <Badge tone={g.level === 'error' ? 'danger' : 'warning'}>{g.issues.length}</Badge>
                        {t(`admin.validation.rules.${rule}`)}
                      </span>
                    }
                  >
                    <ul className="flex flex-col gap-2 text-sm">
                      {g.issues.map((i, idx) => (
                        <li key={idx}>
                          <div>{i.message}</div>
                          {i.refs.length > 0 && <div className="break-all font-mono text-[11px] text-muted">{t('admin.validation.refs', { refs: i.refs.slice(0, 12).join(', ') + (i.refs.length > 12 ? ' …' : '') })}</div>}
                        </li>
                      ))}
                    </ul>
                  </Disclosure>
                ))}
              </div>
            )}
          </Card>
          <Card className="p-4">
            <CardHeader title={t('admin.versions.readiness')} />
            <div className="mt-3">
              <ReadinessBreakdown score={report.readinessScore} />
            </div>
          </Card>
        </div>
      )}
    </AdminShell>
  );
}
