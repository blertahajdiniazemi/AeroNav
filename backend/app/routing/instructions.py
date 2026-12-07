"""Structured turn-by-turn instruction generation (see docs/api.md for the rule set)."""
from __future__ import annotations

from dataclasses import dataclass

from app.core.i18n import translate
from app.routing.graph import Graph, GraphEdge, turn_angle
from app.schemas.navigation import CheckpointSummary, Instruction

TURN_SLIGHT, TURN_NORMAL, TURN_SHARP, TURN_U = 25.0, 55.0, 125.0, 160.0
ARRIVE_FOLD_M = 40.0


@dataclass
class _Run:
    start_node: str
    floor_id: str
    distance: float = 0.0
    last_edge: GraphEdge | None = None
    last_from: str | None = None
    last_to: str | None = None


def _turn_type(a: float) -> str | None:
    mag = abs(a)
    if mag < TURN_SLIGHT:
        return None
    side = "right" if a > 0 else "left"
    if mag > TURN_U:
        return "u_turn"
    if mag >= TURN_SHARP:
        return f"sharp_{side}"
    if mag >= TURN_NORMAL:
        return f"turn_{side}"
    return f"slight_{side}"


def _checkpoint_summary(graph: Graph, edge: GraphEdge, from_id: str) -> CheckpointSummary:
    kind = {"security_checkpoint": "security", "passport_control": "passport", "customs": "customs"}[edge.type]
    cp = graph.checkpoints.get(edge.checkpoint_id or "")
    if cp is not None:
        return CheckpointSummary(id=cp.id, type=cp.type, name=cp.name)
    name = graph.display_name(from_id) or {"en": kind}
    return CheckpointSummary(id=edge.checkpoint_id or edge.id, type=kind, name=name)  # type: ignore[arg-type]


def build_instructions(graph: Graph, node_ids: list[str], edges: list[GraphEdge], locale: str | None = None) -> list[Instruction]:
    if not node_ids:
        return []
    start, goal = node_ids[0], node_ids[-1]
    out: list[Instruction] = [Instruction(type="depart", distance_m=0, floor_id=graph.nodes[start].floor_id, node_id=start, target=graph.display_name(start))]
    # bookkeeping for arrival folding
    turn_angles: dict[int, float] = {}  # index in `out` -> angle of turn instruction
    final_run_index: int | None = None  # index of the final straight (S) in `out`

    run: _Run | None = None

    def flush(run_: _Run | None) -> int | None:
        if run_ is None or run_.distance <= 0:
            return None
        target = graph.display_name(run_.last_to) if run_.last_to else None
        out.append(Instruction(type="straight", distance_m=round(run_.distance, 2), floor_id=run_.floor_id, node_id=run_.start_node, target=target))
        return len(out) - 1

    for i, edge in enumerate(edges):
        u, v = node_ids[i], node_ids[i + 1]
        nu, nv = graph.nodes[u], graph.nodes[v]
        is_door_event = edge.type == "door" and (nv.type == "entrance" or nu.type == "entrance")
        if edge.is_vertical or edge.is_checkpoint or edge.type == "moving_walkway" or is_door_event:
            flush(run)
            run = None
            if edge.is_vertical:
                up = graph.floor_level(nv.floor_id) > graph.floor_level(nu.floor_id)
                out.append(Instruction(type=f"{edge.type}_{'up' if up else 'down'}", distance_m=0, floor_id=nu.floor_id, node_id=u, target_floor_id=nv.floor_id, target=graph.display_name(u)))
            elif edge.is_checkpoint:
                kind = {"security_checkpoint": "security", "passport_control": "passport", "customs": "customs"}[edge.type]
                out.append(Instruction(type=kind, distance_m=round(edge.distance_m, 2), floor_id=nu.floor_id, node_id=u, checkpoint=_checkpoint_summary(graph, edge, u)))
            elif edge.type == "moving_walkway":
                out.append(Instruction(type="moving_walkway", distance_m=round(edge.distance_m, 2), floor_id=nu.floor_id, node_id=u))
            else:  # door at an entrance
                if nv.type == "entrance":
                    out.append(Instruction(type="exit", distance_m=round(edge.distance_m, 2), floor_id=nu.floor_id, node_id=v, target=graph.display_name(v)))
                else:
                    out.append(Instruction(type="enter", distance_m=round(edge.distance_m, 2), floor_id=nu.floor_id, node_id=u, target=graph.display_name(u)))
            continue
        # ordinary walking edge. Zero-length edges (coincident endpoints, e.g. a vertical node sitting on a
        # corridor node) carry no heading: they join the run but never create or compare a heading.
        zero_length = edge.distance_m <= 0 or (nu.lon == nv.lon and nu.lat == nv.lat)
        if not zero_length and run is not None and run.last_from is not None and run.last_to is not None:
            a = turn_angle(graph.heading(run.last_from, run.last_to), graph.heading(u, v))
            tt = _turn_type(a)
            if tt is not None:
                flush(run)
                out.append(Instruction(type=tt, distance_m=0, floor_id=nu.floor_id, node_id=u, landmark=graph.adjacent_landmark(u, exclude={start, goal})))
                turn_angles[len(out) - 1] = a
                run = None
        if run is None:
            run = _Run(start_node=u, floor_id=nu.floor_id)
        run.distance += edge.distance_m
        if not zero_length:
            run.last_edge, run.last_from, run.last_to = edge, u, v
        elif run.last_to is not None:
            run.last_to = v  # keep the run's end node current for the `target` label

    final_run_index = flush(run)
    final_distance = run.distance if run is not None else 0.0

    side = "ahead"
    arrive_distance = 0.0
    if final_run_index is not None and final_distance <= ARRIVE_FOLD_M:
        arrive_distance = round(final_distance, 2)
        out.pop(final_run_index)
        prev_index = final_run_index - 1
        if prev_index in turn_angles:
            a = turn_angles[prev_index]
            if a < -TURN_SLIGHT:
                side = "left"
            elif a > TURN_SLIGHT:
                side = "right"
            out.pop(prev_index)
    out.append(Instruction(type="arrive", distance_m=arrive_distance, floor_id=graph.nodes[goal].floor_id, node_id=goal, side=side, target=graph.display_name(goal)))  # type: ignore[arg-type]

    if locale:
        for ins in out:
            ins.text = render_text(graph, ins, locale)
    return out


