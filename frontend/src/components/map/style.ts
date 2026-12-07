import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Locale, LonLat, MapPackage, NavEdge, NavNode, ZoneKind } from '@/lib/map-package/types';
import { lt } from '@/lib/map-package/types';
import type { RouteResult } from '@/lib/routing/types';
import { iconImageId } from './icons';
import { BASE, zoneColors, type IconKey, type MapTheme } from './palette';

export interface StyleOptions {
  pkg: MapPackage;
  floorId: string;
  locale: Locale;
  theme: MapTheme;
  colorBlind: boolean;
  showZones: boolean;
  showFacilities: boolean;
  showGates: boolean;
  glyphsUrl: string;
  route: RouteResult | null;
  /** Node ids to emphasise (e.g. the selected place). */
  highlightNodeIds?: string[];
  /** Node ids that are not reachable from the current start (rendered faded). */
  unreachableNodeIds?: Set<string>;
  /** Map-editor overlay: routing graph, selection and in-progress drawing. */
  overlay?: EditorOverlay | null;
}

export interface EditorOverlay {
  nodes: NavNode[];
  edges: NavEdge[];
  selectedNodeIds: string[];
  selectedEdgeId: string | null;
  /** Vertices of a polygon/line being drawn. */
  draft: LonLat[] | null;
  /** Two points of the measuring tool. */
  measure: LonLat[] | null;
  showNodes: boolean;
  showEdges: boolean;
  /** A plan or schematic the editor placed under the drawing tools (browser-local; never saved or published). */
  referenceImage?: { url: string; coordinates: [LonLat, LonLat, LonLat, LonLat]; opacity: number; floorId: string | null } | null;
}

const NODE_COLORS: Record<string, string> = { corridor: '#64748b', junction: '#0f766e', gate: '#0b1628', facility: '#db2777', elevator: '#7c3aed', escalator: '#7c3aed', stairs: '#7c3aed', checkpoint: '#d97706', entrance: '#16a34a', landmark: '#2563eb' };
const EDGE_COLORS: Record<string, string> = { corridor: '#475569', door: '#16a34a', elevator: '#7c3aed', escalator: '#7c3aed', stairs: '#7c3aed', moving_walkway: '#0d9488', skybridge: '#0284c7', shuttle: '#0284c7', security_checkpoint: '#d97706', passport_control: '#6d28d9', customs: '#be123c' };

function overlayCollections(o: EditorOverlay, pkg: MapPackage) {
  const nodeById = new Map(pkg.nodes.map((n) => [n.id, n]));
  for (const n of o.nodes) nodeById.set(n.id, n);
  const selected = new Set(o.selectedNodeIds);
  const nodes: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: 'FeatureCollection',
    features: o.nodes.map((n) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: n.coordinates }, properties: { id: n.id, type: n.type, floorId: n.floorId, accessible: n.accessible, selected: selected.has(n.id), color: NODE_COLORS[n.type] ?? '#64748b' } })),
  };
  const edges: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
    type: 'FeatureCollection',
    features: o.edges
      .map((e) => {
        const a = nodeById.get(e.from);
        const b = nodeById.get(e.to);
        if (!a || !b) return null;
        return { type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: [a.coordinates, b.coordinates] }, properties: { id: e.id, type: e.type, status: e.status, direction: e.direction, floorIds: e.floorIds, selected: e.id === o.selectedEdgeId, color: EDGE_COLORS[e.type] ?? '#475569', vertical: a.floorId !== b.floorId } };
      })
      .filter(Boolean) as GeoJSON.Feature<GeoJSON.LineString>[],
  };
  const draftFeatures: GeoJSON.Feature[] = [];
  if (o.draft && o.draft.length) {
    draftFeatures.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: o.draft.length > 1 ? o.draft : [o.draft[0], o.draft[0]] }, properties: { kind: 'draft' } });
    for (const c of o.draft) draftFeatures.push({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { kind: 'vertex' } });
  }
  if (o.measure && o.measure.length === 2) draftFeatures.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: o.measure }, properties: { kind: 'measure' } });
  return { nodes, edges, draft: { type: 'FeatureCollection', features: draftFeatures } as GeoJSON.FeatureCollection };
}

