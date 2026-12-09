'use client';

import type { Map as MapLibreMap, MapMouseEvent, Marker, StyleSpecification } from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Locale, MapPackage, Terminal } from '@/lib/map-package/types';
import type { RouteResult } from '@/lib/routing/types';
import { INLINE_GLYPH_PROTOCOL, useMapAssets } from './assets';
import { parseIconImageId, renderIcon } from './icons';
import { iconColor, iconTextColor, type MapTheme } from './palette';
import { OVERLAY_CLICK_LAYERS, PLACE_LAYERS, buildStyle, type EditorOverlay, type PlaceProperties } from './style';

type MapLibreModule = typeof import('maplibre-gl');

let inlineGlyphProtocolRegistered = false;

/** Decodes a base64 data URL without fetch(), so it also works under a strict connect-src CSP. */
function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const comma = dataUrl.indexOf(',');
  const binary = atob(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** Serves bundled glyph ranges (see MapAssets.inlineGlyphs) through a MapLibre custom protocol. */
function registerInlineGlyphs(lib: MapLibreModule, glyphs: Record<string, string>) {
  if (inlineGlyphProtocolRegistered) return;
  inlineGlyphProtocolRegistered = true;
  const prefix = `${INLINE_GLYPH_PROTOCOL}://`;
  lib.addProtocol(INLINE_GLYPH_PROTOCOL, async (params) => {
    const key = decodeURIComponent(params.url.startsWith(prefix) ? params.url.slice(prefix.length) : params.url);
    const src = glyphs[key];
    // Unknown ranges resolve to an empty glyph set instead of a failed request.
    return { data: src ? dataUrlToArrayBuffer(src) : new ArrayBuffer(0) };
  });
}

export interface AirportMapOptions {
  pkg: MapPackage | null;
  floorId: string | null;
  locale: Locale;
  theme: MapTheme;
  colorBlind: boolean;
  reducedMotion: boolean;
  showZones: boolean;
  showFacilities: boolean;
  showGates: boolean;
  route: RouteResult | null;
  startNodeId: string | null;
  destinationNodeId: string | null;
  highlightNodeIds?: string[];
  unreachableNodeIds?: Set<string>;
  interactive?: boolean;
  overlay?: EditorOverlay | null;
  /** Editor: a graph node or edge was clicked (fires before onMapClick, which is then suppressed). */
  onOverlayClick?: (kind: 'node' | 'edge', id: string, lngLat: [number, number]) => void;
  /** Editor: pointer moved over the map (for live measuring / drawing feedback). */
  onPointerMove?: (lngLat: [number, number]) => void;
  cursor?: string;
  onPlaceClick?: (place: PlaceProperties, coordinates: [number, number]) => void;
  onMapClick?: (lngLat: [number, number]) => void;
  onFloorMarkerHidden?: (which: 'start' | 'destination', floorId: string) => void;
}

export interface AirportMapApi {
  zoomIn(): void;
  zoomOut(): void;
  resetBearing(): void;
  fitTerminal(terminalId?: string | null): void;
  fitAll(): void;
  flyToNode(nodeId: string, zoom?: number): void;
  fitRoute(): void;
  fitFloorRoute(floorId: string): void;
  getMap(): MapLibreMap | null;
}

/** Camera padding that keeps the airport clear of the top bar, floor selector and bottom panel. */
const FIT_PADDING = { top: 90, bottom: 260, left: 24, right: 90 };
const ROUTE_PADDING = { top: 100, bottom: 340, left: 40, right: 100 };

type Bounds = [[number, number], [number, number]];

const extend = (b: Bounds | null, [x, y]: readonly number[]): Bounds =>
  b
    ? [
        [Math.min(b[0][0], x), Math.min(b[0][1], y)],
        [Math.max(b[1][0], x), Math.max(b[1][1], y)],
      ]
    : [
        [x, y],
        [x, y],
      ];

const terminalBounds = (terminals: Terminal[]): Bounds | null => {
  let b: Bounds | null = null;
  for (const t of terminals) {
    if (!t.bounds) continue;
    b = extend(extend(b, t.bounds[0]), t.bounds[1]);
  }
  return b;
};

/** Terminal outlines; for a draft whose terminals have no outline yet (a fresh import), the extent of its shapes and nodes. */
const packageBounds = (pkg: MapPackage): Bounds | null => {
  const fromTerminals = terminalBounds(pkg.terminals);
  if (fromTerminals) return fromTerminals;
  let b: Bounds | null = null;
  const visit = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number' && typeof c[1] === 'number') b = extend(b, c as number[]);
    else for (const inner of c) visit(inner);
  };
  for (const f of pkg.features.features) if (f.geometry && 'coordinates' in f.geometry) visit(f.geometry.coordinates);
  for (const n of pkg.nodes) visit(n.coordinates);
  return b;
};

