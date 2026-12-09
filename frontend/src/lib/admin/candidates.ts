/**
 * Places point candidates from the OpenStreetMap indoor converter (`*.candidates.geojson`, see
 * backend/app/gis/osm_indoor.py) or the IMDF converter (backend/app/gis/imdf.py, also returned by an IMDF
 * import) into a draft package: gates, facilities, entrances and vertical connectors.
 *
 * Nothing is connected to the corridor network here. The nodes are created as they are, so that the GIS
 * administrator can connect them in the editor or let the backend's graph generator attach them. Gates are
 * created with status `unknown`, never `open`: the converter cannot know whether a gate is in service.
 */
import { pointInPolygon } from '@/lib/geo';
import type { Facility, FacilityCategory, Gate, LocalizedText, LonLat, MapPackage, NavNode, ZoneKind } from '@/lib/map-package/types';
import { addEdge, newId } from './draft';

export type CandidateKind = 'gate' | 'facility' | 'entrance' | 'connector' | 'door';
export type ConnectorType = 'elevator' | 'escalator' | 'stairs';

export interface CandidateProperties {
  candidate?: CandidateKind | string;
  levels?: (number | string)[];
  code?: string;
  category?: string;
  connectorType?: ConnectorType | string;
  direction?: 'up' | 'down' | string;
  name?: string;
  'name:en'?: string;
  'name:sq'?: string;
  'name:de'?: string;
  wheelchair?: string;
  osmId?: string;
  imdfId?: string;
  opening_hours?: string;
  website?: string;
  phone?: string;
}

export interface CandidatesSummary {
  total: number;
  byKind: Record<CandidateKind, number>;
  levels: number[];
  attribution: string | null;
}

export type SkipReason = 'unsupportedGeometry' | 'noFloor' | 'noCode' | 'duplicateGate' | 'unknownCategory' | 'singleLevelConnector' | 'unknownKind';

export interface PlaceCandidatesResult {
  pkg: MapPackage;
  gates: number;
  facilities: number;
  entrances: number;
  connectors: number;
  nodeIds: string[];
  skipped: Partial<Record<SkipReason, number>>;
}

export interface PlaceCandidatesOptions {
  /** Source reference recorded on created facilities (an approved source id, e.g. the OpenStreetMap source). */
  source: string;
  /** Terminal for created gates; falls back to the terminal that lists the floor, then to the first terminal. */
  terminalId?: string | null;
  /** Localised name for a facility without a name tag (typically the translated category label). */
  categoryName: (category: FacilityCategory) => LocalizedText;
  /** Only candidates on these floors are placed (default: all floors of the package). */
  floorIds?: string[];
}

const FACILITY_CATEGORIES: ReadonlySet<string> = new Set<FacilityCategory>([
  'restaurant', 'cafe', 'fast_food', 'duty_free', 'fashion', 'electronics', 'shop', 'pharmacy', 'toilets', 'baby_care', 'family', 'prayer_room',
  'smoking_area', 'lounge', 'charging', 'atm', 'currency_exchange', 'medical', 'information', 'taxi', 'train', 'bus', 'car_rental', 'parking',
  'check_in', 'self_check_in', 'baggage_claim', 'baggage_services',
]);
const CONNECTOR_TYPES: ReadonlySet<string> = new Set<ConnectorType>(['elevator', 'escalator', 'stairs']);
const KINDS: CandidateKind[] = ['gate', 'facility', 'entrance', 'connector', 'door'];
/** Seconds per vertical connection: fixed part + per level, mirrors the backend generator. */
const VERTICAL_DURATION: Record<ConnectorType, [number, number]> = { elevator: [60, 10], escalator: [0, 30], stairs: [0, 40] };

