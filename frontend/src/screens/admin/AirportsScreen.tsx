'use client';

import { Building2, PenTool, Plus, ShieldCheck, History } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { CoverageBadge, FictionalBadge } from '@/components/layout/Badges';
import { Badge, Button, Card, CardHeader, Disclosure, Input, KeyValue, SearchInput, Select, Sheet, Switch } from '@/components/ui';
import { useAdmin, useAdminQuery } from '@/lib/admin/context';
import { addFloor } from '@/lib/admin/draft';
import { searchAirports } from '@/lib/data/search';
import type { AirportRecord, Locale, MapPackage, MappingStatus, Terminal } from '@/lib/map-package/types';
import { lt } from '@/lib/map-package/types';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { AdminShell } from './AdminShell';
import { DataTable, ErrorNotice, Loading, PageHeader, STATUS_TONE, useAction, useAdminAirports, useFormatDate } from './shared';

const MAPPING_STATUSES: MappingStatus[] = ['basic_information', 'mapping_in_progress', 'partially_mapped', 'fully_mapped_verified', 'navigation_unavailable'];

function blankAirport(): AirportRecord {
  return {
    id: '',
    iata: '',
    alternateIata: [],
    icao: null,
    name: '',
    localName: null,
    city: '',
    country: '',
    countryCode: '',
    coordinates: [0, 0],
    timezone: 'UTC',
    website: null,
    terminals: [],
    mappingStatus: 'basic_information',
    navigationAvailable: false,
    fictional: false,
    operatingStatus: 'unverified',
    size: null,
    mapVersion: null,
    lastVerifiedAt: null,
    licensing: { status: 'pending' },
    notice: null,
    sources: [],
  };
}

function AirportForm({ value, onChange, isNew }: { value: AirportRecord; onChange: (a: AirportRecord) => void; isNew?: boolean }) {
  const t = useTranslations();
  const set = <K extends keyof AirportRecord>(k: K, v: AirportRecord[K]) => onChange({ ...value, [k]: v });
  const num = (s: string, idx: 0 | 1) => {
    const n = Number.parseFloat(s);
    if (Number.isNaN(n)) return;
    const c: [number, number] = [value.coordinates[0], value.coordinates[1]];
    c[idx] = n;
    set('coordinates', c);
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Input label={t('admin.airports.fields.iata')} value={value.iata} onChange={(e) => set('iata', e.target.value.toUpperCase().slice(0, 3))} required maxLength={3} disabled={!isNew} />
      <Input label={t('admin.airports.fields.icao')} value={value.icao ?? ''} onChange={(e) => set('icao', e.target.value.toUpperCase().slice(0, 4) || null)} maxLength={4} />
      <Input label={t('admin.airports.fields.name')} value={value.name} onChange={(e) => set('name', e.target.value)} required className="sm:col-span-2" />
      <Input label={t('admin.airports.fields.localName')} value={value.localName ?? ''} onChange={(e) => set('localName', e.target.value || null)} className="sm:col-span-2" />
      <Input label={t('admin.airports.fields.city')} value={value.city} onChange={(e) => set('city', e.target.value)} required />
      <Input label={t('admin.airports.fields.country')} value={value.country} onChange={(e) => set('country', e.target.value)} required />
      <Input label={t('admin.airports.fields.countryCode')} value={value.countryCode} onChange={(e) => set('countryCode', e.target.value.toUpperCase().slice(0, 2))} maxLength={2} required />
      <Input label={t('admin.airports.fields.timezone')} value={value.timezone} onChange={(e) => set('timezone', e.target.value)} required />
      <Input label={t('admin.airports.fields.latitude')} type="number" step="any" min={-90} max={90} value={value.coordinates[1]} onChange={(e) => num(e.target.value, 1)} required />
      <Input label={t('admin.airports.fields.longitude')} type="number" step="any" min={-180} max={180} value={value.coordinates[0]} onChange={(e) => num(e.target.value, 0)} required />
      <Input label={t('admin.airports.fields.website')} type="url" value={value.website ?? ''} onChange={(e) => set('website', e.target.value || null)} className="sm:col-span-2" />
      <Select label={t('admin.airports.fields.mappingStatus')} value={value.mappingStatus} onChange={(e) => set('mappingStatus', e.target.value as MappingStatus)} options={MAPPING_STATUSES.map((s) => ({ value: s, label: t(`coverage.${s}.label`) }))} />
      <div className="flex items-end">
        <Switch checked={value.fictional} onChange={(v) => onChange({ ...value, fictional: v, operatingStatus: v ? 'fictional' : value.operatingStatus === 'fictional' ? 'unverified' : value.operatingStatus })} label={t('admin.airports.fields.fictional')} />
      </div>
      {value.fictional && <p className="text-xs text-muted sm:col-span-2">{t('admin.airports.fictionalNotice')}</p>}
    </div>
  );
}