function markerElement(kind: 'start' | 'destination'): HTMLDivElement {
  const el = document.createElement('div');
  el.className = `an-marker an-marker-${kind}`;
  el.setAttribute('aria-hidden', 'true');
  if (kind === 'start') {
    el.innerHTML = '<span class="an-marker-pulse"></span><span class="an-marker-dot"></span>';
  } else {
    el.innerHTML =
      '<svg viewBox="0 0 24 32" width="30" height="40"><path d="M12 1C6 1 1.5 5.6 1.5 11.4c0 7.9 9.2 18.2 9.6 18.7a1.2 1.2 0 0 0 1.8 0c.4-.5 9.6-10.8 9.6-18.7C22.5 5.6 18 1 12 1Z" fill="currentColor" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="11.5" r="4" fill="#fff"/></svg>';
  }
  return el;
}

/**
 * Creates and drives a MapLibre map for one airport package. MapLibre is imported lazily inside an
 * effect, so the hook is safe to render on the server and in the standalone embed.
 */
export function useAirportMap(o: AirportMapOptions) {
  const { glyphsUrl, workerUrl, inlineGlyphs } = useMapAssets();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const libRef = useRef<MapLibreModule | null>(null);
  const markersRef = useRef<{ start: Marker | null; destination: Marker | null }>({ start: null, destination: null });
  const [ready, setReady] = useState(false);
  const [styleLoaded, setStyleLoaded] = useState(false);
  /** Set when the map cannot be created at all (typically: no WebGL in this browser). */
  const [initError, setInitError] = useState<'webgl' | 'generic' | null>(null);
  const fittedRef = useRef<string | null>(null);
  const callbacks = useRef(o);
  callbacks.current = o;

  const floorId = o.floorId ?? o.pkg?.floors[0]?.id ?? null;

  const style: StyleSpecification | null = useMemo(() => {
    if (!o.pkg || !floorId) return null;
    return buildStyle({
      pkg: o.pkg,
      floorId,
      locale: o.locale,
      theme: o.theme,
      colorBlind: o.colorBlind,
      showZones: o.showZones,
      showFacilities: o.showFacilities,
      showGates: o.showGates,
      glyphsUrl,
      route: o.route,
      highlightNodeIds: o.highlightNodeIds,
      unreachableNodeIds: o.unreachableNodeIds,
      overlay: o.overlay ?? null,
    });
  }, [o.pkg, floorId, o.locale, o.theme, o.colorBlind, o.showZones, o.showFacilities, o.showGates, glyphsUrl, o.route, o.highlightNodeIds, o.unreachableNodeIds, o.overlay]);

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current || !style || !o.pkg) return;
    let cancelled = false;
    const pkg = o.pkg;
    import('maplibre-gl').then((mod) => {
      if (cancelled || !containerRef.current || mapRef.current) return;
      const maplibregl = mod;
      libRef.current = mod;
      // The worker is served as a static file; bundlers cannot resolve MapLibre's dynamic import.meta.url lookup.
      if (maplibregl.getWorkerUrl() !== workerUrl) maplibregl.setWorkerUrl(workerUrl);
      if (inlineGlyphs) registerInlineGlyphs(maplibregl, inlineGlyphs);
      const bounds = packageBounds(pkg);
      let map: MapLibreMap;
      try {
        map = new maplibregl.Map({
          container: containerRef.current,
          style,
          attributionControl: false,
          maxZoom: 23,
          minZoom: 14,
          pitchWithRotate: false,
          dragRotate: true,
          touchPitch: false,
          interactive: o.interactive !== false,
          bounds: bounds ?? undefined,
          fitBoundsOptions: { padding: FIT_PADDING },
          fadeDuration: 0,
          maxPitch: 0,
        });
      } catch (err) {
        // MapLibre throws synchronously when WebGL is missing; show a translated notice instead of a spinner.
        setInitError(/webgl/i.test(String(err)) ? 'webgl' : 'generic');
        return;
      }
      map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: `© ${pkg.airport.name}` }), 'bottom-right');
      // Category icons are rasterised on demand (MapLibre ≥ 6 resolves missing images through this hook).
      map.setMissingStyleImageResolver((id: string) => {
        const parsed = parseIconImageId(id);
        if (!parsed || map.hasImage(id)) return;
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const img = renderIcon(parsed.key, iconColor(parsed.key, parsed.theme), iconTextColor(parsed.key, parsed.theme), ratio);
        if (img) map.addImage(id, img, { pixelRatio: ratio });
      });
      const onClickPlace = (e: MapMouseEvent & { features?: GeoJSON.Feature[] }) => {
        const f = e.features?.[0];
        if (!f || f.geometry.type !== 'Point') return;
        callbacks.current.onPlaceClick?.(f.properties as PlaceProperties, f.geometry.coordinates as [number, number]);
        (e.originalEvent as Event & { anHandled?: boolean }).anHandled = true;
      };
      for (const layer of PLACE_LAYERS) {
        map.on('click', layer, onClickPlace);
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = callbacks.current.cursor ?? ''));
      }
      const onOverlay = (kind: 'node' | 'edge') => (e: MapMouseEvent & { features?: GeoJSON.Feature[] }) => {
        const f = e.features?.[0];
        if (!f || !callbacks.current.onOverlayClick) return;
        const ev = e.originalEvent as Event & { anHandled?: boolean };
        if (ev.anHandled) return;
        ev.anHandled = true;
        callbacks.current.onOverlayClick(kind, String(f.properties?.id), [e.lngLat.lng, e.lngLat.lat]);
      };
      map.on('click', OVERLAY_CLICK_LAYERS.node, onOverlay('node'));
      map.on('click', OVERLAY_CLICK_LAYERS.edge, onOverlay('edge'));
      map.on('mousemove', (e: MapMouseEvent) => callbacks.current.onPointerMove?.([e.lngLat.lng, e.lngLat.lat]));
      map.on('click', (e: MapMouseEvent) => {
        if ((e.originalEvent as Event & { anHandled?: boolean }).anHandled) return;
        callbacks.current.onMapClick?.([e.lngLat.lng, e.lngLat.lat]);
      });
      map.on('load', () => {
        setStyleLoaded(true);
        setReady(true);
      });
      map.on('styledata', () => setStyleLoaded(true));
      mapRef.current = map;
      fittedRef.current = pkg.airport.iata;
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!style, o.pkg?.airport.iata]);

  // Destroy on unmount.
  useEffect(
    () => () => {
      markersRef.current.start?.remove();
      markersRef.current.destination?.remove();
      markersRef.current = { start: null, destination: null };
      mapRef.current?.remove();
      mapRef.current = null;
    },
    [],
  );

  // Apply style updates (floor, theme, route, locale…) with diffing so the camera is kept.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !style) return;
    try {
      map.setStyle(style, { diff: true });
    } catch {
      map.setStyle(style);
    }
  }, [style]);

  // Start / destination DOM markers (shown only on their own floor).
  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!map || !lib || !o.pkg || !ready) return;
    const maplibregl = lib;
    const nodeById = new Map(o.pkg.nodes.map((n) => [n.id, n]));
    const sync = (kind: 'start' | 'destination', nodeId: string | null) => {
      const existing = markersRef.current[kind];
      const node = nodeId ? nodeById.get(nodeId) : null;
      if (!node) {
        existing?.remove();
        markersRef.current[kind] = null;
        return;
      }
      const marker = existing ?? new maplibregl.Marker({ element: markerElement(kind), anchor: kind === 'destination' ? 'bottom' : 'center' });
      marker.setLngLat(node.coordinates);
      if (!existing) marker.addTo(map);
      marker.getElement().style.display = node.floorId === floorId ? '' : 'none';
      markersRef.current[kind] = marker;
    };
    sync('start', o.startNodeId);
    sync('destination', o.destinationNodeId);
  }, [o.pkg, o.startNodeId, o.destinationNodeId, floorId, ready]);

  const api = useMemo<AirportMapApi>(() => {
    const animate = () => ({ duration: callbacks.current.reducedMotion ? 0 : 600 });
    const pad = (p: typeof FIT_PADDING) => {
      const map = mapRef.current;
      if (!map) return p;
      const { clientHeight: h, clientWidth: w } = map.getContainer();
      const scale = Math.min(1, (h * 0.75) / (p.top + p.bottom), (w * 0.75) / (p.left + p.right));
      return { top: p.top * scale, bottom: p.bottom * scale, left: p.left * scale, right: p.right * scale };
    };
    return {
      getMap: () => mapRef.current,
      zoomIn: () => mapRef.current?.zoomIn(animate()),
      zoomOut: () => mapRef.current?.zoomOut(animate()),
      resetBearing: () => mapRef.current?.resetNorth(animate()),
      fitAll: () => {
        const pkg = callbacks.current.pkg;
        const b = pkg ? packageBounds(pkg) : null;
        if (b) mapRef.current?.fitBounds(b, { padding: pad(FIT_PADDING), ...animate() });
      },
      fitTerminal: (terminalId) => {
        const pkg = callbacks.current.pkg;
        const t = pkg?.terminals.find((x) => x.id === terminalId);
        if (t?.bounds) mapRef.current?.fitBounds(t.bounds, { padding: pad(FIT_PADDING), ...animate() });
        else api.fitAll();
      },
      flyToNode: (nodeId, zoom = 19.5) => {
        const n = callbacks.current.pkg?.nodes.find((x) => x.id === nodeId);
        if (n) mapRef.current?.easeTo({ center: n.coordinates, zoom: Math.max(mapRef.current.getZoom(), zoom), ...animate() });
      },
      fitRoute: () => {
        const r = callbacks.current.route;
        if (!r || r.geometry.coordinates.length < 2) return;
        const lons = r.geometry.coordinates.map((c) => c[0]);
        const lats = r.geometry.coordinates.map((c) => c[1]);
        mapRef.current?.fitBounds(
          [
            [Math.min(...lons), Math.min(...lats)],
            [Math.max(...lons), Math.max(...lats)],
          ],
          { padding: pad(ROUTE_PADDING), maxZoom: 20.5, ...animate() },
        );
      },
      fitFloorRoute: (fid) => {
        const r = callbacks.current.route;
        const pkg = callbacks.current.pkg;
        if (!r || !pkg) return;
        const nodeById = new Map(pkg.nodes.map((n) => [n.id, n]));
        const pts = r.nodeIds.map((id) => nodeById.get(id)).filter((n) => n && n.floorId === fid) as { coordinates: [number, number] }[];
        if (pts.length < 1) return;
        const lons = pts.map((n) => n.coordinates[0]);
        const lats = pts.map((n) => n.coordinates[1]);
        mapRef.current?.fitBounds(
          [
            [Math.min(...lons), Math.min(...lats)],
            [Math.max(...lons), Math.max(...lats)],
          ],
          { padding: pad(ROUTE_PADDING), maxZoom: 20.5, ...animate() },
        );
      },
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map) map.getCanvas().style.cursor = o.cursor ?? '';
  }, [o.cursor, ready]);

  const resize = useCallback(() => mapRef.current?.resize(), []);
  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver(() => resize());
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [resize]);

  return { containerRef, api, ready, styleLoaded, initError };
}