/** Recognises a candidates file; null for any other GeoJSON (plain geometry imports go through the Imports page). */
export function summarizeCandidates(collection: unknown): CandidatesSummary | null {
  const fc = collection as { type?: string; features?: GeoJSON.Feature[]; attribution?: string } | null;
  if (!fc || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) return null;
  const byKind: Record<CandidateKind, number> = { gate: 0, facility: 0, entrance: 0, connector: 0, door: 0 };
  const levels = new Set<number>();
  let total = 0;
  for (const f of fc.features) {
    const props = (f.properties ?? {}) as CandidateProperties;
    const kind = String(props.candidate ?? '');
    if (!KINDS.includes(kind as CandidateKind)) continue;
    byKind[kind as CandidateKind]++;
    total++;
    for (const level of props.levels ?? []) {
      const n = Number(level);
      if (Number.isInteger(n)) levels.add(n);
    }
  }
  if (total === 0) return null;
  return { total, byKind, levels: [...levels].sort((a, b) => a - b), attribution: typeof fc.attribution === 'string' ? fc.attribution : null };
}

function localizedName(props: CandidateProperties): LocalizedText | null {
  const en = props['name:en'] ?? props.name;
  if (!en) return null;
  const name: LocalizedText = { en };
  if (props['name:sq']) name.sq = props['name:sq'];
  if (props['name:de']) name.de = props['name:de'];
  return name;
}

function zoneAt(pkg: MapPackage, floorId: string, point: LonLat): ZoneKind {
  for (const z of pkg.zones) {
    if (z.floorId !== floorId) continue;
    const g = z.geometry as GeoJSON.Geometry;
    if ((g.type === 'Polygon' || g.type === 'MultiPolygon') && pointInPolygon(point, g)) return z.zone;
  }
  return 'unknown';
}

function terminalFor(pkg: MapPackage, floorId: string, preferred: string | null | undefined): string | null {
  if (preferred && pkg.terminals.some((t) => t.id === preferred)) return preferred;
  const listing = pkg.terminals.filter((t) => t.floorIds.includes(floorId));
  if (listing.length === 1) return listing[0].id;
  return pkg.terminals[0]?.id ?? null;
}

