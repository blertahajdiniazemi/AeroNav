'use client';

import { ExternalLink, Pencil } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { CoverageBadge } from '@/components/layout/Badges';
import { Badge, Button, Select, Sheet, Input } from '@/components/ui';
import { useAdmin, useAdminQuery } from '@/lib/admin/context';
import type { MapSourcesSummary, ResearchRow } from '@/lib/admin/types';
import { AdminShell } from './AdminShell';
import { DataTable, ErrorNotice, Field, Loading, PageHeader, textareaClass, useAction } from './shared';

const SIZES = ['small', 'medium', 'large', 'hub'] as const;
const YES_NO = ['yes', 'no'] as const;
const OSM = ['none', 'partial', 'good'] as const;
const PLANS = ['available', 'unavailable'] as const;
const LICENSING = ['open', 'restricted', 'unknown'] as const;
const ROUTING = ['none', 'partial', 'ready'] as const;
const EFFORT = ['low', 'medium', 'high'] as const;
const PRIORITY = ['high', 'medium', 'low'] as const;

type Translate = (key: string, values?: Record<string, string | number>) => string;

function Unknown({ t }: { t: Translate }) {
  return <span className="text-muted">{t('admin.research.unknown')}</span>;
}

function isResearched(r: ResearchRow): boolean {
  return [r.size, r.publicMap, r.osmIndoor, r.mappedGates, r.mappedFacilities, r.floorPlans, r.licensing, r.routingReadiness, r.freshness, r.effort, r.priority].some((v) => v !== null && v !== undefined);
}

function EnumSelect<T extends string>({ label, value, onChange, values, labelFor, t }: { label: string; value: T | null; onChange: (v: T | null) => void; values: readonly T[]; labelFor: (v: T) => string; t: Translate }) {
  return <Select label={label} value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as T | null)} options={[{ value: '', label: t('admin.research.unknown') }, ...values.map((v) => ({ value: v, label: labelFor(v) }))]} />;
}

function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="inline-flex max-w-full items-center gap-1 text-fg hover:underline">
      <ExternalLink className="size-3 shrink-0" aria-hidden />
      <span className="truncate">{children}</span>
    </a>
  );
}

/** Links to the maps an airport publishes (from desk research). `compact` keeps the table cell short. */
function SourceLinks({ sources, t, compact }: { sources: MapSourcesSummary | null; t: Translate; compact?: boolean }) {
  if (!sources) return <Unknown t={t} />;
  const maps = compact ? sources.officialMaps.slice(0, 3) : sources.officialMaps;
  return (
    <div className="flex min-w-44 flex-col gap-0.5 text-xs">
      {maps.length === 0 && <span className="text-muted">{t('admin.research.sources.none')}</span>}
      {maps.map((m) => (
        <span key={m.url} className="flex items-center gap-1">
          <Link href={m.url}>{m.title ?? m.url}</Link>
          <Badge tone="neutral">{t(`admin.research.sources.format.${m.format}`)}</Badge>
        </span>
      ))}
      {compact && sources.officialMaps.length > 3 && <span className="text-muted">{t('admin.research.sources.more', { count: sources.officialMaps.length - 3 })}</span>}
      {sources.checkedAt && <span className="text-muted">{t('admin.research.sources.checked', { date: sources.checkedAt })}</span>}
    </div>
  );
}