export type PlaceKind = 'gate' | 'facility' | 'checkpoint' | 'vertical' | 'entrance' | 'landmark';

export interface PlaceProperties {
  id: string;
  kind: PlaceKind;
  icon: IconKey;
  label: string;
  short: string;
  floorId: string;
  nodeId: string;
  zone: ZoneKind;
  terminalId: string | null;
  highlighted: boolean;
  unreachable: boolean;
  priority: number;
}

const FONT_REGULAR = ['Inter-Regular'];
const FONT_BOLD = ['Inter-SemiBold'];

function placesCollection(o: StyleOptions): GeoJSON.FeatureCollection<GeoJSON.Point, PlaceProperties> {
  const { pkg, locale } = o;
  const highlight = new Set(o.highlightNodeIds ?? []);
  const features: GeoJSON.Feature<GeoJSON.Point, PlaceProperties>[] = [];
  const push = (p: Omit<PlaceProperties, 'highlighted' | 'unreachable'>, coordinates: [number, number]) =>
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates },
      properties: { ...p, highlighted: highlight.has(p.nodeId), unreachable: o.unreachableNodeIds?.has(p.nodeId) === true },
    });

  for (const g of pkg.gates) {
    push({ id: g.id, kind: 'gate', icon: 'gate', label: g.code, short: g.code, floorId: g.floorId, nodeId: g.nodeId, zone: g.zone, terminalId: g.terminalId, priority: 10 }, g.coordinates);
  }
  for (const f of pkg.facilities) {
    push({ id: f.id, kind: 'facility', icon: f.category, label: lt(f.name, locale), short: '', floorId: f.floorId, nodeId: f.nodeId, zone: f.zone, terminalId: f.terminalId, priority: 5 }, f.coordinates);
  }
  for (const c of pkg.checkpoints) {
    const node = pkg.nodes.find((n) => n.refId === c.id) ?? pkg.nodes.find((n) => n.type === 'checkpoint' && n.floorId === c.floorId && n.coordinates[0] === c.coordinates[0] && n.coordinates[1] === c.coordinates[1]);
    push({ id: c.id, kind: 'checkpoint', icon: c.type, label: lt(c.name, locale), short: '', floorId: c.floorId, nodeId: node?.id ?? '', zone: c.fromZone, terminalId: c.terminalId, priority: 8 }, c.coordinates);
  }
  const seenVertical = new Set<string>();
  for (const n of pkg.nodes) {
    if (n.type === 'elevator' || n.type === 'escalator' || n.type === 'stairs') {
      const key = `${n.type}:${n.floorId}:${n.coordinates.join(',')}`;
      if (seenVertical.has(key)) continue;
      seenVertical.add(key);
      push({ id: n.id, kind: 'vertical', icon: n.type, label: lt(n.name, locale), short: '', floorId: n.floorId, nodeId: n.id, zone: n.zone, terminalId: n.terminalId, priority: 6 }, n.coordinates);
    } else if (n.type === 'entrance') {
      push({ id: n.id, kind: 'entrance', icon: 'entrance', label: lt(n.name, locale), short: '', floorId: n.floorId, nodeId: n.id, zone: n.zone, terminalId: n.terminalId, priority: 7 }, n.coordinates);
    } else if (n.type === 'landmark') {
      push({ id: n.id, kind: 'landmark', icon: 'landmark', label: lt(n.name, locale), short: '', floorId: n.floorId, nodeId: n.id, zone: n.zone, terminalId: n.terminalId, priority: 4 }, n.coordinates);
    }
  }
  return { type: 'FeatureCollection', features };
}

function featuresCollection(o: StyleOptions): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: o.pkg.features.features.map((f) => ({
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        kind: f.properties.kind,
        floorId: f.properties.floorId,
        zone: f.properties.zone ?? 'unknown',
        label: lt(f.properties.name, o.locale),
        category: f.properties.category ?? null,
      },
    })),
  };
}

