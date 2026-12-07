'use client';

import { ArrowLeft, Info, MapPinOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { FictionalBadge } from '@/components/layout/Badges';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { useResolvedTheme } from '@/components/layout/ThemeManager';
import { AirportMap } from '@/components/map/AirportMap';
import { FloorSelector } from '@/components/map/FloorSelector';
import { Legend } from '@/components/map/Legend';
import { MapControls } from '@/components/map/MapControls';
import type { AirportMapApi } from '@/components/map/useAirportMap';
import type { PlaceProperties } from '@/components/map/style';
import { PlaceDetails } from '@/components/navigation/PlaceDetails';
import { PlacePicker } from '@/components/navigation/PlacePicker';
import { RoutePanel } from '@/components/navigation/RoutePanel';
import { TurnByTurn } from '@/components/navigation/TurnByTurn';
import { Button, EmptyState, IconButton, Sheet, Spinner, Switch } from '@/components/ui';
import { analytics } from '@/lib/analytics';
import { useAirport, useMapPackage } from '@/lib/data/context';
import { lt } from '@/lib/map-package/types';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { collectPlaces, placeFromRef, placeToRef, refToToken, tokenToRef, type Place } from '@/lib/places';
import { computeRoute, distancesFrom } from '@/lib/routing';
import { WALKING_SPEED_MPS, usePreferences } from '@/lib/state/preferences';
import { useSession } from '@/lib/state/session';

export function MapScreen({ iata }: { iata: string }) {
  const t = useTranslations();
  const router = useAppRouter();
  const locale = router.locale;
  const theme = useResolvedTheme();
  const { data: pkg, loading } = useMapPackage(iata);
  const { data: airport } = useAirport(iata);
  const prefs = usePreferences();
  const session = useSession();
  const apiRef = useRef<AirportMapApi | null>(null);

  const [picker, setPicker] = useState<'start' | 'destination' | null>(null);
  const [selected, setSelected] = useState<Place | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showZones, setShowZones] = useState(true);
  const [showFacilities, setShowFacilities] = useState(true);
  const [showGates, setShowGates] = useState(true);

  // Bind the session to this airport (switching airports clears the previous route).
  useEffect(() => {
    session.setAirport(iata.toUpperCase());
    prefs.addRecentAirport(iata.toUpperCase());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iata]);

  // Apply deep-link parameters once the package is available (only when the session has no route yet).
  const appliedParams = useRef(false);
  useEffect(() => {
    if (!pkg || appliedParams.current) return;
    appliedParams.current = true;
    const from = tokenToRef(pkg, router.search.get('from'));
    const to = tokenToRef(pkg, router.search.get('to'));
    const floor = router.search.get('floor');
    if (from && !session.start) session.setStart(from, 'manual');
    if (to && !session.destination) session.setDestination(to);
    if (floor && pkg.floors.some((f) => f.id === floor) && !session.floorId) session.setFloor(floor);
    if (session.options.walkingSpeedMps === undefined) {
      session.setOptions({
        walkingSpeedMps: WALKING_SPEED_MPS[prefs.walkingSpeed],
        ...(prefs.preferAccessible ? { wheelchair: true, elevatorsOnly: true, avoidStairs: true, avoidEscalators: true } : { avoidStairs: prefs.avoidStairs, avoidEscalators: prefs.avoidEscalators }),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkg]);

  // Keep the URL shareable (never pushes history entries).
  useEffect(() => {
    if (!pkg) return;
    const params = { from: session.start ? refToToken(session.start) : undefined, to: session.destination ? refToToken(session.destination) : undefined, floor: session.floorId ?? undefined };
    const next = routes.map(pkg.airport.iata, params);
    const current = `${router.pathname}${router.search.toString() ? `?${router.search.toString()}` : ''}`;
    if (next !== current) router.replace(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkg, session.start, session.destination, session.floorId]);

  const start = useMemo(() => (pkg ? placeFromRef(pkg, session.start) : undefined), [pkg, session.start]);
  const destination = useMemo(() => (pkg ? placeFromRef(pkg, session.destination) : undefined), [pkg, session.destination]);

  const outcome = useMemo(() => {
    if (!pkg || !session.start || !session.destination) return null;
    return computeRoute(pkg, { nodeId: session.start.nodeId }, { nodeId: session.destination.nodeId }, session.options);
  }, [pkg, session.start, session.destination, session.options]);
  const route = outcome?.ok ? outcome.route : null;
  useEffect(() => {
    if (route) analytics.routed(locale);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  const distances = useMemo(() => (pkg && session.start ? distancesFrom(pkg, session.start.nodeId, session.options) : null), [pkg, session.start, session.options]);
  const unreachable = useMemo(() => {
    if (!pkg || !distances) return undefined;
    const set = new Set<string>();
    for (const p of collectPlaces(pkg)) if (!distances.has(p.nodeId)) set.add(p.nodeId);
    return set;
  }, [pkg, distances]);

  const floors = pkg?.floors ?? [];
  const defaultFloor = useMemo(() => floors.find((f) => f.level === 0)?.id ?? floors[0]?.id ?? null, [floors]);
  const floorId = session.floorId && floors.some((f) => f.id === session.floorId) ? session.floorId : (start?.floorId ?? defaultFloor);

  // Fit the camera when a new route appears.
  const lastRouteKey = useRef<string | null>(null);
  useEffect(() => {
    if (!route) {
      lastRouteKey.current = null;
      return;
    }
    const key = route.nodeIds.join('>');
    if (lastRouteKey.current === key) return;
    lastRouteKey.current = key;
    const startFloor = route.floorIds[0];
    if (startFloor && startFloor !== floorId) session.setFloor(startFloor);
    const timer = setTimeout(() => apiRef.current?.fitFloorRoute(startFloor ?? floorId ?? ''), 50);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  // Turn-by-turn: follow the confirmed step (floor + camera), never a simulated position.
  useEffect(() => {
    if (!route || !session.navigating) return;
    const step = route.instructions[Math.min(session.stepIndex, route.instructions.length - 1)];
    if (!step) return;
    if (step.floorId !== floorId) session.setFloor(step.floorId);
    const timer = setTimeout(() => apiRef.current?.flyToNode(step.nodeId, 20), 30);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, session.navigating, session.stepIndex]);

  const marks = useMemo(() => {
    const m: Record<string, ('start' | 'destination' | 'route')[]> = {};
    const add = (f: string | undefined, k: 'start' | 'destination' | 'route') => {
      if (!f) return;
      (m[f] ??= []).push(k);
    };
    add(start?.floorId, 'start');
    add(destination?.floorId, 'destination');
    route?.floorIds.forEach((f) => add(f, 'route'));
    return m;
  }, [start, destination, route]);

  const onPlaceClick = useCallback(
    (props: PlaceProperties) => {
      if (!pkg) return;
      const place = collectPlaces(pkg).find((p) => (props.kind === 'gate' || props.kind === 'facility' ? p.id === props.id : p.nodeId === props.nodeId));
      if (place) setSelected(place);
    },
    [pkg],
  );

  const pick = (which: 'start' | 'destination', place: Place) => {
    const ref = placeToRef(place);
    if (which === 'start') session.setStart(ref, 'manual');
    else session.setDestination(ref);
    setPicker(null);
    setSelected(null);
    if (!route) {
      session.setFloor(place.floorId);
      setTimeout(() => apiRef.current?.flyToNode(place.nodeId, 19.5), 30);
    }
  };

  const walkingSpeedMps = session.options.walkingSpeedMps ?? WALKING_SPEED_MPS[prefs.walkingSpeed];
  const highlight = useMemo(() => (selected ? [selected.nodeId] : []), [selected]);

  if (loading && !pkg) {
    return (
      <div className="flex h-dvh items-center justify-center bg-bg">
        <Spinner label={t('map.loadingMap')} />
      </div>
    );
  }

  if (!pkg) {
    return (
      <div className="flex min-h-dvh flex-col bg-bg text-fg">
        <header className="safe-top flex h-14 items-center gap-2 border-b border-line px-3">
          <AppLink href={airport ? routes.airport(airport.iata) : routes.airports()} className="tap flex items-center justify-center rounded-xl hover:bg-card-2" aria-label={t('common.actions.back')}>
            <ArrowLeft className="size-5" aria-hidden />
          </AppLink>
          <h1 className="flex-1 truncate font-semibold">{airport?.name ?? iata.toUpperCase()}</h1>
          <LanguageSwitcher variant="chips" />
        </header>
        <main className="mx-auto w-full max-w-lg flex-1 p-4">
          <EmptyState
            icon={<MapPinOff />}
            title={t('map.noMapTitle')}
            text={airport ? `${t('map.noMapText')} ${t(`coverage.${airport.mappingStatus}.description`)}` : t('errors.mapUnavailable')}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {airport && (
                  <AppLink href={routes.airport(airport.iata)} className="inline-flex h-11 items-center rounded-xl border border-line-strong px-4 text-sm font-semibold">
                    {t('landing.coverage.viewAirport')}
                  </AppLink>
                )}
                <AppLink href={routes.map('DMO')} className="inline-flex h-11 items-center rounded-xl bg-brand px-4 text-sm font-semibold text-brand-fg">
                  {t('common.actions.tryDemo')}
                </AppLink>
              </div>
            }
          />
        </main>
      </div>
    );
  }

  const fictional = pkg.airport.fictional;

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-bg text-fg">
      <AirportMap
        className="absolute inset-0"
        pkg={pkg}
        floorId={floorId}
        locale={locale}
        theme={theme}
        colorBlind={prefs.colorBlind}
        reducedMotion={prefs.reducedMotion}
        showZones={showZones}
        showFacilities={showFacilities}
        showGates={showGates}
        route={route}
        startNodeId={session.start?.nodeId ?? null}
        destinationNodeId={session.destination?.nodeId ?? null}
        highlightNodeIds={highlight}
        unreachableNodeIds={unreachable}
        onPlaceClick={onPlaceClick}
        onApi={(api) => {
          apiRef.current = api;
        }}
      />

      {/* Top bar */}
      <div className="safe-top pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start gap-2 p-3">
        <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-2 rounded-2xl bg-card/95 p-1.5 shadow-float">
          <AppLink href={routes.airport(pkg.airport.iata)} className="tap flex shrink-0 items-center justify-center rounded-xl hover:bg-card-2" aria-label={t('common.actions.back')}>
            <ArrowLeft className="size-5" aria-hidden />
          </AppLink>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold leading-tight">{pkg.airport.name}</h1>
            <p className="truncate text-xs text-muted">
              {pkg.airport.city}, {pkg.airport.country} · {pkg.floors.find((f) => f.id === floorId) ? lt(pkg.floors.find((f) => f.id === floorId)!.name, locale) : ''}
            </p>
          </div>
          {fictional && (
            <span className="hidden sm:inline-flex">
              <FictionalBadge />
            </span>
          )}
          <LanguageSwitcher variant="chips" />
        </div>
      </div>
      {fictional && (
        <div className="pointer-events-none absolute left-3 top-[4.5rem] z-10 sm:hidden">
          <FictionalBadge />
        </div>
      )}

      {/* Right-hand controls */}
      <div className="absolute right-3 top-[4.5rem] z-10 flex flex-col items-end gap-3">
        <FloorSelector floors={floors} value={floorId} onChange={(f) => session.setFloor(f)} locale={locale} marks={marks} />
        <MapControls api={apiRef.current} onLayers={() => setLayersOpen(true)} layersOpen={layersOpen} onRecenter={() => (route ? apiRef.current?.fitFloorRoute(floorId ?? '') : apiRef.current?.fitAll())} />
      </div>

      {/* Bottom panel */}
      <div className="absolute inset-x-0 bottom-0 z-10 mx-auto w-full max-w-2xl">
        {session.navigating && route && destination ? (
          <TurnByTurn
            route={route}
            pkg={pkg}
            locale={locale}
            stepIndex={session.stepIndex}
            onStep={(i) => session.setStepIndex(Math.max(0, Math.min(i, route.instructions.length - 1)))}
            onEnd={() => session.setNavigating(false)}
            destinationName={lt(destination.name, locale)}
            walkingSpeedMps={walkingSpeedMps}
          />
        ) : (
          <RoutePanel
            pkg={pkg}
            locale={locale}
            start={start}
            destination={destination}
            outcome={outcome}
            options={session.options}
            onOptions={(o) => session.setOptions(o)}
            onPickStart={() => setPicker('start')}
            onPickDestination={() => setPicker('destination')}
            onSwap={() => session.swap()}
            onStartNavigation={() => {
              session.setNavigating(true);
              setExpanded(false);
            }}
            onSelectStep={(i) => {
              const step = route?.instructions[i];
              if (!step) return;
              session.setFloor(step.floorId);
              setTimeout(() => apiRef.current?.flyToNode(step.nodeId, 20), 30);
            }}
            expanded={expanded}
            onToggle={() => setExpanded((v) => !v)}
            notice={
              fictional ? (
                <p className="mb-2 flex items-start gap-1.5 text-xs text-muted">
                  <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  {t('airports.detail.fictionalNotice')}
                </p>
              ) : null
            }
          />
        )}
      </div>

      <PlacePicker
        open={picker !== null}
        onClose={() => setPicker(null)}
        onPick={(place) => picker && pick(picker, place)}
        pkg={pkg}
        locale={locale}
        title={picker === 'start' ? t('map.panel.whereAreYou') : t('map.panel.selectDestination')}
        hint={picker === 'start' ? t('map.panel.startHint') : t('map.panel.destinationHint')}
        distances={picker === 'destination' ? distances : null}
        excludeNodeId={picker === 'start' ? session.destination?.nodeId : session.start?.nodeId}
      />

      <PlaceDetails
        place={selected}
        pkg={pkg}
        locale={locale}
        onClose={() => setSelected(null)}
        onSetStart={(p) => pick('start', p)}
        onSetDestination={(p) => pick('destination', p)}
        distanceM={distances ? distances.get(selected?.nodeId ?? '') ?? null : undefined}
        walkingSpeedMps={walkingSpeedMps}
      />

      <Sheet open={layersOpen} onClose={() => setLayersOpen(false)} title={t('map.controls.layers')}>
        <div className="divide-y divide-line">
          <Switch label={t('map.controls.showZones')} checked={showZones} onChange={setShowZones} />
          <Switch label={t('map.controls.showFacilities')} checked={showFacilities} onChange={setShowFacilities} />
          <Switch label={t('map.controls.showGates')} checked={showGates} onChange={setShowGates} />
          <Switch label={t('map.controls.colorBlind')} checked={prefs.colorBlind} onChange={(v) => prefs.set('colorBlind', v)} />
        </div>
        <h3 className="mt-4 mb-2 text-sm font-semibold">{t('map.legend.title')}</h3>
        <Legend theme={theme} colorBlind={prefs.colorBlind} />
        <div className="mt-4">
          <Button variant="secondary" block onClick={() => setLayersOpen(false)}>
            {t('common.actions.done')}
          </Button>
        </div>
      </Sheet>
      <IconButton label={t('map.controls.legend')} className="sr-only" onClick={() => setLayersOpen(true)}>
        <Info className="size-4" aria-hidden />
      </IconButton>
    </div>
  );
}
