'use client';

import { FileUp, Upload } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { Badge, Button, Card, CardHeader, Input, KeyValue, Select } from '@/components/ui';
import { useAdmin, useAdminQuery } from '@/lib/admin/context';
import type { ImportResult } from '@/lib/admin/types';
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
  const [fileError, setFileError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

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
    if (!file) return;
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

  const runImport = async () => {
    if (!preview || !airportId || !sourceId) return;
    const r = await run(() => provider.importGeoJSON({ airportId, sourceId, floorProperty, kindProperty, mode, terminalId: terminalId || undefined, geojson: preview.collection, fileName: preview.name }), t('admin.imports.success'));
    if (r) {
      setResult(r);
      imports.refresh();
    }
  };

  const total = preview ? preview.points + preview.polygons + preview.lines + preview.other : 0;
  const propertyOptions = (preview?.properties ?? []).map((p) => ({ value: p, label: p }));

  return (
    <AdminShell title={t('admin.imports.title')}>
      <PageHeader title={t('admin.imports.title')} subtitle={t('admin.imports.formats')} />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="p-4 lg:col-span-3">
          <CardHeader title={t('admin.imports.upload')} subtitle={t('admin.imports.pointsAsNodes')} />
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
            <Field label={t('admin.imports.chooseFile')} hint={preview ? preview.name : undefined}>
              <input type="file" accept=".geojson,.json,application/geo+json,application/json" onChange={(e) => onFile(e.target.files?.[0])} className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand/10 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-ink" />
            </Field>
            <Select label={t('admin.imports.mode')} value={mode} onChange={(e) => setMode(e.target.value as 'merge' | 'replace')} options={[{ value: 'merge', label: t('admin.imports.modeMerge') }, { value: 'replace', label: t('admin.imports.modeReplace') }]} />
            {fileError && <p className="text-sm text-danger sm:col-span-2">{fileError}</p>}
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
            <Button onClick={runImport} disabled={!preview || !sourceId || !airportId} loading={busy} icon={<Upload className="size-4" aria-hidden />}>
              {t('admin.imports.run')}
            </Button>
          </div>
        </Card>
        <Card className="p-4 lg:col-span-2">
          <CardHeader title={t('admin.imports.preview')} />
          {!preview ? (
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
                  { label: t('admin.imports.floorsCreated'), value: result.floorsCreated.join(', ') || '—' },
                ]}
              />
              {result.warnings.length > 0 && (
                <details className="mt-2 text-xs text-muted">
                  <summary>{t('admin.imports.warnings')} ({result.warnings.length})</summary>
                  <ul className="mt-1 list-disc pl-4">
                    {result.warnings.slice(0, 30).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </details>
              )}
              <AppLink href={routes.admin.editor(airportId)} className="mt-2 inline-block text-xs font-medium text-brand-ink underline">
                {t('admin.common.openEditor')} →
              </AppLink>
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
            { key: 'source', label: t('admin.imports.source'), render: (r) => sources.data?.find((s) => s.id === r.sourceId)?.name ?? r.sourceId },
            { key: 'count', label: t('admin.imports.preview'), render: (r) => `${r.featuresImported} / ${t('admin.imports.skipped', { count: r.featuresSkipped })}` },
            { key: 'status', label: t('common.labels.status'), render: (r) => <Badge tone={STATUS_TONE[r.status]}>{t(`admin.imports.status.${r.status}`)}</Badge> },
          ]}
        />
      </section>
    </AdminShell>
  );
}