function zonesCollection(o: StyleOptions): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: o.pkg.zones.map((z) => ({
      type: 'Feature',
      geometry: z.geometry,
      properties: { id: z.id, floorId: z.floorId, zone: z.zone, label: lt(z.name, o.locale) },
    })),
  };
}

/** Split a route into per-floor LineString segments so each floor only shows its own part. */
export function routeCollection(pkg: MapPackage, route: RouteResult | null): GeoJSON.FeatureCollection<GeoJSON.LineString, { floorId: string; index: number }> {
  if (!route) return { type: 'FeatureCollection', features: [] };
  const nodeById = new Map(pkg.nodes.map((n) => [n.id, n]));
  const features: GeoJSON.Feature<GeoJSON.LineString, { floorId: string; index: number }>[] = [];
  let current: [number, number][] = [];
  let currentFloor: string | null = null;
  let index = 0;
  const flush = () => {
    if (current.length >= 2 && currentFloor) features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: current }, properties: { floorId: currentFloor, index: index++ } });
  };
  for (const id of route.nodeIds) {
    const n = nodeById.get(id);
    if (!n) continue;
    if (currentFloor !== null && n.floorId !== currentFloor) {
      flush();
      current = [];
    }
    currentFloor = n.floorId;
    current.push(n.coordinates);
  }
  flush();
  return { type: 'FeatureCollection', features };
}

const onFloor = (floorId: string): ExpressionSpecification => ['==', ['get', 'floorId'], floorId];
const kindIs = (...kinds: string[]): ExpressionSpecification => ['in', ['get', 'kind'], ['literal', kinds]];

