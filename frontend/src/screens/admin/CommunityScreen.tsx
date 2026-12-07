'use client';

import { Check, HelpCircle, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { Badge, Button, Card, Tabs } from '@/components/ui';
import { useAdmin, useAdminQuery } from '@/lib/admin/context';
import type { CommunityReport, ReportStatus } from '@/lib/admin/types';
import { AdminShell } from './AdminShell';
import { ErrorNotice, Loading, PageHeader, STATUS_TONE, textareaClass, useAction, useFormatDate } from './shared';

const OPEN: ReportStatus[] = ['queued', 'in_review', 'needs_info'];

export function CommunityScreen() {
  const t = useTranslations();
  const fmt = useFormatDate();
  const { provider } = useAdmin();
  const { run, busy } = useAction();
  const reports = useAdminQuery('reports', (p) => p.listReports());
  const [tab, setTab] = useState<'queue' | 'all'>('queue');
  const [notes, setNotes] = useState<Record<string, string>>({});

  const list = (reports.data ?? []).filter((r) => tab === 'all' || OPEN.includes(r.status));
  const openCount = (reports.data ?? []).filter((r) => OPEN.includes(r.status)).length;
  const moderate = async (r: CommunityReport, status: ReportStatus) => {
    const res = await run(() => provider.moderateReport(r.id, status, notes[r.id] || undefined), t('admin.community.moderated'));
    if (res) reports.refresh();
  };

  return (
    <AdminShell title={t('admin.community.title')}>
      <PageHeader title={t('admin.community.title')} subtitle={t('admin.community.neverAutoPublish')} />
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} label={t('admin.community.title')} tabs={[{ value: 'queue', label: t('admin.community.queue'), count: openCount }, { value: 'all', label: t('admin.community.all') }]} />
      </div>
      <ErrorNotice error={reports.error} />
      {reports.loading && !reports.data ? (
        <Loading />
      ) : list.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted">{t('admin.community.empty')}</Card>
      ) : (
        <div className="flex flex-col gap-3">
          {list.map((r) => (
            <Card key={r.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold">{r.iata}</span>
                    <span className="font-medium">{t(`community.types.${r.type}`)}</span>
                    <Badge tone={STATUS_TONE[r.status]}>{t(`admin.community.status.${r.status}`)}</Badge>
                    <Badge>{r.locale.toUpperCase()}</Badge>
                  </div>
                  <p className="mt-1 text-sm">{r.description}</p>
                  <p className="mt-1 text-xs text-muted">
                    {t('admin.common.target')}: {t(`admin.community.targets.${r.targetType}`)}
                    {r.targetId ? ` · ${r.targetId}` : ''} · {fmt(r.createdAt)}
                  </p>
                  {r.notes && (
                    <p className="mt-1 text-xs text-muted">
                      {t('admin.community.notes')}: {r.notes}
                    </p>
                  )}
                </div>
              </div>
              {OPEN.includes(r.status) && (
                <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
                  <textarea className={textareaClass} rows={2} placeholder={t('admin.community.notes')} aria-label={t('admin.community.notes')} value={notes[r.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => moderate(r, 'approved')} disabled={busy} icon={<Check className="size-4" aria-hidden />}>
                      {t('admin.community.approve')}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => moderate(r, 'needs_info')} disabled={busy} icon={<HelpCircle className="size-4" aria-hidden />}>
                      {t('admin.community.needsInfo')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => moderate(r, 'rejected')} disabled={busy} icon={<X className="size-4" aria-hidden />}>
                      {t('admin.community.reject')}
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </AdminShell>
  );
}
