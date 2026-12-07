import { haversine } from '@/lib/geo';
import type { AirportRecord, EdgeType, FeatureKind, LocalizedText, LonLat, MapFeature, MapPackage, NavEdge, NavNode, NodeType, ZoneKind } from '@/lib/map-package/types';

/** Pure editing operations on map packages (every call returns a new object: undo/redo friendly). */

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}`;
}

export function emptyPackage(airport: AirportRecord): MapPackage {
  return {
    schema: 'aeronav.map-package/1',
    airport: { ...airport, mappingStatus: airport.mappingStatus === 'basic_information' ? 'mapping_in_progress' : airport.mappingStatus, navigationAvailable: false, mapVersion: null },
    version: { id: newId('ver'), version: '0.1.0-draft', status: 'draft', publishedAt: null, changelog: null, attribution: [], sources: [] },
    coordinateSystem: { crs: 'EPSG:4326' },
    terminals: [],
    floors: [{ id: 'L0', level: 0, code: 'L0', shortLabel: '0', name: { en: 'Ground floor', sq: 'Kati përdhes', de: 'Erdgeschoss' }, ordinal: 0 }],
    zones: [],
    features: { type: 'FeatureCollection', features: [] },
    gates: [],
    facilities: [],
    checkpoints: [],
    nodes: [],
    edges: [],
    routingDefaults: { walkingSpeedMps: 1.25, checkpointPenaltyM: 300, movingWalkwayFactor: 1.6, floorChangeNominalM: 4 },
  };
}

export function clonePackage(pkg: MapPackage): MapPackage {
  return JSON.parse(JSON.stringify(pkg)) as MapPackage;
}

export interface NewNodeInput {
  floorId: string;
  coordinates: LonLat;
  type: NodeType;
  zone: ZoneKind;
  terminalId: string | null;
  accessible?: boolean;
  name?: LocalizedText | null;
}

export function addNode(pkg: MapPackage, input: NewNodeInput): { pkg: MapPackage; node: NavNode } {
  const node: NavNode = { id: newId(`n_${input.floorId}_${input.type}`), floorId: input.floorId, terminalId: input.terminalId, zone: input.zone, coordinates: input.coordinates, type: input.type, accessible: input.accessible ?? true, name: input.name ?? null, refId: null };
  return { pkg: { ...pkg, nodes: [...pkg.nodes, node] }, node };
}

export function updateNode(pkg: MapPackage, id: string, patch: Partial<NavNode>): MapPackage {
  return { ...pkg, nodes: pkg.nodes.map((n) => (n.id === id ? { ...n, ...patch, id } : n)) };
}

export function moveNode(pkg: MapPackage, id: string, coordinates: LonLat): MapPackage {
  const next = updateNode(pkg, id, { coordinates });
  // keep edge lengths in sync
  const nodeById = new Map(next.nodes.map((n) => [n.id, n]));
  return {
    ...next,
    edges: next.edges.map((e) => (e.from === id || e.to === id ? { ...e, distanceM: edgeLength(nodeById.get(e.from)!, nodeById.get(e.to)!, e.type, pkg) } : e)),
  };
}

export function deleteNode(pkg: MapPackage, id: string): MapPackage {
  return { ...pkg, nodes: pkg.nodes.filter((n) => n.id !== id), edges: pkg.edges.filter((e) => e.from !== id && e.to !== id) };
}

function edgeLength(a: NavNode, b: NavNode, type: EdgeType, pkg: MapPackage): number {
  if (a.floorId !== b.floorId) {
    const levels = new Map(pkg.floors.map((f) => [f.id, f.level]));
    const dz = Math.abs((levels.get(a.floorId) ?? 0) - (levels.get(b.floorId) ?? 0));
    return Math.round(dz * (pkg.routingDefaults?.floorChangeNominalM ?? 4) * 100) / 100 || 4;
  }
  void type;
  return Math.round(haversine(a.coordinates, b.coordinates) * 100) / 100;
}

export interface NewEdgeInput {
  type: EdgeType;
  direction: 'both' | 'oneway';
  accessible: boolean;
  status?: 'open' | 'closed';
  durationS?: number | null;
  checkpointId?: string | null;
}

export function addEdge(pkg: MapPackage, from: string, to: string, input: NewEdgeInput): { pkg: MapPackage; edge: NavEdge } | { error: 'sameNode' | 'exists' | 'missing' } {
  if (from === to) return { error: 'sameNode' };
  const a = pkg.nodes.find((n) => n.id === from);
  const b = pkg.nodes.find((n) => n.id === to);
  if (!a || !b) return { error: 'missing' };
  if (pkg.edges.some((e) => (e.from === from && e.to === to) || (e.from === to && e.to === from))) return { error: 'exists' };
  const edge: NavEdge = {
    id: `e_${from}__${to}`,
    from,
    to,
    type: input.type,
    distanceM: edgeLength(a, b, input.type, pkg),
    durationS: input.durationS ?? null,
    direction: input.direction,
    accessible: input.accessible,
    status: input.status ?? 'open',
    floorIds: a.floorId === b.floorId ? [a.floorId] : [a.floorId, b.floorId],
    checkpointId: input.checkpointId ?? null,
    zoneTransition: a.zone !== b.zone,
  };
  return { pkg: { ...pkg, edges: [...pkg.edges, edge] }, edge };
}

export function updateEdge(pkg: MapPackage, id: string, patch: Partial<NavEdge>): MapPackage {
  return { ...pkg, edges: pkg.edges.map((e) => (e.id === id ? { ...e, ...patch, id } : e)) };
}

export function deleteEdge(pkg: MapPackage, id: string): MapPackage {
  return { ...pkg, edges: pkg.edges.filter((e) => e.id !== id) };
}

export function splitEdge(pkg: MapPackage, edgeId: string): MapPackage {
  const e = pkg.edges.find((x) => x.id === edgeId);
  if (!e) return pkg;
  const a = pkg.nodes.find((n) => n.id === e.from)!;
  const b = pkg.nodes.find((n) => n.id === e.to)!;
  if (a.floorId !== b.floorId) return pkg;
  const mid: LonLat = [(a.coordinates[0] + b.coordinates[0]) / 2, (a.coordinates[1] + b.coordinates[1]) / 2];
  const { pkg: p1, node } = addNode(pkg, { floorId: a.floorId, coordinates: mid, type: 'corridor', zone: a.zone, terminalId: a.terminalId });
  const p2 = deleteEdge(p1, edgeId);
  const r1 = addEdge(p2, a.id, node.id, { type: e.type, direction: e.direction, accessible: e.accessible, status: e.status });
  if ('error' in r1) return pkg;
  const r2 = addEdge(r1.pkg, node.id, b.id, { type: e.type, direction: e.direction, accessible: e.accessible, status: e.status });
  return 'error' in r2 ? pkg : r2.pkg;
}

export interface NewFeatureInput {
  kind: FeatureKind;
  floorId: string;
  terminalId?: string;
  zone?: ZoneKind;
  name?: LocalizedText;
  geometry: GeoJSON.Polygon | GeoJSON.LineString;
}

export function addFeature(pkg: MapPackage, input: NewFeatureInput): MapPackage {
  const feature: MapFeature = {
    type: 'Feature',
    id: newId('f'),
    geometry: input.geometry,
    properties: { kind: input.kind, floorId: input.floorId, terminalId: input.terminalId, zone: input.zone, name: input.name },
  };
  return { ...pkg, features: { ...pkg.features, features: [...pkg.features.features, feature] } };
}

export function deleteFeatureAt(pkg: MapPackage, index: number): MapPackage {
  return { ...pkg, features: { ...pkg.features, features: pkg.features.features.filter((_, i) => i !== index) } };
}

export function addFloor(pkg: MapPackage, level: number, name: LocalizedText): MapPackage {
  const id = `L${level}`.replace('-', 'B');
  if (pkg.floors.some((f) => f.id === id)) return pkg;
  const floors = [...pkg.floors, { id, level, code: id, shortLabel: String(level), name, ordinal: level }].sort((a, b) => a.level - b.level);
  return { ...pkg, floors };
}

export function duplicateFloorGeometry(pkg: MapPackage, fromFloorId: string, toFloorId: string): MapPackage {
  const copies = pkg.features.features.filter((f) => f.properties.floorId === fromFloorId && (f.properties.kind === 'building' || f.properties.kind === 'exterior' || f.properties.kind === 'wall')).map((f) => ({ ...f, id: newId('f'), properties: { ...f.properties, floorId: toFloorId } }));
  return { ...pkg, features: { ...pkg.features, features: [...pkg.features.features, ...copies] } };
}

/** Convert a raw GeoJSON import into package features (and nodes for point features of routing kinds). */
export function importFeatures(pkg: MapPackage, geojson: GeoJSON.FeatureCollection, opts: { floorProperty: string; kindProperty: string; mode: 'merge' | 'replace'; terminalId?: string; sourceId: string }): { pkg: MapPackage; imported: number; skipped: number; warnings: string[]; floorsCreated: string[] } {
  const kinds: FeatureKind[] = ['building', 'exterior', 'restricted', 'corridor', 'checkpoint_area', 'room', 'wall', 'void'];
  const nodeTypes: NodeType[] = ['corridor', 'junction', 'gate', 'facility', 'elevator', 'escalator', 'stairs', 'checkpoint', 'entrance', 'landmark'];
  let next = opts.mode === 'replace' ? { ...pkg, features: { ...pkg.features, features: [] } } : pkg;
  const warnings: string[] = [];
  const floorsCreated: string[] = [];
  let imported = 0;
  let skipped = 0;
  const features: MapFeature[] = [...next.features.features];
  const nodes: NavNode[] = [...next.nodes];
  for (const f of geojson.features ?? []) {
    const props = (f.properties ?? {}) as Record<string, unknown>;
    const floorRaw = props[opts.floorProperty] ?? props.level ?? props.floor;
    const floorId = floorRaw === undefined || floorRaw === null ? null : /^-?\d+$/.test(String(floorRaw)) ? `L${String(floorRaw).replace('-', 'B')}` : String(floorRaw);
    if (!floorId) {
      skipped++;
      warnings.push(`Feature without floor property "${opts.floorProperty}" skipped`);
      continue;
    }
    if (!next.floors.some((fl) => fl.id === floorId)) {
      const level = Number(String(floorRaw).replace('L', '').replace('B', '-')) || 0;
      next = addFloor(next, level, { en: `Level ${level}` });
      floorsCreated.push(floorId);
    }
    const kindRaw = String(props[opts.kindProperty] ?? props.indoor ?? props.kind ?? '');
    if (f.geometry.type === 'Point') {
      const type = nodeTypes.includes(kindRaw as NodeType) ? (kindRaw as NodeType) : kindRaw === 'door' ? 'entrance' : 'landmark';
      nodes.push({ id: newId(`n_${floorId}_${type}`), floorId, terminalId: opts.terminalId ?? null, zone: (props.zone as ZoneKind) ?? 'unknown', coordinates: f.geometry.coordinates as LonLat, type, accessible: props.wheelchair !== 'no', name: typeof props.name === 'string' ? { en: props.name } : null, refId: null });
      imported++;
      continue;
    }
    if (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon' && f.geometry.type !== 'LineString') {
      skipped++;
      warnings.push(`Unsupported geometry ${f.geometry.type} skipped`);
      continue;
    }
    const kind: FeatureKind = kinds.includes(kindRaw as FeatureKind) ? (kindRaw as FeatureKind) : f.geometry.type === 'LineString' ? 'wall' : kindRaw === 'area' ? 'corridor' : 'room';
    features.push({ type: 'Feature', id: newId('f'), geometry: f.geometry, properties: { kind, floorId, terminalId: opts.terminalId, zone: props.zone as ZoneKind | undefined, name: typeof props.name === 'string' ? { en: props.name } : undefined, source: opts.sourceId } });
    imported++;
  }
  return { pkg: { ...next, features: { ...next.features, features }, nodes }, imported, skipped, warnings: [...new Set(warnings)], floorsCreated };
}
