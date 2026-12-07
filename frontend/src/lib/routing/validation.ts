import { pointInPolygon, segmentsCross } from '@/lib/geo';
import type { LonLat, MapPackage, SourceRef } from '@/lib/map-package/types';
import { CHECKPOINT_EDGE_TYPES, VERTICAL_EDGE_TYPES } from '@/lib/map-package/types';
import { RoutingGraph } from './graph';
import { DEFAULT_ROUTE_OPTIONS } from './types';

export type ValidationRule =
  | 'disconnected_nodes'
  | 'invalid_polygon'
  | 'overlapping_geometry'
  | 'duplicate_gates'
  | 'edge_crosses_wall'
  | 'edge_crosses_prohibited'
  | 'missing_floor_connection'
  | 'inaccessible_elevator'
  | 'wrong_floor'
  | 'missing_source'
  | 'missing_license'
  | 'unverified_dataset'
  | 'zone_transition_without_checkpoint'
  | 'gate_without_node'
  | 'unreachable_gate';

export interface ValidationIssue {
  rule: ValidationRule;
  message: string;
  refs: string[];
}

export interface ValidationReport {
  passed: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface ReadinessScore {
  total: number;
  breakdown: Record<string, number>;
  licenceBlocked: boolean;
}

/** Source approval lookup: source id → approved? (unknown sources count as unresolved). */
export type SourceApproval = (source: SourceRef) => boolean | undefined;

const ringsOf = (g: GeoJSON.Geometry): number[][][] => {
  if (g.type === 'Polygon') return g.coordinates;
  if (g.type === 'MultiPolygon') return g.coordinates.flat();
  return [];
};

/**
 * Structural and topological validation of a map package. Mirrors the backend rule set so the
 * standalone/offline admin preview and the API report the same problems.
 */
export function validatePackage(pkg: MapPackage, approval?: SourceApproval): ValidationReport {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const graph = new RoutingGraph(pkg);
  const nodeIds = new Set(pkg.nodes.map((n) => n.id));

  // --- gates
  const seen = new Map<string, string[]>();
  for (const g of pkg.gates) {
    const key = g.code.toUpperCase();
    seen.set(key, [...(seen.get(key) ?? []), g.id]);
    if (!nodeIds.has(g.nodeId)) errors.push({ rule: 'gate_without_node', message: `Gate ${g.code} has no routing node`, refs: [g.id] });
  }
  for (const [code, ids] of seen) if (ids.length > 1) errors.push({ rule: 'duplicate_gates', message: `Gate code ${code} is used ${ids.length} times`, refs: ids });

  // --- edges reference nodes, floors consistent, zone transitions
  for (const e of pkg.edges) {
    const a = graph.nodes.get(e.from);
    const b = graph.nodes.get(e.to);
    if (!a || !b) {
      errors.push({ rule: 'disconnected_nodes', message: `Edge ${e.id} references a missing node`, refs: [e.id] });
      continue;
    }
    const floors = new Set([a.floorId, b.floorId]);
    if (e.floorIds.length !== floors.size || !e.floorIds.every((f) => floors.has(f))) {
      errors.push({ rule: 'wrong_floor', message: `Edge ${e.id} floorIds do not match its endpoints`, refs: [e.id] });
    }
    if (a.floorId !== b.floorId && !VERTICAL_EDGE_TYPES.has(e.type)) {
      errors.push({ rule: 'wrong_floor', message: `Edge ${e.id} changes floor but is not a vertical connection`, refs: [e.id] });
    }
    if (a.zone !== b.zone) {
      const isCheckpoint = CHECKPOINT_EDGE_TYPES.has(e.type);
      const isFlow = e.direction === 'oneway' && (VERTICAL_EDGE_TYPES.has(e.type) || e.type === 'door');
      if (!isCheckpoint && !isFlow) {
        errors.push({ rule: 'zone_transition_without_checkpoint', message: `Edge ${e.id} crosses from ${a.zone} to ${b.zone} without a checkpoint`, refs: [e.id] });
      }
    }
  }

  // --- disconnected nodes (no usable arc at all)
  for (const n of pkg.nodes) {
    const out = graph.outgoing.get(n.id) ?? [];
    const incoming = pkg.edges.some((e) => e.to === n.id || (e.direction === 'both' && e.from === n.id));
    if (out.length === 0 && !incoming) errors.push({ rule: 'disconnected_nodes', message: `Node ${n.id} is not connected`, refs: [n.id] });
  }

  // --- walls: planar edges must not cross wall lines on their floor
  const wallsByFloor = new Map<string, [LonLat, LonLat][]>();
  const prohibitedByFloor = new Map<string, GeoJSON.Polygon[]>();
  for (const f of pkg.features.features) {
    if (f.properties.kind === 'wall' && f.geometry.type === 'LineString') {
      const c = f.geometry.coordinates as LonLat[];
      const list = wallsByFloor.get(f.properties.floorId) ?? [];
      for (let i = 0; i < c.length - 1; i++) list.push([c[i], c[i + 1]]);
      wallsByFloor.set(f.properties.floorId, list);
    }
    if (f.properties.kind === 'restricted' && f.geometry.type === 'Polygon') {
      prohibitedByFloor.set(f.properties.floorId, [...(prohibitedByFloor.get(f.properties.floorId) ?? []), f.geometry]);
    }
    if (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon') {
      for (const ring of ringsOf(f.geometry)) {
        const closed = ring.length >= 4 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
        if (!closed) errors.push({ rule: 'invalid_polygon', message: `A ${f.properties.kind} polygon on ${f.properties.floorId} is not a closed ring`, refs: [String(f.id ?? f.properties.facilityId ?? f.properties.kind)] });
      }
    }
  }
  for (const e of pkg.edges) {
    const a = graph.nodes.get(e.from);
    const b = graph.nodes.get(e.to);
    if (!a || !b || a.floorId !== b.floorId) continue;
    for (const [w0, w1] of wallsByFloor.get(a.floorId) ?? []) {
      if (segmentsCross(a.coordinates, b.coordinates, w0, w1)) {
        errors.push({ rule: 'edge_crosses_wall', message: `Edge ${e.id} crosses a wall on ${a.floorId}`, refs: [e.id] });
        break;
      }
    }
    const mid: LonLat = [(a.coordinates[0] + b.coordinates[0]) / 2, (a.coordinates[1] + b.coordinates[1]) / 2];
    for (const poly of prohibitedByFloor.get(a.floorId) ?? []) {
      if (pointInPolygon(mid, poly) && pointInPolygon(a.coordinates, poly) && pointInPolygon(b.coordinates, poly)) {
        errors.push({ rule: 'edge_crosses_prohibited', message: `Edge ${e.id} runs through a restricted area on ${a.floorId}`, refs: [e.id] });
        break;
      }
    }
  }

  // --- floors with nodes but no vertical connection (only when more than one floor exists)
  if (pkg.floors.length > 1) {
    for (const fl of pkg.floors) {
      const hasNodes = pkg.nodes.some((n) => n.floorId === fl.id);
      const hasVertical = pkg.edges.some((e) => VERTICAL_EDGE_TYPES.has(e.type) && e.floorIds.includes(fl.id));
      if (hasNodes && !hasVertical) errors.push({ rule: 'missing_floor_connection', message: `Floor ${fl.id} has no elevator, escalator or stairs connection`, refs: [fl.id] });
    }
  }
  for (const n of pkg.nodes) if (n.type === 'elevator' && !n.accessible) errors.push({ rule: 'inaccessible_elevator', message: `Elevator node ${n.id} is marked inaccessible`, refs: [n.id] });

  // --- reachability of gates from every entrance (directed, default options)
  const entrances = pkg.nodes.filter((n) => n.type === 'entrance');
  if (entrances.length > 0 && pkg.gates.length > 0) {
    const reach = new Set<string>();
    for (const ent of entrances) {
      const stack = [ent.id];
      const seenIds = new Set<string>([ent.id]);
      while (stack.length) {
        const cur = stack.pop()!;
        for (const arc of graph.outgoing.get(cur) ?? []) {
          if (!graph.isUsable(arc, DEFAULT_ROUTE_OPTIONS) || seenIds.has(arc.to)) continue;
          seenIds.add(arc.to);
          stack.push(arc.to);
        }
      }
      for (const id of seenIds) reach.add(id);
    }
    for (const g of pkg.gates) if (nodeIds.has(g.nodeId) && !reach.has(g.nodeId)) errors.push({ rule: 'unreachable_gate', message: `Gate ${g.code} cannot be reached from any entrance`, refs: [g.id] });
  }

  // --- rooms overlapping (warning)
  const rooms = pkg.features.features.filter((f) => f.properties.kind === 'room' && f.geometry.type === 'Polygon');
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      if (rooms[i].properties.floorId !== rooms[j].properties.floorId) continue;
      const ri = rooms[i].geometry as GeoJSON.Polygon;
      const rj = rooms[j].geometry as GeoJSON.Polygon;
      const centroid = (p: GeoJSON.Polygon): LonLat => {
        const pts = p.coordinates[0].slice(0, -1);
        return [pts.reduce((s, c) => s + c[0], 0) / pts.length, pts.reduce((s, c) => s + c[1], 0) / pts.length];
      };
      if (pointInPolygon(centroid(ri), rj) || pointInPolygon(centroid(rj), ri)) {
        warnings.push({ rule: 'overlapping_geometry', message: `Rooms ${rooms[i].properties.facilityId} and ${rooms[j].properties.facilityId} overlap`, refs: [String(rooms[i].properties.facilityId), String(rooms[j].properties.facilityId)] });
      }
    }
  }

  // --- sources & licences
  if (!pkg.version.sources || pkg.version.sources.length === 0) {
    errors.push({ rule: 'missing_source', message: 'The map version lists no data source', refs: [pkg.version.id] });
  }
  for (const s of pkg.version.sources ?? []) {
    if (!s.license) errors.push({ rule: 'missing_license', message: `Source ${s.name} has no licence`, refs: [s.id] });
    if (approval) {
      const ok = approval(s);
      if (ok === undefined) errors.push({ rule: 'unverified_dataset', message: `Source ${s.name} is not registered`, refs: [s.id] });
      else if (!ok) errors.push({ rule: 'missing_license', message: `Source ${s.name} has not been approved`, refs: [s.id] });
    }
  }

  return { passed: errors.length === 0, errors, warnings };
}

