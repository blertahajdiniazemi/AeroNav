'use client';

import { Download, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';
import { AppShell } from '@/components/layout/AppShell';
import { LOCALES } from '@/components/layout/LanguageSwitcher';
import { Badge, Button, Card, Input, KeyValue, SegmentedControl, Select, Switch, useToast } from '@/components/ui';
import { useAirportData, useAirports } from '@/lib/data/context';
import { offlineStore, type StoredPackageMeta } from '@/lib/data/offline-store';
import type { Locale } from '@/lib/map-package/types';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { useFavorites } from '@/lib/state/favorites';
import { usePreferences, type ThemePreference, type WalkingSpeed } from '@/lib/state/preferences';
import { useSession } from '@/lib/state/session';

export const APP_VERSION = '0.1.0-phase1';

export function SettingsScreen() {
  const t = useTranslations();
  const router = useAppRouter();
  const toast = useToast();
  const prefs = usePreferences();
  const provider = useAirportData();
  const { data: airports } = useAirports();
  const [downloads, setDownloads] = useState<StoredPackageMeta[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const refresh = () => offlineStore.list().then(setDownloads);
  useEffect(() => {
    refresh();
  }, []);

  const downloadable = (airports ?? []).filter((a) => a.navigationAvailable && !downloads.some((d) => d.iata === a.iata));

  const download = async (iata: string) => {
    setBusy(iata);
    const pkg = await provider.downloadPackage(iata);
    if (pkg) await offlineStore.save(pkg);
    await refresh();
    setBusy(null);
    toast(pkg ? t('pwa.offlineReady') : t('errors.mapUnavailable'), pkg ? 'success' : 'danger');
  };

  const clearAll = async () => {
    for (const d of downloads) await offlineStore.remove(d.iata);
    useFavorites.getState().clear();
    useSession.getState().clearRoute();
    prefs.reset();
    await refresh();
    setConfirmClear(false);
    toast(t('common.actions.done'), 'success');
  };

  return (
    <AppShell title={t('settings.title')}>
      <div className="flex flex-col gap-5">
        <Card className="p-4">
          <h2 className="font-semibold">{t('settings.language')}</h2>
          <p className="mb-2 text-xs text-muted">{t('settings.languageHint')}</p>
          <SegmentedControl<Locale>
            label={t('settings.language')}
            value={router.locale}
            onChange={(l) => {
              prefs.set('preferredLocale', l);
              router.setLocale(l);
            }}
            options={LOCALES.map((l) => ({ value: l, label: <span lang={l}>{t(`common.languages.${l}`)}</span> }))}
          />
          <h2 className="mt-4 font-semibold">{t('settings.appearance')}</h2>
          <SegmentedControl<ThemePreference>
            className="mt-2"
            label={t('common.theme.label')}
            value={prefs.theme}
            onChange={(v) => prefs.set('theme', v)}
            options={(['system', 'light', 'dark'] as ThemePreference[]).map((v) => ({ value: v, label: t(`common.theme.${v}`) }))}
          />
        </Card>

        <Card className="px-4 py-2">
          <h2 className="pt-2 font-semibold">{t('settings.accessibility.title')}</h2>
          <Switch label={t('settings.accessibility.largeText')} checked={prefs.largeText} onChange={(v) => prefs.set('largeText', v)} />
          <Switch label={t('settings.accessibility.highContrast')} checked={prefs.highContrast} onChange={(v) => prefs.set('highContrast', v)} />
          <Switch label={t('settings.accessibility.reducedMotion')} checked={prefs.reducedMotion} onChange={(v) => prefs.set('reducedMotion', v)} />
          <Switch label={t('settings.accessibility.colorBlind')} checked={prefs.colorBlind} onChange={(v) => prefs.set('colorBlind', v)} />
          <Switch label={t('settings.accessibility.voice')} description={typeof window !== 'undefined' && !('speechSynthesis' in window) ? t('settings.accessibility.voiceUnavailable') : undefined} checked={prefs.voice} onChange={(v) => prefs.set('voice', v)} />
          <p className="pb-2 text-xs text-muted">{t('settings.accessibility.screenReaderHint')}</p>
        </Card>

        <Card className="px-4 py-2">
          <h2 className="pt-2 font-semibold">{t('settings.navigation.title')}</h2>
          <div className="py-2">
            <Select
              label={t('settings.navigation.walkingSpeed')}
              value={prefs.walkingSpeed}
              onChange={(e) => prefs.set('walkingSpeed', e.target.value as WalkingSpeed)}
              options={(['slow', 'normal', 'fast'] as WalkingSpeed[]).map((v) => ({ value: v, label: t(`settings.navigation.speeds.${v}`) }))}
            />
          </div>
          <Switch label={t('settings.navigation.defaultAccessible')} checked={prefs.preferAccessible} onChange={(v) => prefs.set('preferAccessible', v)} />
          <Switch label={t('settings.navigation.avoidStairs')} checked={prefs.avoidStairs} onChange={(v) => prefs.set('avoidStairs', v)} />
          <Switch label={t('settings.navigation.avoidEscalators')} checked={prefs.avoidEscalators} onChange={(v) => prefs.set('avoidEscalators', v)} />
          <div className="py-2">
            <Input label={t('settings.navigation.safetyBuffer')} type="number" min={0} max={120} value={prefs.safetyBufferMin} onChange={(e) => prefs.set('safetyBufferMin', Math.max(0, Number(e.target.value) || 0))} />
          </div>
        </Card>

        <Card className="p-4">
          <h2 className="font-semibold">{t('settings.offline.title')}</h2>
          <p className="text-xs text-muted">{t('settings.offline.text')}</p>
          {downloads.length === 0 ? (
            <p className="mt-2 text-sm text-muted">{t('settings.offline.none')}</p>
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {downloads.map((d) => (
                <li key={d.iata} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{d.name}</p>
                    <p className="text-xs text-muted">
                      {t('settings.offline.version')} {d.version} · {t('settings.offline.size')} {(d.sizeBytes / 1024).toFixed(0)} KB · {t('settings.offline.downloadedAt')} {new Date(d.downloadedAt).toLocaleDateString(router.locale)}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => offlineStore.remove(d.iata).then(refresh)}>
                    {t('settings.offline.delete')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {downloadable.length > 0 && (
            <ul className="mt-2 divide-y divide-line border-t border-line">
              {downloadable.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="truncate">
                    {a.name} <span className="text-muted">· {a.iata}</span>
                  </span>
                  <Button size="sm" variant="secondary" icon={<Download className="size-4" aria-hidden />} loading={busy === a.iata} onClick={() => download(a.iata)}>
                    {t('settings.offline.download')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted">{t('settings.offline.storageNote')}</p>
        </Card>

        <Card className="px-4 py-2">
          <h2 className="pt-2 font-semibold">{t('settings.notifications.title')}</h2>
          <p className="text-xs text-muted">{t('settings.notifications.text')}</p>
          {(['gateChanges', 'boarding', 'delays', 'walkReminder'] as const).map((k) => (
            <Switch key={k} label={t(`settings.notifications.${k}`)} checked={prefs.notifications[k]} onChange={(v) => prefs.setNotification(k, v)} />
          ))}
          <p className="pb-2 text-xs text-muted">{t('settings.notifications.permissionNeeded')}</p>
        </Card>

        <Card className="px-4 py-2">
          <h2 className="pt-2 font-semibold">{t('settings.privacy.title')}</h2>
          <Switch label={t('settings.privacy.analytics')} description={t('settings.privacy.analyticsHint')} checked={prefs.analyticsOptIn} onChange={(v) => prefs.set('analyticsOptIn', v)} />
          <div className="flex flex-wrap items-center gap-2 py-2">
            {confirmClear ? (
              <>
                <p className="w-full text-sm text-muted">{t('settings.privacy.clearDataConfirm')}</p>
                <Button variant="danger" size="sm" onClick={clearAll}>
                  {t('common.actions.confirm')}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setConfirmClear(false)}>
                  {t('common.actions.cancel')}
                </Button>
              </>
            ) : (
              <Button variant="outline" size="sm" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setConfirmClear(true)}>
                {t('settings.privacy.clearData')}
              </Button>
            )}
            <AppLink href={routes.privacy()} className="text-sm font-semibold text-brand-ink">
              {t('settings.privacy.policy')}
            </AppLink>
          </div>
        </Card>

        <Card className="p-4">
          <h2 className="font-semibold">{t('settings.account.title')}</h2>
          <p className="text-xs text-muted">{t('settings.account.text')}</p>
          <div className="mt-2 flex items-center gap-2">
            <Badge tone="neutral">{t('settings.account.guest')}</Badge>
            <Badge tone="neutral">{t('common.labels.comingSoon')}</Badge>
          </div>
        </Card>

        <Card className="px-4">
          <h2 className="pt-4 font-semibold">{t('settings.about.title')}</h2>
          <KeyValue
            rows={[
              { label: t('common.labels.version'), value: t('settings.about.version', { version: APP_VERSION }) },
              { label: t('settings.about.dataSources'), value: t('settings.about.osm') },
            ]}
          />
          <nav className="flex flex-wrap gap-4 py-3 text-sm font-medium text-brand-ink" aria-label={t('settings.about.title')}>
            <AppLink href={routes.help()}>{t('settings.about.help')}</AppLink>
            <AppLink href={routes.privacy()}>{t('settings.about.privacy')}</AppLink>
            <AppLink href={routes.terms()}>{t('settings.about.terms')}</AppLink>
            <AppLink href={routes.admin.root()}>{t('settings.about.admin')}</AppLink>
          </nav>
        </Card>
      </div>
    </AppShell>
  );
}
