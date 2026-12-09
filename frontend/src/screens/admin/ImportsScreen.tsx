'use client';

import { Download, Eye, FileArchive, FileUp, Upload } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Badge, Button, Card, CardHeader, Input, KeyValue, Select } from '@/components/ui';
import { useAdmin, useAdminQuery } from '@/lib/admin/context';
import type { ImdfReviewCode, ImdfSummary, ImportPreview, ImportResult } from '@/lib/admin/types';
import { lt, type Locale } from '@/lib/map-package/types';
import { AppLink } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { AdminShell } from './AdminShell';
import { AirportSelect, DataTable, ErrorNotice, Field, PageHeader, STATUS_TONE, useAction, useAdminAirports, useFormatDate } from './shared';

const FLOOR_CANDIDATES = ['floorId', 'floor', 'level', 'level_ref', 'floor_id', 'storey'];
const KIND_CANDIDATES = ['kind', 'type', 'category', 'indoor', 'feature_type'];

interface Preview {
  name: string;
  collection: GeoJSON.FeatureCollection;
  points: number;
  polygons: number;
  lines: number;
  other: number;
  properties: string[];
}

const REVIEW_CODES: ReadonlySet<string> = new Set<ImdfReviewCode>(['no_security_zones', 'international_zones', 'customs_not_in_imdf', 'gate_status_unknown', 'escalator_direction_unknown', 'one_way_passages', 'connectors_inferred']);

function isArchive(file: File): boolean {
  return /\.zip$/i.test(file.name) || file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
}