def _lt(text: dict | None, locale: str) -> str:
    if not text:
        return ""
    if hasattr(text, "model_dump"):
        text = text.model_dump(exclude_none=True)  # type: ignore[union-attr]
    return text.get(locale) or text.get("en") or ""  # type: ignore[union-attr]


def render_text(graph: Graph, ins: Instruction, locale: str) -> str:
    t = ins.type
    dist = translate(locale, "common.labels.meters", count=int(round(ins.distance_m)))
    target = _lt(ins.target.model_dump(exclude_none=True) if ins.target else None, locale)
    landmark = _lt(ins.landmark.model_dump(exclude_none=True) if ins.landmark else None, locale)
    key_base = "route.instructions."
    if t == "depart":
        return translate(locale, key_base + "depart", place=target)
    if t == "straight":
        return translate(locale, key_base + ("straightTowards" if target else "straight"), distance=dist, target=target)
    if t in ("turn_left", "turn_right", "slight_left", "slight_right"):
        camel = {"turn_left": "turnLeft", "turn_right": "turnRight", "slight_left": "slightLeft", "slight_right": "slightRight"}[t]
        return translate(locale, key_base + (camel + "After" if landmark else camel), landmark=landmark)
    if t in ("sharp_left", "sharp_right"):
        return translate(locale, key_base + ("sharpLeft" if t == "sharp_left" else "sharpRight"))
    if t == "u_turn":
        return translate(locale, key_base + "uTurn")
    if t.endswith("_up") or t.endswith("_down"):
        kind, direction = t.rsplit("_", 1)
        floor_name = translate(locale, "common.labels.level", level=graph.floor_level(ins.target_floor_id or ""))
        key = {"elevator": "takeElevator", "escalator": "takeEscalator", "stairs": "takeStairs"}[kind] + direction.capitalize()
        return translate(locale, key_base + key, floor=floor_name)
    if t in ("security", "passport", "customs"):
        name = _lt(ins.checkpoint.name.model_dump(exclude_none=True), locale) if ins.checkpoint else ""
        return translate(locale, key_base + t, name=name)
    if t == "moving_walkway":
        return translate(locale, key_base + "movingWalkway", distance=dist)
    if t == "skybridge":
        return translate(locale, key_base + "skybridge", target=target)
    if t in ("enter", "exit"):
        return translate(locale, key_base + t, name=target)
    if t == "arrive":
        key = {"left": "arriveLeft", "right": "arriveRight"}.get(ins.side or "", "arriveAhead")
        return translate(locale, key_base + key, destination=target)
    return t
