import { haversine } from '@/lib/geo';
import type { Arc, RoutingGraph } from './graph';
import { MinHeap } from './heap';
import type { RouteOptions } from './types';

export interface PathResult {
  nodeIds: string[];
  arcs: Arc[];
  cost: number;
}

/**
 * A* shortest path over the directed routing graph.
 * The heuristic is the straight-line distance (shortest profile) or the fastest conceivable
 * travel time over that distance (fastest profile), scaled by 0.999 so it stays admissible.
 */
export function astar(graph: RoutingGraph, startId: string, goalId: string, options: RouteOptions): PathResult | null {
  const goal = graph.nodes.get(goalId);
  const start = graph.nodes.get(startId);
  if (!goal || !start) return null;
  if (startId === goalId) return { nodeIds: [startId], arcs: [], cost: 0 };

  const speed = graph.speed(options);
  const factor = graph.defaults.movingWalkwayFactor;
  const h = (nodeId: string): number => {
    const n = graph.nodes.get(nodeId)!;
    const d = haversine(n.coordinates, goal.coordinates) * 0.999;
    return options.profile === 'shortest' ? d : d / (speed * factor);
  };

  const gScore = new Map<string, number>([[startId, 0]]);
  const cameFrom = new Map<string, Arc>();
  const closed = new Set<string>();
  const open = new MinHeap<string>();
  open.push({ f: h(startId), g: 0, value: startId });

  while (open.size > 0) {
    const current = open.pop()!;
    const id = current.value;
    if (closed.has(id)) continue;
    if (id === goalId) break;
    closed.add(id);
    const g = gScore.get(id)!;
    for (const arc of graph.outgoing.get(id) ?? []) {
      if (closed.has(arc.to)) continue;
      if (!graph.isUsable(arc, options)) continue;
      const tentative = g + graph.edgeCost(arc.edge, options);
      const known = gScore.get(arc.to);
      if (known === undefined || tentative < known - 1e-9) {
        gScore.set(arc.to, tentative);
        cameFrom.set(arc.to, arc);
        open.push({ f: tentative + h(arc.to), g: tentative, value: arc.to });
      }
    }
  }

  if (!cameFrom.has(goalId)) return null;
  const arcs: Arc[] = [];
  let cur = goalId;
  while (cur !== startId) {
    const arc = cameFrom.get(cur)!;
    arcs.push(arc);
    cur = arc.from;
  }
  arcs.reverse();
  return { nodeIds: [startId, ...arcs.map((a) => a.to)], arcs, cost: gScore.get(goalId)! };
}