/** Creates nodes (and gate / facility records) for the candidates. Pure: returns a new package. */
export function placeCandidates(pkg: MapPackage, collection: GeoJSON.FeatureCollection, opts: PlaceCandidatesOptions): PlaceCandidatesResult {
  const floorByLevel = new Map(pkg.floors.map((f) => [f.level, f.id]));
  const allowed = opts.floorIds ? new Set(opts.floorIds) : null;
  const skipped: Partial<Record<SkipReason, number>> = {};
  const skip = (reason: SkipReason) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1;
  };
  const existingGateCodes = new Set(pkg.gates.map((g) => g.code.toUpperCase()));
  const nodes: NavNode[] = [...pkg.nodes];
  const gates: Gate[] = [...pkg.gates];
  const facilities: Facility[] = [...pkg.facilities];
  const nodeIds: string[] = [];
  let next: MapPackage = pkg;
  let gateCount = 0;
  let facilityCount = 0;
  let entranceCount = 0;
  let connectorCount = 0;
  const pendingVertical: { from: string; to: string; type: ConnectorType; direction: 'both' | 'oneway'; accessible: boolean; durationS: number }[] = [];

  for (const f of collection.features ?? []) {
    const props = (f.properties ?? {}) as CandidateProperties;
    const kind = String(props.candidate ?? '');
    if (!KINDS.includes(kind as CandidateKind)) {
      skip('unknownKind');
      continue;
    }
    if (kind === 'door') continue; // doors inform the generator; they are not routing nodes on their own
    if (!f.geometry || f.geometry.type !== 'Point') {
      skip('unsupportedGeometry');
      continue;
    }
    const coordinates = f.geometry.coordinates.slice(0, 2) as LonLat;
    const floorIds = [...new Set((props.levels ?? []).map((l) => floorByLevel.get(Number(l))).filter((id): id is string => !!id && (!allowed || allowed.has(id))))];
    if (floorIds.length === 0) {
      skip('noFloor');
      continue;
    }
    const name = localizedName(props);
    if (kind === 'connector') {
      const type = String(props.connectorType ?? '');
      if (!CONNECTOR_TYPES.has(type)) {
        skip('unknownKind');
        continue;
      }
      if (floorIds.length < 2) {
        skip('singleLevelConnector');
        continue;
      }
      const ordered = [...floorIds].sort((a, b) => (pkg.floors.find((x) => x.id === a)?.level ?? 0) - (pkg.floors.find((x) => x.id === b)?.level ?? 0));
      const accessible = type === 'elevator';
      const created: string[] = [];
      for (const floorId of ordered) {
        const node: NavNode = { id: newId(`n_${floorId}_${type}`), floorId, terminalId: terminalFor(pkg, floorId, opts.terminalId), zone: zoneAt(pkg, floorId, coordinates), coordinates, type: type as ConnectorType, accessible, name, refId: null };
        nodes.push(node);
        created.push(node.id);
      }
      const [base, perLevel] = VERTICAL_DURATION[type as ConnectorType];
      for (let i = 0; i + 1 < ordered.length; i++) {
        const levelsApart = Math.abs((pkg.floors.find((x) => x.id === ordered[i + 1])?.level ?? 0) - (pkg.floors.find((x) => x.id === ordered[i])?.level ?? 0)) || 1;
        const down = type === 'escalator' && props.direction === 'down';
        pendingVertical.push({ from: down ? created[i + 1] : created[i], to: down ? created[i] : created[i + 1], type: type as ConnectorType, direction: type === 'escalator' && (props.direction === 'up' || props.direction === 'down') ? 'oneway' : 'both', accessible, durationS: base + perLevel * levelsApart });
      }
      nodeIds.push(...created);
      connectorCount++;
      continue;
    }
    const floorId = floorIds[0];
    const zone = zoneAt(pkg, floorId, coordinates);
    if (kind === 'gate') {
      const code = String(props.code ?? '').trim().toUpperCase();
      if (!code) {
        skip('noCode');
        continue;
      }
      if (existingGateCodes.has(code)) {
        skip('duplicateGate');
        continue;
      }
      existingGateCodes.add(code);
      const gate: Gate = { id: newId('gate'), code, terminalId: terminalFor(pkg, floorId, opts.terminalId) ?? '', floorId, zone, coordinates, nodeId: '', status: 'unknown' };
      const node: NavNode = { id: newId(`n_${floorId}_gate`), floorId, terminalId: gate.terminalId || null, zone, coordinates, type: 'gate', accessible: true, name, refId: gate.id };
      gate.nodeId = node.id;
      nodes.push(node);
      gates.push(gate);
      nodeIds.push(node.id);
      gateCount++;
      continue;
    }
    if (kind === 'facility') {
      const category = String(props.category ?? '');
      if (!FACILITY_CATEGORIES.has(category)) {
        skip('unknownCategory');
        continue;
      }
      const facilityName = name ?? opts.categoryName(category as FacilityCategory);
      const wheelchair = props.wheelchair === 'yes' || props.wheelchair === 'no' ? props.wheelchair : 'unknown';
      const facility: Facility = {
        id: newId('fac'), category: category as FacilityCategory, name: facilityName, description: null, terminalId: terminalFor(pkg, floorId, opts.terminalId), floorId, zone, coordinates, nodeId: '',
        openingHours: props.opening_hours ? { text: props.opening_hours } : null, contact: props.phone ?? null, website: props.website ?? null, accessibility: { wheelchair }, source: opts.source, verifiedAt: null, sponsored: false,
      };
      const node: NavNode = { id: newId(`n_${floorId}_facility`), floorId, terminalId: facility.terminalId, zone, coordinates, type: 'facility', accessible: wheelchair !== 'no', name: facilityName, refId: facility.id };
      facility.nodeId = node.id;
      nodes.push(node);
      facilities.push(facility);
      nodeIds.push(node.id);
      facilityCount++;
      continue;
    }
    // entrance
    const node: NavNode = { id: newId(`n_${floorId}_entrance`), floorId, terminalId: terminalFor(pkg, floorId, opts.terminalId), zone, coordinates, type: 'entrance', accessible: props.wheelchair !== 'no', name, refId: null };
    nodes.push(node);
    nodeIds.push(node.id);
    entranceCount++;
  }

  next = { ...pkg, nodes, gates, facilities };
  for (const v of pendingVertical) {
    const r = addEdge(next, v.from, v.to, { type: v.type, direction: v.direction, accessible: v.accessible, durationS: v.durationS });
    if ('pkg' in r) next = r.pkg;
  }
  return { pkg: next, gates: gateCount, facilities: facilityCount, entrances: entranceCount, connectors: connectorCount, nodeIds, skipped };
}
