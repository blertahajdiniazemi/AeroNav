"""A* routing over a map package graph. Mirrors frontend/src/lib/routing (TypeScript)."""
from __future__ import annotations

import heapq
import itertools
from dataclasses import dataclass, field

from app.routing.graph import Graph, GraphEdge, haversine_m
from app.routing.instructions import build_instructions
from app.schemas.navigation import Instruction

DEFAULT_VERTICAL_DURATION_S = {"elevator": 70.0, "escalator": 30.0, "stairs": 40.0}


@dataclass(slots=True)
class RouteOptions:
    profile: str = "fastest"
    wheelchair: bool = False
    avoid_stairs: bool = False
    avoid_escalators: bool = False
    elevators_only: bool = False
    walking_speed_mps: float | None = None


@dataclass
class RouteResult:
    node_ids: list[str]
    edge_ids: list[str]
    distance_m: float
    duration_s: float
    floor_ids: list[str]
    floor_changes: int
    zones: list[str]
    checkpoint_ids: list[str]
    one_way: bool
    geometry: dict
    instructions: list[Instruction] = field(default_factory=list)


def walking_speed(graph: Graph, options: RouteOptions) -> float:
    return options.walking_speed_mps or graph.defaults.walking_speed_mps or 1.25


def edge_usable(graph: Graph, edge: GraphEdge, from_id: str, to_id: str, options: RouteOptions) -> bool:
    if edge.status != "open":
        return False
    if edge.direction == "oneway" and not (edge.from_id == from_id and edge.to_id == to_id):
        return False
    if options.wheelchair and not (edge.accessible and graph.nodes[from_id].accessible and graph.nodes[to_id].accessible):
        return False
    if options.avoid_stairs and edge.type == "stairs":
        return False
    if options.avoid_escalators and edge.type == "escalator":
        return False
    if options.elevators_only and edge.type in ("stairs", "escalator"):
        return False
    return True


def edge_time_s(graph: Graph, edge: GraphEdge, speed: float) -> float:
    if edge.is_vertical:
        return edge.duration_s if edge.duration_s is not None else DEFAULT_VERTICAL_DURATION_S[edge.type]
    factor = graph.defaults.moving_walkway_factor if edge.type == "moving_walkway" else 1.0
    return edge.distance_m / (speed * factor)


def edge_cost(graph: Graph, edge: GraphEdge, options: RouteOptions, speed: float) -> float:
    penalty = graph.defaults.checkpoint_penalty_m if edge.is_checkpoint else 0.0
    if options.profile == "shortest":
        return edge.distance_m + penalty
    return edge_time_s(graph, edge, speed) + penalty / speed


def heuristic(graph: Graph, node_id: str, goal_id: str, options: RouteOptions, speed: float) -> float:
    a, b = graph.nodes[node_id], graph.nodes[goal_id]
    d = haversine_m(a.lon, a.lat, b.lon, b.lat) * 0.999
    if options.profile == "shortest":
        return d
    return d / (speed * graph.defaults.moving_walkway_factor)


def find_route(graph: Graph, start_id: str, goal_id: str, options: RouteOptions | None = None, locale: str | None = None) -> RouteResult | None:
    options = options or RouteOptions()
    if start_id not in graph.nodes or goal_id not in graph.nodes:
        return None
    speed = walking_speed(graph, options)
    counter = itertools.count()
    best_g: dict[str, float] = {start_id: 0.0}
    came_from: dict[str, tuple[str, GraphEdge]] = {}
    closed: set[str] = set()
    heap: list[tuple[float, float, int, str]] = [(heuristic(graph, start_id, goal_id, options, speed), 0.0, next(counter), start_id)]
    while heap:
        _, g, _, current = heapq.heappop(heap)
        if current in closed:
            continue
        if current == goal_id:
            return _build_result(graph, start_id, goal_id, came_from, options, speed, locale)
        closed.add(current)
        for edge, neighbor in graph.out[current]:
            if neighbor in closed or not edge_usable(graph, edge, current, neighbor, options):
                continue
            tentative = g + edge_cost(graph, edge, options, speed)
            if tentative < best_g.get(neighbor, float("inf")) - 1e-9:
                best_g[neighbor] = tentative
                came_from[neighbor] = (current, edge)
                heapq.heappush(heap, (tentative + heuristic(graph, neighbor, goal_id, options, speed), tentative, next(counter), neighbor))
    return None