function downloadGeoJSON(fileName: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/geo+json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function analyse(name: string, json: unknown): Preview | null {
  if (!json || typeof json !== 'object' || (json as { type?: string }).type !== 'FeatureCollection' || !Array.isArray((json as { features?: unknown }).features)) return null;
  const collection = json as GeoJSON.FeatureCollection;
  const props = new Set<string>();
  let points = 0;
  let polygons = 0;
  let lines = 0;
  let other = 0;
  for (const f of collection.features) {
    const g = f?.geometry?.type;
    if (g === 'Point') points++;
    else if (g === 'Polygon' || g === 'MultiPolygon') polygons++;
    else if (g === 'LineString' || g === 'MultiLineString') lines++;
    else other++;
    for (const k of Object.keys(f?.properties ?? {})) props.add(k);
  }
  return { name, collection, points, polygons, lines, other, properties: [...props].sort() };
}

export function ImportsScreen() {
  const t = useTranslations();
  const fmt = useFormatDate();
  const { provider } = useAdmin();
  const { run, busy } = useAction();
  const airports = useAdminAirports();
  const sources = useAdminQuery('sources', (p) => p.listSources());
  const imports = useAdminQuery('imports', (p) => p.listImports());
  const [airportId, setAirportId] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [floorProperty, setFloorProperty] = useState('floor');
  const [kindProperty, setKindProperty] = useState('kind');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [terminalId, setTerminalId] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [archive, setArchive] = useState<File | null>(null);
  const [archivePreview, setArchivePreview] = useState<ImportPreview | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const locale = useLocale() as Locale;
  const serverSide = provider.mode === 'api';

  const approved = useMemo(() => (sources.data ?? []).filter((s) => s.approvalStatus === 'approved'), [sources.data]);
  useEffect(() => {
    if (!airportId && airports.data?.length) setAirportId(airports.data.find((a) => a.fictional)?.id ?? airports.data[0].id);
  }, [airports.data, airportId]);
  useEffect(() => {
    if (!sourceId && approved.length) setSourceId(approved[0].id);
  }, [approved, sourceId]);

  const onFile = (file: File | undefined) => {
    setResult(null);
    setFileError(null);
    setPreview(null);
    setArchive(null);
    setArchivePreview(null);
    if (!file) return;
    if (isArchive(file)) {
      setArchive(file);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const p = analyse(file.name, JSON.parse(String(reader.result)));
        if (!p) {
          setFileError(t('admin.imports.invalidFile'));
          return;
        }
        setPreview(p);
        const fp = FLOOR_CANDIDATES.find((c) => p.properties.includes(c));
        const kp = KIND_CANDIDATES.find((c) => p.properties.includes(c));
        if (fp) setFloorProperty(fp);
        if (kp) setKindProperty(kp);
      } catch {
        setFileError(t('admin.imports.invalidFile'));
      }
    };
    reader.readAsText(file);
  };

  const archiveRequest = (file: File) => ({ airportId, sourceId, mode, terminalId: terminalId || undefined, file, fileName: file.name });
  const runPreview = async () => {
    if (!archive || !airportId || !sourceId) return;
    const r = await run(() => provider.previewArchive(archiveRequest(archive)));
    if (r) setArchivePreview(r);
  };
  const runImport = async () => {
    if (!airportId || !sourceId) return;
    if (archive) {
      const r = await run(() => provider.importArchive(archiveRequest(archive)), t('admin.imports.success'));
      if (r) {
        setResult(r);
        setArchivePreview(null);
        imports.refresh();
      }
      return;
    }
    if (!preview) return;
    const r = await run(() => provider.importGeoJSON({ airportId, sourceId, floorProperty, kindProperty, mode, terminalId: terminalId || undefined, geojson: preview.collection, fileName: preview.name }), t('admin.imports.success'));
    if (r) {
      setResult(r);
      imports.refresh();
    }
  };
  const candidateKinds = (counts: Record<string, number> | undefined) =>
    t('admin.imports.imdf.candidateKinds', { gates: counts?.gate ?? 0, facilities: counts?.facility ?? 0, entrances: counts?.entrance ?? 0, doors: counts?.door ?? 0, connectors: counts?.connector ?? 0 });
  const reviewList = (summary: ImdfSummary | null | undefined) => {
    const codes = (summary?.review ?? []).filter((c) => REVIEW_CODES.has(c));
    if (!codes.length) return null;
    return (
      <div className="mt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">{t('admin.imports.imdf.reviewTitle')}</h4>
        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
          {codes.map((code) => (
            <li key={code} data-review={code}>
              {t(`admin.imports.imdf.review.${code}`)}
            </li>
          ))}
        </ul>
      </div>
    );
  };
  const warningList = (warnings: string[]) =>
    warnings.length > 0 && (
      <details className="mt-2 text-xs text-muted">
        <summary>
          {t('admin.imports.warnings')} ({warnings.length})
        </summary>
        <ul className="mt-1 list-disc pl-4">
          {warnings.slice(0, 30).map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      </details>
    );
  const archiveBase = (archive?.name ?? 'imdf').replace(/\.zip$/i, '');

  const total = preview ? preview.points + preview.polygons + preview.lines + preview.other : 0;
  const propertyOptions = (preview?.properties ?? []).map((p) => ({ value: p, label: p }));

  return (
    <AdminShell title={t('admin.imports.title')}>
      <PageHeader title={t('admin.imports.title')} subtitle={t('admin.imports.formats')} />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="p-4 lg:col-span-3">
          <CardHeader title={t('admin.imports.upload')} subtitle={archive ? t('admin.imports.imdf.intro') : t('admin.imports.pointsAsNodes')} />
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <AirportSelect value={airportId} onChange={setAirportId} airports={airports.data} className="sm:col-span-2" />
            <div className="sm:col-span-2">
              <Select label={t('admin.imports.source')} value={sourceId} onChange={(e) => setSourceId(e.target.value)} options={approved.length ? approved.map((s) => ({ value: s.id, label: `${s.name} · ${s.license}` })) : [{ value: '', label: t('admin.imports.selectSource') }]} disabled={!approved.length} />
              {!approved.length && !sources.loading && (
                <p className="mt-1 text-xs text-danger">
                  {t('admin.imports.licenceRequired')}{' '}
                  <AppLink href={routes.admin.sources()} className="underline">
                    {t('admin.nav.sources')} →
                  </AppLink>
                </p>
              )}
            </div>
            <Field label={t('admin.imports.chooseFile')} hint={preview ? preview.name : archive ? archive.name : undefined}>
              <input type="file" accept=".geojson,.json,.zip,application/geo+json,application/json,application/zip" onChange={(e) => onFile(e.target.files?.[0])} className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand/10 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-ink" />
            </Field>
            <Select label={t('admin.imports.mode')} value={mode} onChange={(e) => setMode(e.target.value as 'merge' | 'replace')} options={[{ value: 'merge', label: t('admin.imports.modeMerge') }, { value: 'replace', label: t('admin.imports.modeReplace') }]} />
            {fileError && <p className="text-sm text-danger sm:col-span-2">{fileError}</p>}
            {archive && (
              <div className="sm:col-span-2" data-testid="imdf-upload">
                {!serverSide && (
                  <p role="status" className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">
                    {t('admin.imports.imdf.backendOnly')}
                  </p>
                )}
              </div>
            )}
            {archive && serverSide && <Input label={t('admin.imports.terminal')} value={terminalId} onChange={(e) => setTerminalId(e.target.value)} className="sm:col-span-2" />}
            {preview && (
              <>
                <div className="sm:col-span-2">
                  <h3 className="mb-1 text-sm font-semibold">{t('admin.imports.mapping')}</h3>
                </div>
                {propertyOptions.length ? (
                  <>
                    <Select label={t('admin.imports.floorField')} value={floorProperty} onChange={(e) => setFloorProperty(e.target.value)} options={propertyOptions.some((o) => o.value === floorProperty) ? propertyOptions : [{ value: floorProperty, label: floorProperty }, ...propertyOptions]} />
                    <Select label={t('admin.imports.kindField')} value={kindProperty} onChange={(e) => setKindProperty(e.target.value)} options={propertyOptions.some((o) => o.value === kindProperty) ? propertyOptions : [{ value: kindProperty, label: kindProperty }, ...propertyOptions]} />
                  </>
                ) : (
                  <>
                    <Input label={t('admin.imports.floorField')} value={floorProperty} onChange={(e) => setFloorProperty(e.target.value)} />
                    <Input label={t('admin.imports.kindField')} value={kindProperty} onChange={(e) => setKindProperty(e.target.value)} />
                  </>
                )}
                <Input label={t('admin.imports.terminal')} value={terminalId} onChange={(e) => setTerminalId(e.target.value)} className="sm:col-span-2" />
              </>
            )}
          </div>
          <div className="mt-4 flex items-center justify-end gap-2">
            {archive && (
              <Button variant="outline" onClick={runPreview} disabled={!serverSide || !sourceId || !airportId} loading={busy} icon={<Eye className="size-4" aria-hidden />}>
                {t('admin.imports.imdf.previewRun')}
              </Button>
            )}
            <Button onClick={runImport} disabled={(archive ? !serverSide : !preview) || !sourceId || !airportId} loading={busy} icon={<Upload className="size-4" aria-hidden />}>
              {t('admin.imports.run')}
            </Button>
          </div>
        </Card>
        <Card className="p-4 lg:col-span-2">
          <CardHeader title={t('admin.imports.preview')} />
          {archive ? (
            <div className="mt-3 text-sm" data-testid="imdf-preview">
              <p className="flex items-center gap-2 font-medium">
                <FileArchive className="size-4 shrink-0 text-muted" aria-hidden />
                {t('admin.imports.imdf.title')}
              </p>
              <p className="mt-1 break-all font-mono text-xs text-muted">{archive.name}</p>
              {archivePreview?.imdf && (
                <>
                  <p className="mt-2 text-xs text-muted">{t('admin.imports.imdf.previewHint')}</p>
                  <KeyValue
                    className="mt-2"
                    rows={[
                      { label: t('admin.imports.imdf.venue'), value: archivePreview.imdf.venue.name ? lt(archivePreview.imdf.venue.name, locale) : '—' },
                      { label: t('admin.imports.imdf.exportedBy'), value: archivePreview.imdf.manifest.generatedBy ?? '—' },
                      { label: t('admin.imports.imdf.floors'), value: archivePreview.imdf.floors.map((f) => `${f.shortLabel} · ${f.name ? lt(f.name, locale) : f.floorId}`).join(', ') || '—' },
                      { label: t('admin.imports.imdf.shapes'), value: archivePreview.featuresImported },
                      { label: t('admin.imports.imdf.zones'), value: archivePreview.zonesImported },
                      { label: t('admin.imports.imdf.floorsToCreate'), value: archivePreview.floorsCreated.join(', ') || '—' },
                      { label: t('admin.imports.imdf.candidates'), value: candidateKinds(archivePreview.candidateCounts) },
                    ]}
                  />
                  {reviewList(archivePreview.imdf)}
                  {Object.keys(archivePreview.imdf.skipped).length > 0 && (
                    <details className="mt-2 text-xs text-muted">
                      <summary>{t('admin.imports.imdf.notConverted')}</summary>
                      <ul className="mt-1 list-disc pl-4 font-mono">
                        {Object.entries(archivePreview.imdf.skipped).map(([group, counts]) => (
                          <li key={group}>
                            {group}: {Object.entries(counts).map(([category, n]) => `${category} (${n})`).join(', ')}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {warningList(archivePreview.warnings)}
                </>
              )}
            </div>
          ) : !preview ? (
            <div className="mt-3 flex flex-col items-center gap-2 rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">
              <FileUp className="size-6" aria-hidden />
              {t('admin.imports.chooseFile')}
            </div>
          ) : (
            <div className="mt-3">
              <KeyValue
                rows={[
                  { label: t('admin.imports.features', { count: total }), value: '' },
                  { label: t('admin.imports.points'), value: preview.points },
                  { label: t('admin.imports.polygons'), value: preview.polygons },
                  { label: t('admin.imports.lines'), value: preview.lines },
                  { label: t('admin.imports.otherGeometry'), value: preview.other },
                  { label: t('admin.imports.properties'), value: <span className="break-all font-mono text-xs">{preview.properties.join(', ') || '—'}</span> },
                ]}
              />
            </div>
          )}
          {result && (
            <div className="mt-4 rounded-xl border border-success/30 bg-success/10 p-3 text-sm">
              <p className="font-medium text-success">{t('admin.imports.success')}</p>
              <KeyValue
                className="mt-2"
                rows={[
                  { label: t('admin.imports.imported'), value: result.featuresImported },
                  { label: t('admin.imports.skippedLabel'), value: result.featuresSkipped },
                  { label: t('admin.imports.zonesImported'), value: result.zonesImported ?? 0 },
                  { label: t('admin.imports.floorsCreated'), value: result.floorsCreated.join(', ') || '—' },
                  ...(result.format === 'imdf' ? [{ label: t('admin.imports.imdf.candidates'), value: candidateKinds(result.candidateCounts) }] : []),
                ]}
              />
              {result.format === 'imdf' && reviewList(result.imdf)}
              {warningList(result.warnings)}
              {result.format === 'imdf' ? (
                <div className="mt-3 flex flex-col items-start gap-2">
                  <p className="text-xs">{t('admin.imports.imdf.nextSteps')}</p>
                  <div className="flex flex-wrap gap-2">
                    {result.candidates && (
                      <Button size="sm" variant="outline" onClick={() => downloadGeoJSON(`${archiveBase}.candidates.geojson`, result.candidates)} icon={<Download className="size-3.5" aria-hidden />}>
                        {t('admin.imports.imdf.downloadCandidates')}
                      </Button>
                    )}
                    <AppLink href={routes.admin.editor(airportId, { candidates: result.importId })} className="inline-flex items-center rounded-lg px-2 py-1 text-xs font-medium text-brand-ink underline">
                      {t('admin.imports.imdf.openWithCandidates')} →
                    </AppLink>
                  </div>
                </div>
              ) : (
                <AppLink href={routes.admin.editor(airportId)} className="mt-2 inline-block text-xs font-medium text-brand-ink underline">
                  {t('admin.common.openEditor')} →
                </AppLink>
              )}
            </div>
          )}
        </Card>
      </div>
      <section className="mt-6">
        <h3 className="mb-2 text-sm font-semibold">{t('admin.imports.history')}</h3>
        <ErrorNotice error={imports.error} />
        <DataTable
          dense
          rows={imports.data ?? []}
          rowKey={(r) => r.importId}
          empty={t('admin.imports.noImports')}
          columns={[
            { key: 'at', label: t('admin.common.date'), render: (r) => <span className="whitespace-nowrap text-muted">{fmt(r.createdAt)}</span> },
            { key: 'airport', label: t('admin.common.airport'), render: (r) => <span className="font-mono">{r.airportId}</span> },
            { key: 'file', label: t('admin.common.file'), render: (r) => r.fileName },
            { key: 'format', label: t('admin.imports.formatLabel'), render: (r) => <Badge tone="neutral">{t(`admin.imports.format.${r.format === 'imdf' ? 'imdf' : 'geojson'}`)}</Badge> },
            { key: 'source', label: t('admin.imports.source'), render: (r) => sources.data?.find((s) => s.id === r.sourceId || s.id === r.sourceRef)?.name ?? r.sourceRef ?? r.sourceId },
            { key: 'count', label: t('admin.imports.preview'), render: (r) => `${r.featuresImported} / ${t('admin.imports.skipped', { count: r.featuresSkipped })}` },
            { key: 'status', label: t('common.labels.status'), render: (r) => <Badge tone={STATUS_TONE[r.status]}>{t(`admin.imports.status.${r.status}`)}</Badge> },
            {
              key: 'candidates',
              label: t('admin.imports.imdf.candidates'),
              render: (r) =>
                r.format === 'imdf' ? (
                  <AppLink href={routes.admin.editor(r.airportId, { candidates: r.importId })} className="whitespace-nowrap text-xs font-medium text-brand-ink underline">
                    {Object.values(r.candidateCounts ?? {}).reduce((a, b) => a + b, 0)} →
                  </AppLink>
                ) : (
                  '—'
                ),
            },
          ]}
        />
      </section>
    </AdminShell>
  );
}
