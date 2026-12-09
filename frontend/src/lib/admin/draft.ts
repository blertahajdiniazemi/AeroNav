import { haversine } from '@/lib/geo';
import type { AirportRecord, EdgeType, FeatureKind, Floor, LocalizedText, LonLat, MapFeature, MapFeatureProperties, MapPackage, NavEdge, NavNode, NodeType, SecurityZone, Terminal, ZoneKind } from '@/lib/map-package/types';
import { localizedMessage } from './localized';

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

/** Adds a floor (named "Level n" in every language unless a name is given). */
export function addFloor(pkg: MapPackage, level: number, name?: LocalizedText): MapPackage {
  const id = `L${level}`.replace('-', 'B');
  if (pkg.floors.some((f) => f.id === id)) return pkg;
  const floors = [...pkg.floors, { id, level, code: id, shortLabel: String(level), name: name ?? localizedMessage('common.labels.level', { level }), ordinal: level }].sort((a, b) => a.level - b.level);
  return { ...pkg, floors };
}

export function duplicateFloorGeometry(pkg: MapPackage, fromFloorId: string, toFloorId: string): MapPackage {
  const copies = pkg.features.features.filter((f) => f.properties.floorId === fromFloorId && (f.properties.kind === 'building' || f.properties.kind === 'exterior' || f.properties.kind === 'wall')).map((f) => ({ ...f, id: newId('f'), properties: { ...f.properties, floorId: toFloorId } }));
  return { ...pkg, features: { ...pkg.features, features: [...pkg.features.features, ...copies] } };
}

const ZONE_KINDS: ZoneKind[] = ['landside', 'airside', 'airside_international', 'arrivals', 'arrivals_international', 'restricted', 'unknown'];

/** Localized text from a converter property: a string, or an object with at least `en`. */
function textOf(value: unknown): LocalizedText | undefined {
  if (typeof value === 'string') return value.trim() ? { en: value.trim() } : undefined;
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.en !== 'string' || !v.en.trim()) return undefined;
  const out: Record<string, string> = {};
  for (const k of ['en', 'sq', 'de']) {
    const s = v[k];
    if (typeof s === 'string' && s.trim()) out[k] = s.trim();
  }
  return out as unknown as LocalizedText;
}

function featureName(props: Record<string, unknown>): LocalizedText | undefined {
  const base = textOf(props.name);
  if (!base || typeof props.name !== 'string') return base;
  const out: Record<string, string> = { ...base };
  for (const k of ['sq', 'de']) {
    const s = props[`name:${k}`];
    if (typeof s === 'string' && s.trim()) out[k] = s.trim();
  }
  return out as unknown as LocalizedText;
}

/** Level from a floor reference such as `1`, `-1`, `L-1`, `L2` or `LB1` (the editor's id for level -1). */
export function levelFromFloorRef(raw: string): number | null {
  const m = /^[Ll]?(-?\d+)$/.exec(raw);
  if (m) return Number(m[1]);
  const b = /^[Ll]?B(\d+)$/.exec(raw);
  return b ? -Number(b[1]) : null;
}

function wallLines(geometry: GeoJSON.Geometry): GeoJSON.LineString[] {
  if (geometry.type === 'LineString') return [geometry];
  if (geometry.type === 'MultiLineString') return geometry.coordinates.map((coordinates) => ({ type: 'LineString', coordinates }));
  if (geometry.type === 'Polygon') return geometry.coordinates.map((coordinates) => ({ type: 'LineString', coordinates }));
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.flatMap((rings) => rings.map((coordinates) => ({ type: 'LineString' as const, coordinates })));
  return [];
}

export interface ImportOutcome {
  pkg: MapPackage;
  imported: number;
  skipped: number;
  warnings: string[];
  floorsCreated: string[];
  zonesImported: number;
}

/**
 * Convert a raw GeoJSON import into package features (and nodes for point features of routing kinds).
 *
 * Like the backend importer it reads two foreign members written by the converters: `floors`
 * (`[{id, level, code?, shortLabel?, name?}]`, matched to the draft's floors by level, missing ones created)
 * and `zones` (`[{floorId, zone, geometry, name?}]`, appended; replace mode replaces the zones).
 */
