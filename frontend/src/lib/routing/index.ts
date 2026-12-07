import type { Checkpoint, MapPackage, ZoneKind } from '@/lib/map-package/types';
import { astar } from './astar';
import { RoutingGraph } from './graph';
import { buildInstructions } from './instructions';
import { DEFAULT_ROUTE_OPTIONS, type RouteEndpoint, type RouteOptions, type RouteOutcome, type RouteResult } from './types';

export { RoutingGraph } from './graph';
export * from './types';
export { buildInstructions } from './instructions';

const graphCache = new WeakMap<MapPackage, RoutingGraph>();

/** Build (or reuse) the indexed graph for a package. */
export function graphFor(pkg: MapPackage): RoutingGraph {
  let g = graphCache.get(pkg);
  if (!g) {
    g = new RoutingGraph(pkg);
    graphCache.set(pkg, g);
  }
  return g;
}

export function resolveEndpoint(graph: RoutingGraph, ep: RouteEndpoint): { nodeId?: string; error?: 'gateNotFound' | 'nodeNotFound' } {
  if (ep.nodeId) return graph.nodes.has(ep.nodeId) ? { nodeId: ep.nodeId } : { error: 'nodeNotFound' };
  if (ep.gateCode) {
    const gate = graph.resolveGate(ep.gateCode);
    return gate ? { nodeId: gate.nodeId } : { error: 'gateNotFound' };
  }
  if (ep.facilityId) {
    const f = graph.facilities.get(ep.facilityId);
    return f ? { nodeId: f.nodeId } : { error: 'nodeNotFound' };
  }
  return { error: 'nodeNotFound' };
}

/**
 * Compute a route inside one airport. Never invents a path: when the graph does not connect
 * the two endpoints under the given options the outcome is `noRoute`.
 */
export function computeRoute(pkg: MapPackage, from: RouteEndpoint, to: RouteEndpoint, partial: Partial<RouteOptions> = {}): RouteOutcome {
  const graph = graphFor(pkg);
  const options: RouteOptions = { ...DEFAULT_ROUTE_OPTIONS, ...partial };
  const a = resolveEndpoint(graph, from);
  if (a.error) return { ok: false, error: a.error };
  const b = resolveEndpoint(graph, to);
  if (b.error) return { ok: false, error: b.error };
  if (a.nodeId === b.nodeId) return { ok: false, error: 'sameStartAndEnd' };

  const path = astar(graph, a.nodeId!, b.nodeId!, options);
  if (!path) return { ok: false, error: 'noRoute' };

  let distanceM = 0;
  let durationS = 0;
  let floorChanges = 0;
  let oneWay = false;
  const floorIds: string[] = [];
  const zones: ZoneKind[] = [];
  const checkpoints = new Map<string, Checkpoint>();
  const pushFloor = (f: string) => {
    if (floorIds[floorIds.length - 1] !== f) floorIds.push(f);
  };
  const pushZone = (z: ZoneKind) => {
    if (!zones.includes(z)) zones.push(z);
  };
  const startNode = graph.nodes.get(path.nodeIds[0])!;
  pushFloor(startNode.floorId);
  pushZone(startNode.zone);
  for (const arc of path.arcs) {
    const e = arc.edge;
    distanceM += e.distanceM;
    durationS += graph.edgeTime(e, options);
    if (e.direction === 'oneway') oneWay = true;
    if (e.type === 'elevator' || e.type === 'escalator' || e.type === 'stairs') floorChanges += 1;
    if (e.checkpointId) {
      const cp = graph.checkpoints.get(e.checkpointId);
      if (cp) checkpoints.set(cp.id, cp);
    }
    const to = graph.nodes.get(arc.to)!;
    pushFloor(to.floorId);
    pushZone(to.zone);
  }

  const route: RouteResult = {
    nodeIds: path.nodeIds,
    edgeIds: path.arcs.map((x) => x.edge.id),
    distanceM: Math.round(distanceM * 100) / 100,
    durationS: Math.round(durationS * 100) / 100,
    floorIds,
    floorChanges,
    zones,
    checkpoints: [...checkpoints.values()],
    oneWay,
    geometry: { type: 'LineString', coordinates: path.nodeIds.map((id) => graph.nodes.get(id)!.coordinates) },
    instructions: buildInstructions(graph, path.nodeIds, path.arcs),
  };
  return { ok: true, route };
}

/** Node ids reachable from `startId` under the options (used for "reachable from your position"). */
export function reachableFrom(pkg: MapPackage, startId: string, partial: Partial<RouteOptions> = {}): Set<string> {
  const graph = graphFor(pkg);
  const options: RouteOptions = { ...DEFAULT_ROUTE_OPTIONS, ...partial };
  const seen = new Set<string>([startId]);
  const stack = [startId];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const arc of graph.outgoing.get(cur) ?? []) {
      if (!graph.isUsable(arc, options) || seen.has(arc.to)) continue;
      seen.add(arc.to);
      stack.push(arc.to);
    }
  }
  return seen;
}

/**
 * Single-source shortest walking distances (metres, checkpoint penalties excluded) from `startId`
 * under the options. Used to sort places by real walking distance and to flag unreachable ones.
 */
export function distancesFrom(pkg: MapPackage, startId: string, partial: Partial<RouteOptions> = {}): Map<string, number> {
  const graph = graphFor(pkg);
  const options: RouteOptions = { ...DEFAULT_ROUTE_OPTIONS, ...partial };
  const dist = new Map<string, number>([[startId, 0]]);
  const done = new Set<string>();
  // Simple O(n²) selection is fine for indoor graphs (hundreds of nodes).
  const open = new Set<string>([startId]);
  while (open.size) {
    let best: string | null = null;
    let bestD = Infinity;
    for (const id of open) {
      const d = dist.get(id)!;
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    if (best === null) break;
    open.delete(best);
    done.add(best);
    for (const arc of graph.outgoing.get(best) ?? []) {
      if (!graph.isUsable(arc, options) || done.has(arc.to)) continue;
      const nd = bestD + arc.edge.distanceM;
      if (nd < (dist.get(arc.to) ?? Infinity)) {
        dist.set(arc.to, nd);
        open.add(arc.to);
      }
    }
  }
  return dist;
}