/** Internal 0–100 readiness score (not a measure of verified navigation accuracy). */
export function readinessScore(pkg: MapPackage, allSourcesApproved: boolean): ReadinessScore {
  const breakdown: Record<string, number> = {};
  breakdown.licence = allSourcesApproved && pkg.version.sources.length > 0 ? 20 : 0;
  const floorsWithGeometry = pkg.floors.filter((f) => pkg.features.features.some((x) => x.properties.floorId === f.id && x.properties.kind === 'building'));
  breakdown.floorGeometry = pkg.floors.length ? Math.round((20 * floorsWithGeometry.length) / pkg.floors.length) : 0;
  const nodeIds = new Set(pkg.nodes.map((n) => n.id));
  const gatesWithNodes = pkg.gates.filter((g) => nodeIds.has(g.nodeId)).length;
  breakdown.gateCoverage = pkg.gates.length ? Math.round((15 * gatesWithNodes) / pkg.gates.length) : 0;
  const report = validatePackage(pkg);
  const unreachable = report.errors.filter((e) => e.rule === 'unreachable_gate' || e.rule === 'disconnected_nodes').length;
  breakdown.routingConnectivity = pkg.gates.length ? Math.max(0, 20 - unreachable * 2) : 0;
  breakdown.facilityCoverage = Math.min(10, Math.round((10 * pkg.facilities.length) / Math.max(1, pkg.gates.length / 2)));
  const known = pkg.facilities.filter((f) => f.accessibility.wheelchair !== 'unknown').length;
  breakdown.accessibility = pkg.facilities.length ? Math.round((10 * known) / pkg.facilities.length) : 0;
  const verified = pkg.airport.lastVerifiedAt ? Date.now() - Date.parse(pkg.airport.lastVerifiedAt) < 365 * 24 * 3600 * 1000 : false;
  breakdown.freshness = verified ? 5 : 0;
  const total = Object.values(breakdown).reduce((s, v) => s + v, 0);
  return { total, breakdown, licenceBlocked: !allSourcesApproved };
}