def _build_result(graph: Graph, start_id: str, goal_id: str, came_from: dict[str, tuple[str, GraphEdge]], options: RouteOptions, speed: float, locale: str | None) -> RouteResult:
    node_ids = [goal_id]
    edges: list[GraphEdge] = []
    current = goal_id
    while current != start_id:
        prev, edge = came_from[current]
        edges.append(edge)
        node_ids.append(prev)
        current = prev
    node_ids.reverse()
    edges.reverse()
    distance = sum(e.distance_m for e in edges)
    duration = sum(edge_time_s(graph, e, speed) for e in edges)
    floor_ids: list[str] = []
    zones: list[str] = []
    for nid in node_ids:
        node = graph.nodes[nid]
        if not floor_ids or floor_ids[-1] != node.floor_id:
            floor_ids.append(node.floor_id)
        if node.zone not in zones:
            zones.append(node.zone)
    checkpoint_ids: list[str] = []
    for e in edges:
        if e.checkpoint_id and e.checkpoint_id not in checkpoint_ids:
            checkpoint_ids.append(e.checkpoint_id)
    result = RouteResult(
        node_ids=node_ids,
        edge_ids=[e.id for e in edges],
        distance_m=round(distance, 2),
        duration_s=round(duration, 2),
        floor_ids=floor_ids,
        floor_changes=sum(1 for e in edges if e.is_vertical),
        zones=zones,
        checkpoint_ids=checkpoint_ids,
        one_way=any(e.direction == "oneway" for e in edges),
        geometry={"type": "LineString", "coordinates": [[graph.nodes[n].lon, graph.nodes[n].lat] for n in node_ids]},
    )
    result.instructions = build_instructions(graph, node_ids, edges, locale)
    return result


def count_optimal_paths(graph: Graph, start_id: str, goal_id: str, options: RouteOptions | None = None) -> int:
    """Number of distinct optimal paths (used by the fixture generator to guarantee tie-free cases)."""
    options = options or RouteOptions()
    speed = walking_speed(graph, options)

    def dijkstra(source: str, reverse: bool) -> dict[str, float]:
        dist = {source: 0.0}
        heap = [(0.0, source)]
        while heap:
            d, u = heapq.heappop(heap)
            if d > dist.get(u, float("inf")):
                continue
            if reverse:
                neighbors = [(e, f) for f, lst in graph.out.items() for e, t in lst if t == u and edge_usable(graph, e, f, u, options)]
            else:
                neighbors = [(e, t) for e, t in graph.out[u] if edge_usable(graph, e, u, t, options)]
            for e, v in neighbors:
                nd = d + edge_cost(graph, e, options, speed)
                if nd < dist.get(v, float("inf")) - 1e-9:
                    dist[v] = nd
                    heapq.heappush(heap, (nd, v))
        return dist

    ds = dijkstra(start_id, False)
    if goal_id not in ds:
        return 0
    dt = dijkstra(goal_id, True)
    total = ds[goal_id]
    optimal: dict[str, list[str]] = {}
    for u, lst in graph.out.items():
        if u not in ds:
            continue
        for e, v in lst:
            if not edge_usable(graph, e, u, v, options):
                continue
            w = edge_cost(graph, e, options, speed)
            if abs(ds[u] + w + dt.get(v, float("inf")) - total) < 1e-6:
                optimal.setdefault(u, []).append(v)

    # Zero-cost edges (coincident nodes) make the optimal subgraph cyclic, so count *simple* paths by DFS.
    found = 0
    limit = 1000
    stack: list[tuple[str, frozenset[str]]] = [(start_id, frozenset([start_id]))]
    while stack and found < limit:
        u, seen = stack.pop()
        if u == goal_id:
            found += 1
            continue
        for v in optimal.get(u, []):
            if v not in seen:
                stack.append((v, seen | {v}))
    return found
