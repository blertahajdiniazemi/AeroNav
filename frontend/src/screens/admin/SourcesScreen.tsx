'use client';

import { Check, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { Badge, Button, Card, Input, Select, Sheet, Switch } from '@/components/ui';
import { useAdmin, useAdminQuery } from '@/lib/admin/context';
import type { AdminSource, ApprovalStatus } from '@/lib/admin/types';
import { AdminShell } from './AdminShell';
import { DataTable, ErrorNotice, Field, Loading, PageHeader, STATUS_TONE, textareaClass, useAction, useFormatDate } from './shared';

const LICENCES = ['CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'ODbL-1.0', 'proprietary-licensed', 'reference-only'];
const APPROVALS: ApprovalStatus[] = ['pending', 'approved', 'rejected'];

function blankSource(): AdminSource {
  return { id: '', name: '', url: null, license: '', commercialUse: false, redistribution: false, modification: false, attributionRequired: true, attributionText: null, acquiredAt: null, verifiedAt: null, coverage: null, notes: null, approvalStatus: 'pending', completeness: null, accuracy: null, approvedBy: null, approvedAt: null };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function SourceForm({ value, onChange }: { value: AdminSource; onChange: (s: AdminSource) => void }) {
  const t = useTranslations();
  const set = <K extends keyof AdminSource>(k: K, v: AdminSource[K]) => onChange({ ...value, [k]: v });
  const pct = (s: string) => {
    if (s === '') return null;
    const n = Number.parseInt(s, 10);
    return Number.isNaN(n) ? null : Math.max(0, Math.min(100, n));
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Input label={t('admin.sources.fields.name')} value={value.name} onChange={(e) => set('name', e.target.value)} required className="sm:col-span-2" />
      <Input label={t('admin.sources.fields.url')} type="url" value={value.url ?? ''} onChange={(e) => set('url', e.target.value || null)} className="sm:col-span-2" />
      <Field label={t('admin.sources.fields.license')}>
        <input list="an-licences" className="h-11 w-full rounded-xl border border-line-strong bg-card px-3 text-sm text-fg outline-none focus:border-brand" value={value.license} onChange={(e) => set('license', e.target.value)} required />
        <datalist id="an-licences">
          {LICENCES.map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
      </Field>
      <Input label={t('admin.sources.fields.coverage')} value={value.coverage ?? ''} onChange={(e) => set('coverage', e.target.value || null)} />
      <Switch checked={value.commercialUse} onChange={(v) => set('commercialUse', v)} label={t('admin.sources.fields.commercialUse')} />
      <Switch checked={value.redistribution} onChange={(v) => set('redistribution', v)} label={t('admin.sources.fields.redistribution')} />
      <Switch checked={value.modification} onChange={(v) => set('modification', v)} label={t('admin.sources.fields.modification')} />
      <Switch checked={value.attributionRequired} onChange={(v) => set('attributionRequired', v)} label={t('admin.sources.attributionRequired')} />
      <Input label={t('admin.sources.fields.attribution')} value={value.attributionText ?? ''} onChange={(e) => set('attributionText', e.target.value || null)} className="sm:col-span-2" />
      <Input label={t('admin.sources.fields.acquiredAt')} type="date" value={value.acquiredAt?.slice(0, 10) ?? ''} onChange={(e) => set('acquiredAt', e.target.value || null)} />
      <Input label={t('admin.sources.fields.verifiedAt')} type="date" value={value.verifiedAt?.slice(0, 10) ?? ''} onChange={(e) => set('verifiedAt', e.target.value || null)} />
      <Input label={`${t('admin.sources.fields.completeness')} (%)`} type="number" min={0} max={100} value={value.completeness ?? ''} onChange={(e) => set('completeness', pct(e.target.value))} />
      <Input label={`${t('admin.sources.fields.accuracy')} (%)`} type="number" min={0} max={100} value={value.accuracy ?? ''} onChange={(e) => set('accuracy', pct(e.target.value))} />
      <Select label={t('admin.sources.fields.approval')} value={value.approvalStatus} onChange={(e) => set('approvalStatus', e.target.value as ApprovalStatus)} options={APPROVALS.map((a) => ({ value: a, label: t(`admin.sources.approval.${a}`) }))} />
      <Field label={t('admin.common.notes')}>
        <textarea className={textareaClass} value={value.notes ?? ''} onChange={(e) => set('notes', e.target.value || null)} />
      </Field>
    </div>
  );
}

export function SourcesScreen() {
  const t = useTranslations();
  const fmt = useFormatDate();
  const { provider, user } = useAdmin();
  const { run, busy } = useAction();
  const sources = useAdminQuery('sources', (p) => p.listSources());
  const [editing, setEditing] = useState<AdminSource | null>(null);

  const persist = async (s: AdminSource) => {
    const approvedNow = s.approvalStatus === 'approved' && !s.approvedBy;
    const next: AdminSource = { ...s, id: s.id || `${slug(s.name)}-${Date.now().toString(36)}`, approvedBy: s.approvalStatus === 'approved' ? (approvedNow ? user?.email ?? null : s.approvedBy) : null, approvedAt: s.approvalStatus === 'approved' ? (approvedNow ? new Date().toISOString() : s.approvedAt) : null };
    const saved = await run(() => provider.saveSource(next), t('admin.sources.saved'));
    if (saved) {
      setEditing(null);
      sources.refresh();
    }
  };

  return (
    <AdminShell title={t('admin.sources.title')}>
      <PageHeader
        title={t('admin.sources.title')}
        subtitle={t('admin.sources.intro')}
        actions={
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing(blankSource())}>
            {t('admin.sources.addSource')}
          </Button>
        }
      />
      <div className="mb-4 grid gap-3 md:grid-cols-2">
        <Card className="p-3 text-sm text-muted">{t('admin.sources.osmNote')}</Card>
        <Card className="p-3 text-sm text-muted">{t('admin.sources.noScraping')}</Card>
      </div>
      <ErrorNotice error={sources.error} />
      {sources.loading && !sources.data ? (
        <Loading />
      ) : (
        <DataTable
          rows={sources.data ?? []}
          rowKey={(s) => s.id}
          empty={t('admin.sources.noSources')}
          columns={[
            {
              key: 'name',
              label: t('admin.sources.fields.name'),
              render: (s) => (
                <div className="flex flex-col">
                  <button type="button" className="text-left font-medium text-brand hover:underline" onClick={() => setEditing(s)}>
                    {s.name}
                  </button>
                  {s.url && (
                    <a href={s.url} target="_blank" rel="noreferrer noopener" className="truncate text-xs text-muted hover:underline">
                      {s.url}
                    </a>
                  )}
                  {s.coverage && <span className="text-xs text-muted">{s.coverage}</span>}
                </div>
              ),
            },
            {
              key: 'licence',
              label: t('admin.sources.fields.license'),
              render: (s) => (
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-xs">{s.license || '—'}</span>
                  <div className="flex flex-wrap gap-1 text-[11px] text-muted">
                    <span>{t('admin.sources.fields.commercialUse')}: {s.commercialUse ? t('common.labels.yes') : t('common.labels.no')}</span>
                    <span>· {t('admin.sources.fields.redistribution')}: {s.redistribution ? t('common.labels.yes') : t('common.labels.no')}</span>
                    <span>· {t('admin.sources.fields.modification')}: {s.modification ? t('common.labels.yes') : t('common.labels.no')}</span>
                  </div>
                </div>
              ),
            },
            {
              key: 'quality',
              label: `${t('admin.sources.fields.completeness')} / ${t('admin.sources.fields.accuracy')}`,
              render: (s) => (
                <span className="tabular-nums">
                  {s.completeness ?? '—'}% / {s.accuracy ?? '—'}%
                </span>
              ),
            },
            { key: 'verified', label: t('admin.sources.fields.verifiedAt'), render: (s) => <span className="whitespace-nowrap">{fmt(s.verifiedAt, false)}</span> },
            {
              key: 'approval',
              label: t('admin.sources.fields.approval'),
              render: (s) => (
                <div className="flex flex-col items-start gap-1">
                  <Badge tone={STATUS_TONE[s.approvalStatus]}>{t(`admin.sources.approval.${s.approvalStatus}`)}</Badge>
                  {s.approvalStatus !== 'approved' && <Badge tone="danger">{t('admin.sources.blocksPublication')}</Badge>}
                  {s.approvedBy && <span className="text-[11px] text-muted">{t('admin.sources.approvedBy', { name: s.approvedBy })}</span>}
                </div>
              ),
            },
            {
              key: 'actions',
              label: t('admin.common.actions'),
              className: 'text-right',
              render: (s) => (
                <div className="flex justify-end gap-1">
                  {s.approvalStatus !== 'approved' && (
                    <Button size="sm" variant="outline" icon={<Check className="size-4" aria-hidden />} onClick={() => persist({ ...s, approvalStatus: 'approved', approvedBy: null })} disabled={busy}>
                      {t('admin.sources.approve')}
                    </Button>
                  )}
                  {s.approvalStatus !== 'rejected' && (
                    <Button size="sm" variant="ghost" icon={<X className="size-4" aria-hidden />} onClick={() => persist({ ...s, approvalStatus: 'rejected' })} disabled={busy}>
                      {t('admin.sources.reject')}
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}
      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? t('admin.sources.edit') : t('admin.sources.addSource')} side="right">
        {editing && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void persist(editing);
            }}
          >
            <SourceForm value={editing} onChange={setEditing} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                {t('common.actions.cancel')}
              </Button>
              <Button type="submit" loading={busy}>
                {t('common.actions.save')}
              </Button>
            </div>
          </form>
        )}
      </Sheet>
    </AdminShell>
  );
}
