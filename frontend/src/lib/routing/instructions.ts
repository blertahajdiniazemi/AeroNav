import { heading, turnAngle } from '@/lib/geo';
import type { LocalizedText, NavNode } from '@/lib/map-package/types';
import { CHECKPOINT_EDGE_TYPES, VERTICAL_EDGE_TYPES } from '@/lib/map-package/types';
import type { Arc, RoutingGraph } from './graph';
import type { Instruction, InstructionType } from './types';

const SHORT_FINAL_SEGMENT_M = 40;

function turnType(a: number): InstructionType | null {
  const abs = Math.abs(a);
  if (abs < 25) return null;
  const right = a > 0;
  if (abs <= 55) return right ? 'slight_right' : 'slight_left';
  if (abs <= 125) return right ? 'turn_right' : 'turn_left';
  if (abs <= 160) return right ? 'sharp_right' : 'sharp_left';
  return 'u_turn';
}

function isWalking(arc: Arc): boolean {
  return !VERTICAL_EDGE_TYPES.has(arc.edge.type) && !CHECKPOINT_EDGE_TYPES.has(arc.edge.type);
}

function isDoorEvent(graph: RoutingGraph, arc: Arc): 'enter' | 'exit' | null {
  if (arc.edge.type !== 'door') return null;
  if (graph.nodes.get(arc.to)?.type === 'entrance') return 'exit';
  if (graph.nodes.get(arc.from)?.type === 'entrance') return 'enter';
  return null;
}

/** Nearest facility node directly adjacent (one edge) to a node on the same floor. */
function landmarkAt(graph: RoutingGraph, node: NavNode): LocalizedText | undefined {
  let best: { d: number; name: LocalizedText } | undefined;
  for (const arc of graph.outgoing.get(node.id) ?? []) {
    const other = graph.nodes.get(arc.to);
    if (!other || other.type !== 'facility' || other.floorId !== node.floorId) continue;
    const d = arc.edge.distanceM;
    if (!best || d < best.d) best = { d, name: graph.displayName(other.id) };
  }
  return best?.name;
}

interface Segment {
  distanceM: number;
  floorId: string;
  startNodeId: string;
  enteringTurn: number | null; // turn angle into this segment (null if none)
}

/**
 * Turn the arc sequence of a route into structured, language-neutral instructions.
 * Text is rendered later by the UI (or by the API when a locale is requested).
 */
export function buildInstructions(graph: RoutingGraph, nodeIds: string[], arcs: Arc[]): Instruction[] {
  const out: Instruction[] = [];
  const startNode = graph.nodes.get(nodeIds[0])!;
  const destNode = graph.nodes.get(nodeIds[nodeIds.length - 1])!;
  out.push({ type: 'depart', distanceM: 0, floorId: startNode.floorId, nodeId: startNode.id, target: graph.displayName(startNode.id) });

  let segment: Segment | null = null;
  let lastHeading: number | null = null;
  // index in `out` of the turn instruction that opened the current segment (for folding into arrive)
  let segmentTurnIndex: number | null = null;

  const flush = () => {
    if (segment && segment.distanceM > 0) {
      out.push({ type: 'straight', distanceM: round(segment.distanceM), floorId: segment.floorId, nodeId: segment.startNodeId });
    }
    segment = null;
    segmentTurnIndex = null;
  };

  for (let i = 0; i < arcs.length; i++) {
    const arc = arcs[i];
    const from = graph.nodes.get(arc.from)!;
    const to = graph.nodes.get(arc.to)!;
    const e = arc.edge;

    if (VERTICAL_EDGE_TYPES.has(e.type)) {
      flush();
      const up = graph.floorLevel(to.floorId) > graph.floorLevel(from.floorId);
      const type = `${e.type}_${up ? 'up' : 'down'}` as InstructionType;
      out.push({ type, distanceM: 0, floorId: from.floorId, nodeId: from.id, targetFloorId: to.floorId });
      lastHeading = null;
      continue;
    }
    if (CHECKPOINT_EDGE_TYPES.has(e.type)) {
      flush();
      const cp = e.checkpointId ? graph.checkpoints.get(e.checkpointId) : undefined;
      const type: InstructionType = e.type === 'security_checkpoint' ? 'security' : e.type === 'passport_control' ? 'passport' : 'customs';
      out.push({
        type,
        distanceM: round(e.distanceM),
        floorId: from.floorId,
        nodeId: from.id,
        checkpoint: cp ? { id: cp.id, type: cp.type, name: cp.name } : undefined,
        target: cp?.name,
      });
      lastHeading = null;
      continue;
    }
    const door = isDoorEvent(graph, arc);
    if (door) {
      flush();
      const entrance = door === 'exit' ? to : from;
      out.push({ type: door, distanceM: round(e.distanceM), floorId: from.floorId, nodeId: from.id, target: graph.displayName(entrance.id) });
      lastHeading = null;
      continue;
    }
    if (e.type === 'moving_walkway') {
      flush();
      out.push({ type: 'moving_walkway', distanceM: round(e.distanceM), floorId: from.floorId, nodeId: from.id });
      lastHeading = null;
      continue;
    }

    // ordinary walking edge. Zero-length connector edges (e.g. between an elevator node and the
    // adjacent corridor node) carry no direction and must not produce turns.
    const zeroLength = e.distanceM < 0.01;
    const h = zeroLength ? null : heading(from.coordinates, to.coordinates);
    let enteringTurn: number | null = null;
    // Turns are only announced between two walking segments. Directly after a door, floor change,
    // checkpoint or moving walkway the passenger's orientation is not reliable, so the next segment
    // simply starts with "continue straight" (identical behaviour in the Python engine).
    if (lastHeading !== null && h !== null && segment) {
      const a = turnAngle(lastHeading, h);
      const tt = turnType(a);
      if (tt) {
        flush();
        out.push({ type: tt, distanceM: 0, floorId: from.floorId, nodeId: from.id, landmark: landmarkAt(graph, from) });
        segmentTurnIndex = out.length - 1;
        enteringTurn = a;
      }
    }
    if (!segment) {
      segment = { distanceM: 0, floorId: from.floorId, startNodeId: from.id, enteringTurn };
    }
    segment.distanceM += e.distanceM;
    if (h !== null) lastHeading = h;
  }

  // Arrival: fold a short final segment (and the turn into it) into the arrive instruction.
  const dest = graph.displayName(destNode.id);
  if (segment && segment.distanceM <= SHORT_FINAL_SEGMENT_M) {
    const seg: Segment = segment;
    if (segmentTurnIndex !== null) out.splice(segmentTurnIndex, 1);
    const a = seg.enteringTurn;
    const side: Instruction['side'] = a === null || Math.abs(a) <= 25 ? 'ahead' : a < 0 ? 'left' : 'right';
    out.push({ type: 'arrive', distanceM: round(seg.distanceM), floorId: destNode.floorId, nodeId: destNode.id, target: dest, side });
  } else {
    flush();
    out.push({ type: 'arrive', distanceM: 0, floorId: destNode.floorId, nodeId: destNode.id, target: dest, side: 'ahead' });
  }
  return out;
}

function round(x: number): number {
  return Math.round(x * 100) / 100;
}