export function buildStyle(o: StyleOptions): StyleSpecification {
  const base = BASE[o.theme];
  const zc = zoneColors(o.theme, o.colorBlind);
  const floor = o.floorId;
  const zoneMatch = (pick: (z: ZoneKind) => string): ExpressionSpecification =>
    [
      'match',
      ['get', 'zone'],
      ...(['landside', 'airside', 'airside_international', 'arrivals', 'arrivals_international', 'restricted'] as ZoneKind[]).flatMap((z) => [z, pick(z)]),
      pick('unknown'),
    ] as unknown as ExpressionSpecification;
  const zoneFill = zoneMatch((z) => zc[z].fill);
  const zoneLine = zoneMatch((z) => zc[z].line);
  const zoneText = zoneMatch((z) => zc[z].text);
  const iconImage: ExpressionSpecification = ['concat', `an-icon:`, ['get', 'icon'], `:${o.theme}`];
  const placeOpacity: ExpressionSpecification = ['case', ['get', 'unreachable'], 0.45, 1];

  const reference = o.overlay?.referenceImage && (!o.overlay.referenceImage.floorId || o.overlay.referenceImage.floorId === floor) ? o.overlay.referenceImage : null;
  const layers: LayerSpecification[] = [
    { id: 'background', type: 'background', paint: { 'background-color': base.exterior } },
    { id: 'exterior', type: 'fill', source: 'features', filter: ['all', kindIs('exterior'), onFloor(floor)], paint: { 'fill-color': base.exterior } },
    { id: 'building', type: 'fill', source: 'features', filter: ['all', kindIs('building'), onFloor(floor)], paint: { 'fill-color': base.building } },
    // The reference image sits above the footprint fills and below rooms and corridors, so traced features stay visible.
    ...(reference ? [{ id: 'reference-image', type: 'raster' as const, source: 'reference-image', paint: { 'raster-opacity': reference.opacity, 'raster-fade-duration': 0 } }] : []),
    {
      id: 'zones',
      type: 'fill',
      source: 'zones',
      filter: onFloor(floor),
      layout: { visibility: o.showZones ? 'visible' : 'none' },
      paint: { 'fill-color': zoneFill, 'fill-opacity': o.theme === 'dark' ? 0.55 : 0.6 },
    },
    {
      id: 'zones-outline',
      type: 'line',
      source: 'zones',
      filter: onFloor(floor),
      layout: { visibility: o.showZones ? 'visible' : 'none' },
      paint: { 'line-color': zoneLine, 'line-width': 1.2, 'line-dasharray': [3, 2], 'line-opacity': 0.9 },
    },
    { id: 'restricted', type: 'fill', source: 'features', filter: ['all', kindIs('restricted'), onFloor(floor)], paint: { 'fill-color': zc.restricted.fill, 'fill-opacity': 0.9 } },
    {
      id: 'restricted-outline',
      type: 'line',
      source: 'features',
      filter: ['all', kindIs('restricted'), onFloor(floor)],
      paint: { 'line-color': zc.restricted.line, 'line-width': 1.5, 'line-dasharray': [2, 2] },
    },
    { id: 'corridor', type: 'fill', source: 'features', filter: ['all', kindIs('corridor'), onFloor(floor)], paint: { 'fill-color': base.corridor, 'fill-opacity': o.theme === 'dark' ? 0.7 : 0.85 } },
    { id: 'checkpoint-area', type: 'fill', source: 'features', filter: ['all', kindIs('checkpoint_area'), onFloor(floor)], paint: { 'fill-color': base.checkpointArea, 'fill-opacity': 0.75 } },
    { id: 'room', type: 'fill', source: 'features', filter: ['all', kindIs('room'), onFloor(floor)], paint: { 'fill-color': base.room } },
    { id: 'room-outline', type: 'line', source: 'features', filter: ['all', kindIs('room', 'checkpoint_area'), onFloor(floor)], paint: { 'line-color': base.roomLine, 'line-width': 1 } },
    { id: 'wall', type: 'line', source: 'features', filter: ['all', kindIs('wall'), onFloor(floor)], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': base.wall, 'line-width': ['interpolate', ['linear'], ['zoom'], 16, 1, 19, 2.5, 22, 5] } },
    {
      id: 'room-label',
      type: 'symbol',
      source: 'features',
      filter: ['all', kindIs('room'), onFloor(floor), ['!=', ['get', 'label'], '']],
      minzoom: 19.5,
      layout: { 'text-field': ['get', 'label'], 'text-font': FONT_REGULAR, 'text-size': 10, 'text-max-width': 7, 'text-padding': 4 },
      paint: { 'text-color': base.label, 'text-halo-color': base.labelHalo, 'text-halo-width': 1, 'text-opacity': 0.8 },
    },
    {
      id: 'zone-label',
      type: 'symbol',
      source: 'zones',
      filter: onFloor(floor),
      maxzoom: 19.5,
      layout: { visibility: o.showZones ? 'visible' : 'none', 'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 11, 'text-transform': 'uppercase', 'text-letter-spacing': 0.1, 'text-max-width': 10, 'text-allow-overlap': false },
      paint: { 'text-color': zoneText, 'text-halo-color': base.labelHalo, 'text-halo-width': 1.2, 'text-opacity': 0.9 },
    },
    {
      id: 'route-other',
      type: 'line',
      source: 'route',
      filter: ['!=', ['get', 'floorId'], floor],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': base.routeOther, 'line-width': 3, 'line-dasharray': [1, 2], 'line-opacity': 0.5 },
    },
    {
      id: 'route-casing',
      type: 'line',
      source: 'route',
      filter: onFloor(floor),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': base.routeCasing, 'line-width': ['interpolate', ['linear'], ['zoom'], 16, 6, 20, 11] },
    },
    {
      id: 'route-line',
      type: 'line',
      source: 'route',
      filter: onFloor(floor),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': base.route, 'line-width': ['interpolate', ['linear'], ['zoom'], 16, 3.5, 20, 7] },
    },
    {
      id: 'route-arrows',
      type: 'symbol',
      source: 'route',
      filter: onFloor(floor),
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 60, 'text-field': '›', 'text-font': FONT_BOLD, 'text-size': 18, 'text-keep-upright': false, 'text-allow-overlap': true, 'text-ignore-placement': true, 'text-rotation-alignment': 'map', 'text-pitch-alignment': 'map' },
      paint: { 'text-color': base.routeCasing, 'text-opacity': 0.9 },
    },
    {
      id: 'places-vertical',
      type: 'symbol',
      source: 'places',
      filter: ['all', onFloor(floor), kindIs('vertical', 'entrance', 'landmark')],
      layout: { 'icon-image': iconImage, 'icon-size': ['interpolate', ['linear'], ['zoom'], 17, 0.45, 20, 0.7], 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 19.5, ['get', 'label']], 'text-font': FONT_REGULAR, 'text-size': 10, 'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-optional': true },
      paint: { 'text-color': base.label, 'text-halo-color': base.labelHalo, 'text-halo-width': 1, 'icon-opacity': placeOpacity, 'text-opacity': placeOpacity },
    },
    {
      id: 'places-facilities',
      type: 'symbol',
      source: 'places',
      filter: ['all', onFloor(floor), kindIs('facility')],
      layout: {
        visibility: o.showFacilities ? 'visible' : 'none',
        'icon-image': iconImage,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 17, 0.5, 20, 0.8],
        'icon-allow-overlap': ['step', ['zoom'], false, 19, true],
        'text-field': ['step', ['zoom'], '', 19, ['get', 'label']],
        'text-font': FONT_REGULAR,
        'text-size': 11,
        'text-offset': [0, 1.6],
        'text-anchor': 'top',
        'text-optional': true,
        'text-max-width': 8,
        'symbol-sort-key': ['-', 10, ['get', 'priority']],
      },
      paint: { 'text-color': base.label, 'text-halo-color': base.labelHalo, 'text-halo-width': 1.2, 'icon-opacity': placeOpacity, 'text-opacity': placeOpacity },
    },
    {
      id: 'places-checkpoints',
      type: 'symbol',
      source: 'places',
      filter: ['all', onFloor(floor), kindIs('checkpoint')],
      layout: { 'icon-image': iconImage, 'icon-size': ['interpolate', ['linear'], ['zoom'], 17, 0.6, 20, 0.9], 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 18.5, ['get', 'label']], 'text-font': FONT_BOLD, 'text-size': 11, 'text-offset': [0, 1.7], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9 },
      paint: { 'text-color': base.label, 'text-halo-color': base.labelHalo, 'text-halo-width': 1.2 },
    },
    {
      id: 'places-gates',
      type: 'symbol',
      source: 'places',
      filter: ['all', onFloor(floor), kindIs('gate')],
      layout: {
        visibility: o.showGates ? 'visible' : 'none',
        'icon-image': iconImage,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 16, 0.5, 20, 0.8],
        'icon-allow-overlap': true,
        'text-field': ['get', 'short'],
        'text-font': FONT_BOLD,
        'text-size': ['interpolate', ['linear'], ['zoom'], 16, 10, 20, 13],
        'text-offset': [0, 1.5],
        'text-anchor': 'top',
        'text-allow-overlap': true,
      },
      paint: { 'text-color': base.label, 'text-halo-color': base.labelHalo, 'text-halo-width': 1.3, 'icon-opacity': placeOpacity, 'text-opacity': placeOpacity },
    },
    {
      id: 'places-highlight',
      type: 'circle',
      source: 'places',
      filter: ['all', onFloor(floor), ['get', 'highlighted']],
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 17, 16, 20, 26], 'circle-color': base.route, 'circle-opacity': 0.18, 'circle-stroke-color': base.route, 'circle-stroke-width': 2 },
    },
  ];

  return {
    version: 8,
    name: 'AeroNav indoor',
    glyphs: o.glyphsUrl,
    sources: {
      features: { type: 'geojson', data: featuresCollection(o) },
      zones: { type: 'geojson', data: zonesCollection(o) },
      places: { type: 'geojson', data: placesCollection(o) },
      route: { type: 'geojson', data: routeCollection(o.pkg, o.route) },
      ...(reference ? { 'reference-image': { type: 'image' as const, url: reference.url, coordinates: reference.coordinates } } : {}),
      ...(o.overlay
        ? (() => {
            const c = overlayCollections(o.overlay, o.pkg);
            return { 'editor-nodes': { type: 'geojson' as const, data: c.nodes }, 'editor-edges': { type: 'geojson' as const, data: c.edges }, 'editor-draft': { type: 'geojson' as const, data: c.draft } };
          })()
        : {}),
    },
    layers: o.overlay ? [...layers, ...overlayLayers(o.overlay, floor, base.labelHalo)] : layers,
  };
}