/** Read-only research notes in the edit sheet: terms of use, open data, Commons diagrams, OSM notes, contact page. */
function SourcesPanel({ sources, t }: { sources: MapSourcesSummary; t: Translate }) {
  const reuse = sources.terms?.reuse ?? 'unclear';
  const reuseTone: 'success' | 'danger' | 'neutral' = reuse === 'allowed' ? 'success' : reuse === 'forbidden' ? 'danger' : 'neutral';
  const detailed = sources.officialMaps.filter((m) => m.terminals || m.levels || m.notes);
  return (
    <section className="flex flex-col gap-2 rounded-xl bg-card-2 p-3 text-xs" aria-label={t('admin.research.sources.title')}>
      <h3 className="text-sm font-semibold">{t('admin.research.sources.title')}</h3>
      <p className="text-muted">{t('admin.research.sources.hint', { date: sources.checkedAt ?? t('admin.research.unknown') })}</p>
      {sources.operator && <p>{t('admin.research.sources.operator', { name: sources.operator })}</p>}
      <SourceLinks t={t} sources={sources} />
      {detailed.length > 0 && (
        <ul className="list-disc pl-4 text-muted">
          {detailed.map((m) => (
            <li key={m.url}>{[m.title, m.terminals, m.levels, m.notes].filter(Boolean).join(' · ')}</li>
          ))}
        </ul>
      )}
      {sources.terms && (
        <p className="flex flex-wrap items-center gap-1">
          <Badge tone={reuseTone}>{t(`admin.research.sources.reuse.${reuse}`)}</Badge>
          {sources.terms.quote && <q className="text-muted">{sources.terms.quote}</q>}
          {sources.terms.url && <Link href={sources.terms.url}>{t('admin.research.sources.terms')}</Link>}
        </p>
      )}
      {sources.provider && <p>{t('admin.research.sources.provider', { name: sources.provider })}</p>}
      <p className="font-medium">{t('admin.research.sources.openData')}</p>
      {sources.openData.length === 0 ? (
        <p className="text-muted">{t('admin.research.sources.noOpenData')}</p>
      ) : (
        <ul className="list-disc pl-4">
          {sources.openData.map((d) => (
            <li key={d.url}>
              <Link href={d.url}>{d.title ?? d.url}</Link>
              {[d.licence, d.format, d.notes].filter(Boolean).map((x) => ` · ${x}`).join('')}
            </li>
          ))}
        </ul>
      )}
      {sources.commons.length > 0 && (
        <>
          <p className="font-medium">{t('admin.research.sources.commons')}</p>
          <ul className="list-disc pl-4">
            {sources.commons.map((c) => (
              <li key={c.url}>
                <Link href={c.url}>{c.title ?? c.url}</Link>
                {c.licence ? ` · ${c.licence}` : ''}
              </li>
            ))}
          </ul>
        </>
      )}
      {sources.osmNote && (sources.osmNote.summary || sources.osmNote.url) && (
        <p>
          <span className="font-medium">{t('admin.research.sources.osm')}</span> {sources.osmNote.summary} {sources.osmNote.url && <Link href={sources.osmNote.url}>{t('admin.research.sources.open')}</Link>}
        </p>
      )}
      {sources.partnerContactPage && (
        <p>
          <Link href={sources.partnerContactPage}>{t('admin.research.sources.partnerContact')}</Link>
        </p>
      )}
      {sources.confidence && <p className="text-muted">{t('admin.research.sources.confidence', { value: t(`admin.research.sources.confidenceValue.${sources.confidence}`) })}</p>}
    </section>
  );
}