export function importFeatures(pkg: MapPackage, geojson: GeoJSON.FeatureCollection, opts: { floorProperty: string; kindProperty: string; mode: 'merge' | 'replace'; terminalId?: string; sourceId: string }): ImportOutcome {
  const kinds: FeatureKind[] = ['building', 'exterior', 'restricted', 'corridor', 'checkpoint_area', 'room', 'wall', 'void'];
  const nodeTypes: NodeType[] = ['corridor', 'junction', 'gate', 'facility', 'elevator', 'escalator', 'stairs', 'checkpoint', 'entrance', 'landmark'];
  const next = opts.mode === 'replace' ? { ...pkg, features: { ...pkg.features, features: [] } } : pkg;
  const warnings: string[] = [];
  const floorsCreated: string[] = [];
  let imported = 0;
  let skipped = 0;
  let floors: Floor[] = [...next.floors];
  let terminals: Terminal[] = next.terminals;
  const floorMap = new Map<string, string>();
  const features: MapFeature[] = [...next.features.features];
  const nodes: NavNode[] = [...next.nodes];
  const members = geojson as unknown as { floors?: unknown; zones?: unknown };

  const attachToTerminal = (floorId: string) => {
    const target = opts.terminalId ? terminals.find((t) => t.id === opts.terminalId) : terminals.length === 1 ? terminals[0] : undefined;
    if (!target || target.floorIds.includes(floorId)) return;
    const levelOf = (id: string) => floors.find((f) => f.id === id)?.level ?? 0;
    terminals = terminals.map((t) => (t === target ? { ...t, floorIds: [...t.floorIds, floorId].sort((a, b) => levelOf(a) - levelOf(b)) } : t));
  };
  const createFloor = (level: number, wanted?: string, extra?: { code?: string; shortLabel?: string; name?: LocalizedText }): string => {
    const taken = new Set(floors.map((f) => f.id));
    const base = `L${level}`.replace('-', 'B');
    let id = [wanted, base].find((c): c is string => !!c && !taken.has(c));
    for (let n = 2; !id; n++) if (!taken.has(`${base}_${n}`)) id = `${base}_${n}`;
    const floor: Floor = { id, level, code: (extra?.code || id).slice(0, 16), shortLabel: (extra?.shortLabel || String(level)).slice(0, 8), name: extra?.name ?? localizedMessage('common.labels.level', { level }), ordinal: level };
    floors = [...floors, floor].sort((a, b) => a.level - b.level);
    floorsCreated.push(id);
    attachToTerminal(id);
    return id;
  };
  const resolveFloor = (raw: unknown): string | null => {
    if (raw === undefined || raw === null || raw === '') return null;
    const text = String(raw).trim();
    const mapped = floorMap.get(text);
    if (mapped) return mapped;
    const direct = floors.find((f) => f.id === text || f.code === text || String(f.level) === text);
    if (direct) return direct.id;
    const level = levelFromFloorRef(text);
    if (level === null) return null;
    return floors.find((f) => f.level === level)?.id ?? createFloor(level);
  };

  if (Array.isArray(members.floors)) {
    members.floors.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        warnings.push(`floors[${idx}]: not an object, ignored`);
        return;
      }
      const e = entry as Record<string, unknown>;
      const level = Number(e.level ?? e.ordinal);
      if (e.level === null || !Number.isInteger(level)) {
        warnings.push(`floors[${idx}]: no integer level, ignored`);
        return;
      }
      const declaredId = String(e.id ?? `L${level}`).trim().slice(0, 32);
      const existing = floors.find((f) => f.level === level);
      const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
      floorMap.set(declaredId, existing ? existing.id : createFloor(level, declaredId, { code: str(e.code), shortLabel: str(e.shortLabel), name: textOf(e.name) }));
    });
  } else if (members.floors !== undefined) {
    warnings.push("'floors' is not a list; it was ignored");
  }

  for (const f of geojson.features ?? []) {
    const props = (f.properties ?? {}) as Record<string, unknown>;
    if (!f.geometry) {
      skipped++;
      warnings.push('Feature without geometry skipped');
      continue;
    }
    const floorRaw = props[opts.floorProperty] ?? props.level ?? props.floor;
    const floorId = resolveFloor(floorRaw);
    if (!floorId) {
      skipped++;
      warnings.push(`Feature without floor property "${opts.floorProperty}" skipped`);
      continue;
    }
    const kindRaw = String(props[opts.kindProperty] ?? props.indoor ?? props.kind ?? '');
    const name = featureName(props);
    if (f.geometry.type === 'Point') {
      const type = nodeTypes.includes(kindRaw as NodeType) ? (kindRaw as NodeType) : kindRaw === 'door' ? 'entrance' : 'landmark';
      nodes.push({ id: newId(`n_${floorId}_${type}`), floorId, terminalId: opts.terminalId ?? null, zone: (props.zone as ZoneKind) ?? 'unknown', coordinates: f.geometry.coordinates as LonLat, type, accessible: props.wheelchair !== 'no', name: name ?? null, refId: null });
      imported++;
      continue;
    }
    const lineal = f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString';
    if (!lineal && f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon') {
      skipped++;
      warnings.push(`Unsupported geometry ${f.geometry.type} skipped`);
      continue;
    }
    const kind: FeatureKind = kinds.includes(kindRaw as FeatureKind) ? (kindRaw as FeatureKind) : lineal ? 'wall' : kindRaw === 'area' ? 'corridor' : 'room';
    if (kind !== 'wall' && lineal) {
      skipped++;
      warnings.push(`${kind} requires a polygon geometry`);
      continue;
    }
    const properties: MapFeatureProperties = { kind, floorId, source: opts.sourceId };
    const terminalId = (typeof props.terminalId === 'string' && props.terminalId) || opts.terminalId;
    if (terminalId) properties.terminalId = terminalId;
    if (props.zone) properties.zone = props.zone as ZoneKind;
    if (name) properties.name = name;
    if (typeof props.category === 'string' && props.category) properties.category = props.category as MapFeatureProperties['category'];
    const geometries: GeoJSON.Geometry[] = kind === 'wall' ? wallLines(f.geometry) : [f.geometry];
    for (const geometry of geometries) {
      features.push({ type: 'Feature', id: newId('f'), geometry, properties: { ...properties } });
      imported++;
    }
  }

  let zones: SecurityZone[] = next.zones;
  let zonesImported = 0;
  if (Array.isArray(members.zones)) {
    if (opts.mode === 'replace' && members.zones.length > 0 && zones.length > 0) {
      warnings.push('replace mode removed existing zones');
      zones = [];
    }
    const added: SecurityZone[] = [];
    members.zones.forEach((entry, idx) => {
      const e = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      const zone = e.zone as ZoneKind;
      if (!ZONE_KINDS.includes(zone)) {
        warnings.push(`zones[${idx}]: unknown zone '${String(e.zone)}' (use one of ${ZONE_KINDS.join(', ')})`);
        return;
      }
      const floorId = resolveFloor(e.floorId);
      if (!floorId) {
        warnings.push(`zones[${idx}]: unknown floor`);
        return;
      }
      const geometry = e.geometry as GeoJSON.Geometry | undefined;
      if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) {
        warnings.push(`zones[${idx}]: a zone needs a polygon`);
        return;
      }
      const terminalId = (typeof e.terminalId === 'string' && e.terminalId) || opts.terminalId || null;
      added.push({ id: newId(`zone_${floorId}_${zone}`), floorId, terminalId, zone, name: textOf(e.name) ?? localizedMessage(`map.zones.${zone}`), geometry });
    });
    zones = [...zones, ...added];
    zonesImported = added.length;
  } else if (members.zones !== undefined) {
    warnings.push("'zones' is not a list; it was ignored");
  }

  return { pkg: { ...next, floors, terminals, zones, features: { ...next.features, features }, nodes }, imported, skipped, warnings: [...new Set(warnings)], floorsCreated, zonesImported };
}
