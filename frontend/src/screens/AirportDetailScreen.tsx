'use client';

import { Download, ExternalLink, Heart, Info, Map as MapIcon, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import { AppShell } from '@/components/layout/AppShell';
import { CoverageBadge, FictionalBadge } from '@/components/layout/Badges';
import { Badge, Button, Card, EmptyState, KeyValue, Section, Spinner, useToast } from '@/components/ui';
import { analytics } from '@/lib/analytics';
import { useAirport, useAirportData, useCoverage, useMapPackage } from '@/lib/data/context';
import { offlineStore, type StoredPackageMeta } from '@/lib/data/offline-store';
import { lt } from '@/lib/map-package/types';
import { useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { useFavorites } from '@/lib/state/favorites';
import { usePreferences } from '@/lib/state/preferences';

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function AirportDetailScreen({ iata }: { iata: string }) {
  const t = useTranslations();
  const router = useAppRouter();
  const locale = router.locale;
  const toast = useToast();
  const provider = useAirportData();
  const { data: airport, loading } = useAirport(iata);
  const { data: coverage } = useCoverage(iata);
  const { data: pkg } = useMapPackage(iata);
  const isSaved = useFavorites((s) => s.isAirportSaved);
  const toggleAirport = useFavorites((s) => s.toggleAirport);
  const addRecent = usePreferences((s) => s.addRecentAirport);
  const [stored, setStored] = useState<StoredPackageMeta | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (airport) addRecent(airport.iata);
  }, [airport, addRecent]);
  useEffect(() => {
    offlineStore.list().then((all) => setStored(all.find((m) => m.iata === iata.toUpperCase()) ?? null));
  }, [iata]);
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  if (loading && !airport) {
    return (
      <AppShell title={t('airports.title')} back={routes.airports()}>
        <Spinner />
      </AppShell>
    );
  }
  if (!airport) {
    return (
      <AppShell title={t('airports.title')} back={routes.airports()}>
        <EmptyState title={t('errors.notFound')} />
      </AppShell>
    );
  }

  const saved = isSaved(airport.iata);
  const localTime = (() => {
    try {
      return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: airport.timezone }).format(now);
    } catch {
      return null;
    }
  })();
  const sources = pkg?.version.sources ?? airport.sources ?? [];

  const download = async () => {
    setBusy(true);
    const p = await provider.downloadPackage(airport.iata);
    if (p) {
      const meta = await offlineStore.save(p);
      if (meta) analytics.downloaded();
      setStored(meta);
      toast(meta ? t('pwa.offlineReady') : t('errors.generic'), meta ? 'success' : 'danger');
    } else toast(t('errors.mapUnavailable'), 'danger');
    setBusy(false);
  };
  const remove = async () => {
    await offlineStore.remove(airport.iata);
    setStored(null);
  };

  return (
    <AppShell
      title={airport.name}
      back={routes.airports()}
      actions={
        <button type="button" className="tap flex items-center justify-center rounded-xl text-muted hover:text-danger" aria-pressed={saved} aria-label={saved ? t('airports.detail.unsaveAirport') : t('airports.detail.saveAirport')} onClick={() => toggleAirport(airport.iata)}>
          <Heart className="size-5" fill={saved ? 'currentColor' : 'none'} aria-hidden />
        </button>
      }
    >
      <div className="flex flex-col gap-5">
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-2">
            <CoverageBadge status={airport.mappingStatus} />
            {airport.fictional && <FictionalBadge />}
            <Badge tone="neutral">{airport.iata}</Badge>
            {airport.icao && <Badge tone="neutral">{airport.icao}</Badge>}
          </div>
          <h2 className="mt-3 text-2xl font-bold tracking-tight">{airport.name}</h2>
          {airport.localName && airport.localName !== airport.name && <p className="text-sm text-muted">{airport.localName}</p>}
          <p className="text-muted">
            {airport.city}, {airport.country}
          </p>
          {airport.fictional && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-violet-500/10 p-3 text-sm">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t('airports.detail.fictionalNotice')}
            </p>
          )}
          {!airport.navigationAvailable && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-card-2 p-3 text-sm text-muted">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t('airports.detail.basicInfoNotice')}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button icon={<MapIcon className="size-4" aria-hidden />} onClick={() => router.push(routes.map(airport.iata))} disabled={!airport.navigationAvailable && !pkg}>
              {t('airports.detail.openMap')}
            </Button>
            {(pkg || airport.navigationAvailable) &&
              (stored ? (
                <Button variant="outline" icon={<Trash2 className="size-4" aria-hidden />} onClick={remove}>
                  {t('airports.detail.deleteMap')}
                </Button>
              ) : (
                <Button variant="outline" icon={<Download className="size-4" aria-hidden />} loading={busy} onClick={download}>
                  {t('airports.detail.downloadMap')}
                </Button>
              ))}
          </div>
          {stored && (
            <p className="mt-2 text-xs text-success">
              {t('airports.detail.downloaded', { size: formatBytes(stored.sizeBytes) })} · {t('airports.detail.offlineReady')}
            </p>
          )}
        </Card>

        <Section title={t('airports.detail.about')}>
          <Card className="px-4">
            <KeyValue
              rows={[
                { label: t('airports.detail.terminals'), value: pkg ? pkg.terminals.map((x) => lt(x.name, locale)).join(', ') : airport.terminals.join(', ') },
                { label: t('airports.detail.timezone'), value: airport.timezone },
                { label: t('airports.detail.localTime'), value: localTime },
                { label: t('airports.detail.operatingStatus'), value: t(`airports.operatingStatus.${airport.operatingStatus}`) },
                {
                  label: t('airports.detail.website'),
                  value: airport.website ? (
                    <a href={airport.website} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-brand-ink">
                      {airport.website.replace(/^https?:\/\//, '')} <ExternalLink className="size-3.5" aria-hidden />
                    </a>
                  ) : null,
                },
              ]}
            />
          </Card>
        </Section>

        <Section title={t('airports.detail.coverage')}>
          <Card className="px-4">
            <KeyValue
              rows={[
                { label: t('common.labels.status'), value: <CoverageBadge status={coverage?.mappingStatus ?? airport.mappingStatus} /> },
                { label: t('airports.indoorNavigation'), value: coverage?.navigationAvailable ? t('airports.available') : t('airports.unavailable') },
                { label: t('airports.detail.mapVersion'), value: coverage?.mapVersion ?? airport.mapVersion ?? t('common.labels.notAvailable') },
                { label: t('airports.detail.lastVerified'), value: coverage?.lastVerifiedAt ? new Date(coverage.lastVerifiedAt).toLocaleDateString(locale) : t('airports.detail.neverVerified') },
                { label: t('airports.detail.licensingStatus'), value: t(`airports.licensing.${airport.licensing?.status ?? 'not_applicable'}`) },
                ...(coverage?.counts
                  ? [
                      { label: t('admin.airports.gates'), value: String(coverage.counts.gates) },
                      { label: t('admin.airports.facilities'), value: String(coverage.counts.facilities) },
                      { label: t('admin.airports.floors'), value: String(coverage.counts.floors) },
                    ]
                  : []),
              ]}
            />
            <p className="pb-3 text-xs text-muted">{t(`coverage.${coverage?.mappingStatus ?? airport.mappingStatus}.description`)}</p>
          </Card>
        </Section>

        <Section title={t('airports.detail.sources')}>
          {sources.length === 0 ? (
            <p className="px-1 text-sm text-muted">{t('airports.detail.noSources')}</p>
          ) : (
            <Card className="divide-y divide-line px-4">
              {sources.map((s) => (
                <div key={s.id} className="py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {s.url ? (
                        <a href={s.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-brand-ink">
                          {s.name} <ExternalLink className="size-3.5" aria-hidden />
                        </a>
                      ) : (
                        s.name
                      )}
                    </span>
                    <Badge tone="neutral">{s.license}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {t('common.labels.lastUpdated', { time: s.verifiedAt ? new Date(s.verifiedAt).toLocaleDateString(locale) : t('common.labels.unknown') })}
                    {s.attributionText ? ` · ${s.attributionText}` : ''}
                    {s.notes ? ` · ${s.notes}` : ''}
                  </p>
                </div>
              ))}
            </Card>
          )}
        </Section>
      </div>
    </AppShell>
  );
}