export function ResearchScreen() {
  const t = useTranslations();
  const { provider } = useAdmin();
  const { run, busy } = useAction();
  const research = useAdminQuery('research', (p) => p.listResearch());
  const [filters, setFilters] = useState({ country: '', size: '', data: '', licensing: '', readiness: '', priority: '' });
  const [editing, setEditing] = useState<ResearchRow | null>(null);

  const rows = research.data ?? [];
  const countries = useMemo(() => [...new Set(rows.map((r) => r.country))].sort(), [rows]);
  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (filters.country && r.country !== filters.country) return false;
        if (filters.size && r.size !== filters.size) return false;
        if (filters.data === 'public' && r.publicMap !== 'yes') return false;
        if (filters.data === 'osm' && !(r.osmIndoor === 'partial' || r.osmIndoor === 'good')) return false;
        if (filters.data === 'none' && !(r.publicMap === 'no' && (r.osmIndoor === 'none' || r.osmIndoor === null))) return false;
        if (filters.data === 'unknown' && !(r.publicMap === null && r.osmIndoor === null)) return false;
        if (filters.licensing && r.licensing !== filters.licensing) return false;
        if (filters.readiness && r.routingReadiness !== filters.readiness) return false;
        if (filters.priority && r.priority !== filters.priority) return false;
        return true;
      }),
    [rows, filters],
  );

  const save = async () => {
    if (!editing) return;
    const saved = await run(() => provider.saveResearch(editing), t('admin.research.saved'));
    if (saved) {
      setEditing(null);
      research.refresh();
    }
  };
  const set = <K extends keyof ResearchRow>(k: K, v: ResearchRow[K]) => editing && setEditing({ ...editing, [k]: v });
  const f = (k: keyof typeof filters) => (v: string) => setFilters((s) => ({ ...s, [k]: v }));
  const all = { value: '', label: t('admin.common.filterAll') };

  return (
    <AdminShell title={t('admin.research.title')}>
      <PageHeader title={t('admin.research.title')} subtitle={t('admin.research.intro')} />
      <div className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Select label={t('admin.research.filters.country')} value={filters.country} onChange={(e) => f('country')(e.target.value)} options={[all, ...countries.map((c) => ({ value: c, label: c }))]} />
        <Select label={t('admin.research.filters.size')} value={filters.size} onChange={(e) => f('size')(e.target.value)} options={[all, ...SIZES.map((s) => ({ value: s, label: t(`admin.research.size.${s}`) }))]} />
        <Select
          label={t('admin.research.filters.data')}
          value={filters.data}
          onChange={(e) => f('data')(e.target.value)}
          options={[all, { value: 'public', label: t('admin.research.data.public') }, { value: 'osm', label: t('admin.research.data.osm') }, { value: 'none', label: t('admin.research.data.none') }, { value: 'unknown', label: t('admin.research.unknown') }]}
        />
        <Select label={t('admin.research.filters.licensing')} value={filters.licensing} onChange={(e) => f('licensing')(e.target.value)} options={[all, ...LICENSING.map((s) => ({ value: s, label: t(`admin.research.licensing.${s}`) }))]} />
        <Select label={t('admin.research.filters.readiness')} value={filters.readiness} onChange={(e) => f('readiness')(e.target.value)} options={[all, ...ROUTING.map((s) => ({ value: s, label: t(`admin.research.routing.${s}`) }))]} />
        <Select label={t('admin.research.filters.priority')} value={filters.priority} onChange={(e) => f('priority')(e.target.value)} options={[all, ...PRIORITY.map((s) => ({ value: s, label: t(`admin.research.priority.${s}`) }))]} />
      </div>
      <p className="mb-2 text-xs text-muted">{t('admin.common.results', { count: filtered.length })}</p>
      <ErrorNotice error={research.error} />
      {research.loading && !research.data ? (
        <Loading />
      ) : (
        <DataTable
          dense
          rows={filtered}
          rowKey={(r) => r.airportId}
          empty={t('admin.common.results', { count: 0 })}
          columns={[
            {
              key: 'airport',
              label: t('admin.research.columns.airport'),
              render: (r) => (
                <div className="flex flex-col">
                  <span className="font-medium">{r.name}</span>
                  <span className="text-xs text-muted">
                    <span className="font-mono">{r.iata}</span> · {r.country}
                  </span>
                  {!isResearched(r) && <Badge tone="neutral" className="mt-1 w-fit">{t('admin.research.notResearched')}</Badge>}
                </div>
              ),
            },
            { key: 'size', label: t('admin.research.filters.size'), render: (r) => (r.size ? t(`admin.research.size.${r.size}`) : <Unknown t={t} />) },
            { key: 'publicMap', label: t('admin.research.columns.publicMap'), render: (r) => (r.publicMap ? t(`common.labels.${r.publicMap}`) : <Unknown t={t} />) },
            { key: 'sources', label: t('admin.research.columns.sources'), render: (r) => <SourceLinks t={t} sources={r.mapSources ?? null} compact /> },
            {
              key: 'osm',
              label: t('admin.research.columns.osmIndoor'),
              render: (r) => (
                <div className="min-w-40">
                  {r.osmIndoor ? t(`admin.research.osm.${r.osmIndoor}`) : <Unknown t={t} />}
                  {r.osmSurvey && (
                    <p className="text-xs text-muted">
                      {t('admin.research.survey.summary', { features: r.osmSurvey.features ?? 0, levels: r.osmSurvey.levels.length, gates: r.osmSurvey.gatesWithCode ?? 0 })}
                      {!r.osmIndoor && r.osmSurvey.suggestedCoverage ? ` · ${t('admin.research.survey.suggested', { value: t(`admin.research.osm.${r.osmSurvey.suggestedCoverage}`) })}` : ''}
                    </p>
                  )}
                </div>
              ),
            },
            { key: 'gates', label: t('admin.research.columns.gates'), render: (r) => (r.mappedGates ?? <Unknown t={t} />) },
            { key: 'facilities', label: t('admin.research.columns.facilities'), render: (r) => (r.mappedFacilities ?? <Unknown t={t} />) },
            { key: 'plans', label: t('admin.research.columns.floorPlans'), render: (r) => (r.floorPlans ? t(`admin.research.floorPlans.${r.floorPlans}`) : <Unknown t={t} />) },
            { key: 'licensing', label: t('admin.research.columns.licensing'), render: (r) => (r.licensing ? <Badge tone={r.licensing === 'open' ? 'success' : r.licensing === 'restricted' ? 'danger' : 'neutral'}>{t(`admin.research.licensing.${r.licensing}`)}</Badge> : <Unknown t={t} />) },
            { key: 'routing', label: t('admin.research.columns.routing'), render: (r) => (r.routingReadiness ? t(`admin.research.routing.${r.routingReadiness}`) : <Unknown t={t} />) },
            { key: 'freshness', label: t('admin.research.columns.freshness'), render: (r) => r.freshness ?? <Unknown t={t} /> },
            { key: 'effort', label: t('admin.research.columns.effort'), render: (r) => t(`admin.research.effort.${r.effort ?? 'unknown'}`) },
            { key: 'publication', label: t('admin.research.columns.publication'), render: (r) => <CoverageBadge status={r.publicationStatus} short /> },
            { key: 'score', label: t('admin.research.columns.score'), render: (r) => <span className="tabular-nums">{r.readinessScore ?? '—'}</span> },
            { key: 'priority', label: t('admin.research.columns.priority'), render: (r) => (r.priority ? <Badge tone={r.priority === 'high' ? 'brand' : r.priority === 'medium' ? 'info' : 'neutral'}>{t(`admin.research.priority.${r.priority}`)}</Badge> : <Unknown t={t} />) },
            {
              key: 'actions',
              label: t('admin.common.actions'),
              className: 'text-right',
              render: (r) => (
                <Button size="sm" variant="ghost" icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditing(r)} aria-label={t('admin.research.edit')}>
                  {t('common.actions.edit')}
                </Button>
              ),
            },
          ]}
        />
      )}
      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing ? `${t('admin.research.edit')} · ${editing.iata}` : ''} side="right">
        {editing && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {editing.mapSources && <SourcesPanel t={t} sources={editing.mapSources} />}
            {editing.osmSurvey && (
              <p className="rounded-xl bg-card-2 p-2 text-xs text-muted">
                {t('admin.research.survey.detail', { date: editing.osmSurvey.fetchedAt ? editing.osmSurvey.fetchedAt.slice(0, 10) : t('admin.research.unknown'), radius: editing.osmSurvey.radiusM ?? 0, features: editing.osmSurvey.features ?? 0, levels: editing.osmSurvey.levels.length, gates: editing.osmSurvey.gatesWithCode ?? 0, candidates: editing.osmSurvey.candidates ?? 0 })}{' '}
                {t('admin.research.survey.hint')}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <EnumSelect t={t} label={t('admin.research.filters.size')} value={editing.size as (typeof SIZES)[number] | null} onChange={(v) => set('size', v)} values={SIZES} labelFor={(v) => t(`admin.research.size.${v}`)} />
              <EnumSelect t={t} label={t('admin.research.columns.publicMap')} value={editing.publicMap} onChange={(v) => set('publicMap', v)} values={YES_NO} labelFor={(v) => t(`common.labels.${v}`)} />
              <EnumSelect t={t} label={t('admin.research.columns.osmIndoor')} value={editing.osmIndoor} onChange={(v) => set('osmIndoor', v)} values={OSM} labelFor={(v) => t(`admin.research.osm.${v}`)} />
              <EnumSelect t={t} label={t('admin.research.columns.floorPlans')} value={editing.floorPlans} onChange={(v) => set('floorPlans', v)} values={PLANS} labelFor={(v) => t(`admin.research.floorPlans.${v}`)} />
              <EnumSelect t={t} label={t('admin.research.columns.licensing')} value={editing.licensing} onChange={(v) => set('licensing', v)} values={LICENSING} labelFor={(v) => t(`admin.research.licensing.${v}`)} />
              <EnumSelect t={t} label={t('admin.research.columns.routing')} value={editing.routingReadiness} onChange={(v) => set('routingReadiness', v)} values={ROUTING} labelFor={(v) => t(`admin.research.routing.${v}`)} />
              <EnumSelect t={t} label={t('admin.research.columns.effort')} value={editing.effort} onChange={(v) => set('effort', v)} values={EFFORT} labelFor={(v) => t(`admin.research.effort.${v}`)} />
              <EnumSelect t={t} label={t('admin.research.columns.priority')} value={editing.priority} onChange={(v) => set('priority', v)} values={PRIORITY} labelFor={(v) => t(`admin.research.priority.${v}`)} />
              <Input label={t('admin.research.columns.gates')} type="number" min={0} value={editing.mappedGates ?? ''} onChange={(e) => set('mappedGates', e.target.value === '' ? null : Number.parseInt(e.target.value, 10))} />
              <Input label={t('admin.research.columns.facilities')} type="number" min={0} value={editing.mappedFacilities ?? ''} onChange={(e) => set('mappedFacilities', e.target.value === '' ? null : Number.parseInt(e.target.value, 10))} />
              <Input label={t('admin.research.columns.freshness')} type="date" value={editing.freshness ?? ''} onChange={(e) => set('freshness', e.target.value || null)} className="sm:col-span-2" />
            </div>
            <Field label={t('admin.common.notes')}>
              <textarea className={textareaClass} value={editing.notes ?? ''} onChange={(e) => set('notes', e.target.value || null)} />
            </Field>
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
