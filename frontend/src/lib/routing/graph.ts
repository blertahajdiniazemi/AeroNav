import type {
  Checkpoint,
  Facility,
  Floor,
  Gate,
  LocalizedText,
  MapPackage,
  NavEdge,
  NavNode,
  RoutingDefaults,
} from '@/lib/map-package/types';
import { VERTICAL_EDGE_TYPES, CHECKPOINT_EDGE_TYPES } from '@/lib/map-package/types';
import type { RouteOptions } from './types';

export const DEFAULT_ROUTING_DEFAULTS: RoutingDefaults = {
  walkingSpeedMps: 1.25,
  checkpointPenaltyM: 300,
  movingWalkwayFactor: 1.6,
  floorChangeNominalM: 4,
};

const DEFAULT_VERTICAL_DURATION: Record<string, number> = { elevator: 70, escalator: 30, stairs: 40 };

/** A directed traversal of an edge (edges with direction 'both' produce two). */
export interface Arc {
  edge: NavEdge;
  from: string;
  to: string;
}

/**
 * Indexed, read-only view over a map package's routing graph.
 * Building it is O(n + e); routing queries reuse it.
 */
export class RoutingGraph {
  readonly nodes = new Map<string, NavNode>();
  readonly edges = new Map<string, NavEdge>();
  readonly outgoing = new Map<string, Arc[]>();
  readonly floors = new Map<string, Floor>();
  readonly gatesByCode = new Map<string, Gate>();
  readonly facilities = new Map<string, Facility>();
  readonly checkpoints = new Map<string, Checkpoint>();
  readonly nodeNames = new Map<string, LocalizedText>();
  readonly defaults: RoutingDefaults;

  constructor(readonly pkg: MapPackage) {
    this.defaults = { ...DEFAULT_ROUTING_DEFAULTS, ...(pkg.routingDefaults ?? {}) };
    for (const n of pkg.nodes) this.nodes.set(n.id, n);
    for (const f of pkg.floors) this.floors.set(f.id, f);
    for (const g of pkg.gates) {
      this.gatesByCode.set(g.code.toUpperCase(), g);
      this.nodeNames.set(g.nodeId, { en: `Gate ${g.code}`, sq: `Porta ${g.code}`, de: `Gate ${g.code}` });
    }
    for (const f of pkg.facilities) {
      this.facilities.set(f.id, f);
      this.nodeNames.set(f.nodeId, f.name);
    }
    for (const c of pkg.checkpoints) this.checkpoints.set(c.id, c);
    for (const n of pkg.nodes) if (n.name && !this.nodeNames.has(n.id)) this.nodeNames.set(n.id, n.name);
    for (const e of pkg.edges) {
      this.edges.set(e.id, e);
      this.addArc({ edge: e, from: e.from, to: e.to });
      if (e.direction === 'both') this.addArc({ edge: e, from: e.to, to: e.from });
    }
  }

  private addArc(arc: Arc) {
    const list = this.outgoing.get(arc.from);
    if (list) list.push(arc);
    else this.outgoing.set(arc.from, [arc]);
  }

  displayName(nodeId: string): LocalizedText {
    return this.nodeNames.get(nodeId) ?? { en: nodeId };
  }

  floorLevel(floorId: string): number {
    return this.floors.get(floorId)?.level ?? 0;
  }

  speed(options: RouteOptions): number {
    return options.walkingSpeedMps && options.walkingSpeedMps > 0 ? options.walkingSpeedMps : this.defaults.walkingSpeedMps;
  }

  /** Whether an arc may be traversed under the given options. */
  isUsable(arc: Arc, options: RouteOptions): boolean {
    const e = arc.edge;
    if (e.status !== 'open') return false;
    if (options.wheelchair) {
      if (!e.accessible) return false;
      const a = this.nodes.get(arc.from);
      const b = this.nodes.get(arc.to);
      if (!a?.accessible || !b?.accessible) return false;
    }
    if ((options.avoidStairs || options.elevatorsOnly) && e.type === 'stairs') return false;
    if ((options.avoidEscalators || options.elevatorsOnly) && e.type === 'escalator') return false;
    return true;
  }

  /** Walking time of an edge in seconds (without checkpoint penalties). */
  edgeTime(e: NavEdge, options: RouteOptions): number {
    if (VERTICAL_EDGE_TYPES.has(e.type)) {
      return e.durationS ?? DEFAULT_VERTICAL_DURATION[e.type] ?? 60;
    }
    const factor = e.type === 'moving_walkway' ? this.defaults.movingWalkwayFactor : 1;
    return e.distanceM / (this.speed(options) * factor);
  }

  /** A* edge cost under the selected profile. */
  edgeCost(e: NavEdge, options: RouteOptions): number {
    const penaltyM = CHECKPOINT_EDGE_TYPES.has(e.type) ? this.defaults.checkpointPenaltyM : 0;
    if (options.profile === 'shortest') return e.distanceM + penaltyM;
    return this.edgeTime(e, options) + penaltyM / this.speed(options);
  }

  resolveGate(code: string): Gate | undefined {
    return this.gatesByCode.get(code.trim().toUpperCase());
  }
}