export function AdminAirportsScreen() {
  const t = useTranslations();
  const airports = useAdminAirports();
  const { provider } = useAdmin();
  const { run, busy } = useAction();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<AirportRecord>(blankAirport);

  const rows = useMemo(() => {
    const list = airports.data ?? [];
    return query.trim() ? searchAirports(list, query, 500) : [...list].sort((a, b) => (a.fictional === b.fictional ? a.name.localeCompare(b.name) : a.fictional ? -1 : 1));
  }, [airports.data, query]);

  const save = async () => {
    const rec: AirportRecord = { ...draft, id: draft.id || draft.iata.toLowerCase() };
    const saved = await run(() => provider.saveAirport(rec), t('admin.airports.saved'));
    if (saved) {
      setCreating(false);
      setDraft(blankAirport());
      airports.refresh();
    }
  };

  return (
    <AdminShell title={t('admin.airports.title')}>
      <PageHeader
        title={t('admin.airports.title')}
        subtitle={t('admin.airports.intro')}
        actions={
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
            {t('admin.airports.create')}
          </Button>
        }
      />
      <div className="mb-3 max-w-md">
        <SearchInput value={query} onChange={setQuery} placeholder={t('home.searchPlaceholder')} />
      </div>
      <ErrorNotice error={airports.error} />
      {airports.loading && !airports.data ? (
        <Loading />
      ) : (
        <DataTable
          rows={rows}
          rowKey={(a) => a.id}
          empty={t('admin.airports.noAirports')}
          columns={[
            { key: 'iata', label: t('admin.airports.fields.iata'), render: (a) => <span className="font-mono font-semibold">{a.iata}</span>, className: 'w-20' },
            {
              key: 'name',
              label: t('admin.airports.fields.name'),
              render: (a) => (
                <div className="flex flex-col">
                  <AppLink href={routes.admin.airport(a.id)} className="font-medium text-brand-ink hover:underline">
                    {a.name}
                  </AppLink>
                  <span className="text-xs text-muted">
                    {a.city}, {a.country}
                  </span>
                </div>
              ),
            },
            { key: 'status', label: t('admin.airports.fields.mappingStatus'), render: (a) => <CoverageBadge status={a.mappingStatus} short /> },
            {
              key: 'flags',
              label: t('common.labels.status'),
              render: (a) => (
                <div className="flex flex-wrap gap-1">
                  {a.fictional && <FictionalBadge />}
                  {a.navigationAvailable && <Badge tone="success">{t('admin.airports.navigationOn')}</Badge>}
                  {a.mapVersion && <Badge>{`v${a.mapVersion}`}</Badge>}
                </div>
              ),
            },
            {
              key: 'actions',
              label: t('admin.common.actions'),
              className: 'text-right',
              render: (a) => (
                <div className="flex justify-end gap-1">
                  <AppLink href={routes.admin.editor(a.id)} className="rounded-lg p-2 text-muted hover:bg-card-2 hover:text-fg" aria-label={t('admin.nav.editor')} title={t('admin.nav.editor')}>
                    <PenTool className="size-4" aria-hidden />
                  </AppLink>
                  <AppLink href={routes.admin.validation(a.id)} className="rounded-lg p-2 text-muted hover:bg-card-2 hover:text-fg" aria-label={t('admin.nav.validation')} title={t('admin.nav.validation')}>
                    <ShieldCheck className="size-4" aria-hidden />
                  </AppLink>
                  <AppLink href={routes.admin.versions(a.id)} className="rounded-lg p-2 text-muted hover:bg-card-2 hover:text-fg" aria-label={t('admin.nav.versions')} title={t('admin.nav.versions')}>
                    <History className="size-4" aria-hidden />
                  </AppLink>
                </div>
              ),
            },
          ]}
        />
      )}

      <Sheet open={creating} onClose={() => setCreating(false)} title={t('admin.airports.create')} side="right">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <AirportForm value={draft} onChange={setDraft} isNew />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setCreating(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button type="submit" loading={busy}>
              {t('common.actions.save')}
            </Button>
          </div>
        </form>
      </Sheet>
    </AdminShell>
  );
}

function addTerminal(pkg: MapPackage, code: string, name: string): MapPackage {
  const [lon, lat] = pkg.airport.coordinates;
  const d = 0.0015;
  const term: Terminal = {
    id: `t_${code.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    code,
    name: { en: name },
    description: null,
    floorIds: pkg.floors.map((f) => f.id),
    bounds: [
      [lon - d, lat - d],
      [lon + d, lat + d],
    ],
  };
  return { ...pkg, terminals: [...pkg.terminals, term], airport: { ...pkg.airport, terminals: [...pkg.airport.terminals, code] } };
}

export function AdminAirportDetailScreen({ airportId }: { airportId: string }) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const fmt = useFormatDate();
  const { provider } = useAdmin();
  const { run, busy } = useAction();
  const airport = useAdminQuery(`airport:${airportId}`, (p) => p.getAirport(airportId));
  const draft = useAdminQuery(`draft:${airportId}`, (p) => p.getDraft(airportId));
  const [form, setForm] = useState<AirportRecord | null>(null);
  const [terminalCode, setTerminalCode] = useState('');
  const [terminalName, setTerminalName] = useState('');
  const [floorLevel, setFloorLevel] = useState('1');
  const [floorName, setFloorName] = useState('');

  useEffect(() => {
    if (airport.data) setForm(airport.data);
  }, [airport.data]);

  const pkg = draft.data;
  const saveAirport = async () => {
    if (!form) return;
    const saved = await run(() => provider.saveAirport(form), t('admin.airports.saved'));
    if (saved) airport.refresh();
  };
  const createDraft = async () => {
    const d = await run(() => provider.createDraft(airportId), t('admin.common.draftCreated'));
    if (d) draft.refresh();
  };
  const saveDraft = async (next: MapPackage, message: string) => {
    const saved = await run(() => provider.saveDraft(airportId, next), message);
    if (saved) draft.refresh();
  };

  if (airport.loading && !airport.data) {
    return (
      <AdminShell title={t('admin.airports.title')}>
        <Loading />
      </AdminShell>
    );
  }
  if (!airport.data || !form) {
    return (
      <AdminShell title={t('admin.airports.title')}>
        <ErrorNotice error={airport.error ?? new Error(t('errors.notFound'))} />
      </AdminShell>
    );
  }
  const a = airport.data;

  return (
    <AdminShell title={`${a.iata} · ${a.name}`} subtitle={`${a.city}, ${a.country}`}>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {a.name}
            <CoverageBadge status={a.mappingStatus} short />
            {a.fictional && <FictionalBadge />}
          </span>
        }
        subtitle={a.fictional ? t('admin.airports.fictionalNotice') : undefined}
        actions={
          <>
            <AppLink href={routes.admin.editor(a.id)}>
              <Button variant="outline" icon={<PenTool className="size-4" aria-hidden />}>
                {t('admin.common.openEditor')}
              </Button>
            </AppLink>
            <AppLink href={routes.admin.validation(a.id)}>
              <Button variant="outline" icon={<ShieldCheck className="size-4" aria-hidden />}>
                {t('admin.nav.validation')}
              </Button>
            </AppLink>
            <AppLink href={routes.admin.versions(a.id)}>
              <Button variant="outline" icon={<History className="size-4" aria-hidden />}>
                {t('admin.nav.versions')}
              </Button>
            </AppLink>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="p-4 lg:col-span-3">
          <CardHeader title={t('admin.airports.edit')} />
          <form
            className="mt-3 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void saveAirport();
            }}
          >
            <AirportForm value={form} onChange={setForm} />
            <KeyValue
              rows={[
                { label: t('common.labels.version'), value: a.mapVersion ?? '—' },
                { label: t('admin.airports.navigationOn'), value: a.navigationAvailable ? t('common.labels.yes') : t('common.labels.no') },
                { label: t('admin.sources.fields.verifiedAt'), value: fmt(a.lastVerifiedAt, false) },
                { label: t('common.labels.license'), value: a.licensing ? <Badge tone={a.licensing.status === 'cleared' ? 'success' : a.licensing.status === 'blocked' ? 'danger' : a.licensing.status === 'pending' ? 'warning' : 'neutral'}>{t(`admin.licensing.${a.licensing.status}`)}</Badge> : '—' },
              ]}
            />
            <div className="flex justify-end">
              <Button type="submit" loading={busy}>
                {t('common.actions.save')}
              </Button>
            </div>
          </form>
        </Card>

        <Card className="p-4 lg:col-span-2">
          <CardHeader title={t('admin.airports.mapPackage')} subtitle={pkg ? `${t('admin.versions.draft')} ${pkg.version.version}` : undefined} />
          <ErrorNotice error={draft.error} />
          {draft.loading && !pkg ? (
            <Loading />
          ) : !pkg ? (
            <div className="mt-3 flex flex-col gap-3">
              <p className="text-sm text-muted">{t('admin.airports.noMapData')}</p>
              <Button onClick={createDraft} loading={busy} icon={<Plus className="size-4" aria-hidden />} className="w-fit">
                {t('admin.common.createDraft')}
              </Button>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-3">
              <KeyValue
                rows={[
                  { label: t('admin.airports.terminals'), value: pkg.terminals.length },
                  { label: t('admin.airports.floors'), value: pkg.floors.length },
                  { label: t('admin.airports.gates'), value: pkg.gates.length },
                  { label: t('admin.airports.facilities'), value: pkg.facilities.length },
                  { label: t('admin.editor.layers.nodes'), value: pkg.nodes.length },
                  { label: t('admin.editor.layers.edges'), value: pkg.edges.length },
                  { label: t('map.legend.checkpoint'), value: pkg.checkpoints.length },
                  { label: t('common.labels.source'), value: pkg.version.sources.length },
                ]}
              />
              <div className="rounded-xl border border-line">
                <Disclosure summary={`${t('admin.airports.terminals')} (${pkg.terminals.length})`}>
                  <ul className="flex flex-col gap-1 text-sm">
                    {pkg.terminals.map((term) => (
                      <li key={term.id} className="flex items-center justify-between gap-2">
                        <span>
                          <span className="font-mono font-semibold">{term.code}</span> · {lt(term.name, locale)}
                        </span>
                        <span className="text-xs text-muted">{term.floorIds.join(', ')}</span>
                      </li>
                    ))}
                  </ul>
                  <form
                    className="mt-3 flex flex-wrap items-end gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!terminalCode.trim()) return;
                      void saveDraft(addTerminal(pkg, terminalCode.trim().toUpperCase(), terminalName.trim() || `Terminal ${terminalCode.trim().toUpperCase()}`), t('admin.editor.saved'));
                      setTerminalCode('');
                      setTerminalName('');
                    }}
                  >
                    <Input label={t('admin.airports.terminalCode')} value={terminalCode} onChange={(e) => setTerminalCode(e.target.value)} placeholder="B" className="w-24" />
                    <Input label={t('common.labels.name')} value={terminalName} onChange={(e) => setTerminalName(e.target.value)} placeholder="Terminal B" className="min-w-40 flex-1" />
                    <Button type="submit" size="sm" variant="outline" loading={busy}>
                      {t('admin.airports.addTerminal')}
                    </Button>
                  </form>
                </Disclosure>
                <Disclosure summary={`${t('admin.airports.floors')} (${pkg.floors.length})`}>
                  <ul className="flex flex-col gap-1 text-sm">
                    {[...pkg.floors]
                      .sort((x, y) => y.level - x.level)
                      .map((f) => (
                        <li key={f.id} className="flex items-center justify-between gap-2">
                          <span>
                            <span className="font-mono font-semibold">{f.code}</span> · {lt(f.name, locale)}
                          </span>
                          <span className="text-xs text-muted">{t('common.labels.level', { level: f.level })}</span>
                        </li>
                      ))}
                  </ul>
                  <form
                    className="mt-3 flex flex-wrap items-end gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const level = Number.parseInt(floorLevel, 10);
                      if (Number.isNaN(level) || pkg.floors.some((f) => f.level === level)) return;
                      void saveDraft(addFloor(pkg, level, floorName.trim() ? { en: floorName.trim() } : undefined), t('admin.editor.newFloorAdded'));
                      setFloorName('');
                    }}
                  >
                    <Input label={t('admin.editor.floorLevel')} type="number" value={floorLevel} onChange={(e) => setFloorLevel(e.target.value)} className="w-24" />
                    <Input label={t('admin.editor.floorName')} value={floorName} onChange={(e) => setFloorName(e.target.value)} className="min-w-40 flex-1" />
                    <Button type="submit" size="sm" variant="outline" loading={busy}>
                      {t('admin.airports.addFloor')}
                    </Button>
                  </form>
                </Disclosure>
                <Disclosure summary={`${t('admin.airports.gates')} (${pkg.gates.length})`}>
                  {pkg.gates.length === 0 ? (
                    <p className="text-sm text-muted">{t('admin.airports.gatesHint')}</p>
                  ) : (
                    <ul className="grid grid-cols-2 gap-1 text-sm sm:grid-cols-3">
                      {[...pkg.gates]
                        .sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }))
                        .map((g) => (
                          <li key={g.id} className="flex items-center gap-2">
                            <span className="font-mono font-semibold">{g.code}</span>
                            <span className="text-xs text-muted">{g.floorId}</span>
                            <Badge tone={STATUS_TONE[g.status] ?? 'neutral'}>{g.status === 'unknown' ? t('common.labels.unknown') : g.status === 'open' ? t('common.labels.open') : t('common.labels.closed')}</Badge>
                          </li>
                        ))}
                    </ul>
                  )}
                </Disclosure>
                <Disclosure summary={`${t('admin.airports.facilities')} (${pkg.facilities.length})`}>
                  {pkg.facilities.length === 0 ? (
                    <p className="text-sm text-muted">{t('admin.airports.facilitiesHint')}</p>
                  ) : (
                    <ul className="flex flex-col gap-1 text-sm">
                      {pkg.facilities.map((f) => (
                        <li key={f.id} className="flex items-center justify-between gap-2">
                          <span className="truncate">{lt(f.name, locale)}</span>
                          <span className="shrink-0 text-xs text-muted">
                            {t(`facilities.categories.${f.category}`)} · {f.floorId}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Disclosure>
              </div>
              <AppLink href={routes.admin.editor(a.id)} className="text-sm font-medium text-brand-ink hover:underline">
                {t('admin.common.openEditor')} →
              </AppLink>
            </div>
          )}
        </Card>
      </div>
      <div className="mt-4 flex items-center gap-2 text-xs text-muted">
        <Building2 className="size-3.5" aria-hidden />
        {t('admin.common.id')}: <span className="font-mono">{a.id}</span>
      </div>
    </AdminShell>
  );
}