function overlayLayers(ov: EditorOverlay, floor: string, halo: string): LayerSpecification[] {
  const onFloorEdge: ExpressionSpecification = ['in', floor, ['get', 'floorIds']];
  return [
    {
      id: 'editor-edges-hit',
      type: 'line',
      source: 'editor-edges',
      filter: onFloorEdge,
      layout: { visibility: ov.showEdges ? 'visible' : 'none', 'line-cap': 'round' },
      paint: { 'line-color': '#000', 'line-opacity': 0.01, 'line-width': 16 },
    },
    {
      id: 'editor-edges',
      type: 'line',
      source: 'editor-edges',
      filter: onFloorEdge,
      layout: { visibility: ov.showEdges ? 'visible' : 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['case', ['get', 'selected'], '#f59e0b', ['get', 'color']],
        'line-width': ['case', ['get', 'selected'], 5, ['get', 'vertical'], 4, 2.5],
        'line-dasharray': ['case', ['==', ['get', 'status'], 'closed'], ['literal', [1, 2]], ['literal', [1, 0]]],
        'line-opacity': 0.9,
      },
    },
    {
      id: 'editor-edges-oneway',
      type: 'symbol',
      source: 'editor-edges',
      filter: ['all', onFloorEdge, ['==', ['get', 'direction'], 'oneway']],
      layout: { visibility: ov.showEdges ? 'visible' : 'none', 'symbol-placement': 'line', 'symbol-spacing': 40, 'text-field': '›', 'text-font': ['Inter-SemiBold'], 'text-size': 16, 'text-keep-upright': false, 'text-allow-overlap': true, 'text-rotation-alignment': 'map' },
      paint: { 'text-color': ['get', 'color'], 'text-halo-color': halo, 'text-halo-width': 1 },
    },
    {
      id: 'editor-nodes',
      type: 'circle',
      source: 'editor-nodes',
      filter: onFloor(floor),
      layout: { visibility: ov.showNodes ? 'visible' : 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 17, ['case', ['get', 'selected'], 7, 3.5], 21, ['case', ['get', 'selected'], 11, 7]],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': ['case', ['get', 'selected'], '#f59e0b', '#ffffff'],
        'circle-stroke-width': ['case', ['get', 'selected'], 3, 1.5],
        'circle-opacity': ['case', ['get', 'accessible'], 1, 0.6],
      },
    },
    { id: 'editor-draft-line', type: 'line', source: 'editor-draft', filter: ['==', ['get', 'kind'], 'draft'], paint: { 'line-color': '#f59e0b', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } },
    { id: 'editor-measure-line', type: 'line', source: 'editor-draft', filter: ['==', ['get', 'kind'], 'measure'], paint: { 'line-color': '#dc2626', 'line-width': 2.5, 'line-dasharray': [1, 1] } },
    { id: 'editor-draft-vertex', type: 'circle', source: 'editor-draft', filter: ['==', ['get', 'kind'], 'vertex'], paint: { 'circle-radius': 5, 'circle-color': '#f59e0b', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } },
  ];
}

export const OVERLAY_CLICK_LAYERS = { node: 'editor-nodes', edge: 'editor-edges-hit' } as const;

export const PLACE_LAYERS = ['places-gates', 'places-facilities', 'places-checkpoints', 'places-vertical'];

export { iconImageId };
