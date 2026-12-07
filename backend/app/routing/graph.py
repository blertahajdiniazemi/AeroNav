"""In-memory routing graph built from a map package."""
from __future__ import annotations

import math
from dataclasses import dataclass, field

from app.core.i18n import localized
from app.schemas.map_package import (
    CHECKPOINT_EDGE_TYPES,
    VERTICAL_EDGE_TYPES,
    Checkpoint,
    Facility,
    Floor,
    Gate,
    MapPackage,
    RoutingDefaults,
)

EARTH_RADIUS_M = 6371008.8
M_PER_DEG_LAT = 110_574.0
M_PER_DEG_LON = 111_320.0


@dataclass(slots=True)
class GraphNode:
    id: str
    floor_id: str
    terminal_id: str | None
    zone: str
    lon: float
    lat: float
    type: str
    accessible: bool
    name: dict | None
    ref_id: str | None


@dataclass(slots=True)
class GraphEdge:
    id: str
    from_id: str
    to_id: str
    type: str
    distance_m: float
    duration_s: float | None
    direction: str
    accessible: bool
    status: str
    floor_ids: list[str]
    checkpoint_id: str | None
    zone_transition: bool

    @property
    def is_vertical(self) -> bool:
        return self.type in VERTICAL_EDGE_TYPES

    @property
    def is_checkpoint(self) -> bool:
        return self.type in CHECKPOINT_EDGE_TYPES


def haversine_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(a))


def heading_deg(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    """Compass bearing (clockwise from north) using a local equirectangular approximation."""
    mean_lat = math.radians((lat1 + lat2) / 2)
    dx = (lon2 - lon1) * math.cos(mean_lat) * M_PER_DEG_LON
    dy = (lat2 - lat1) * M_PER_DEG_LAT
    return math.degrees(math.atan2(dx, dy))


def turn_angle(h_prev: float, h_next: float) -> float:
    """Normalize h_next - h_prev into (-180, 180]. Positive = right turn, negative = left turn."""
    a = (h_next - h_prev + 180.0) % 360.0 - 180.0
    if a == -180.0:
        a = 180.0
    return a


@dataclass
class Graph:
    nodes: dict[str, GraphNode]
    edges: dict[str, GraphEdge]
    out: dict[str, list[tuple[GraphEdge, str]]]
    floors: dict[str, Floor]
    checkpoints: dict[str, Checkpoint]
    gates_by_code: dict[str, Gate]
    gates_by_node: dict[str, Gate]
    facilities: dict[str, Facility]
    facilities_by_node: dict[str, Facility]
    defaults: RoutingDefaults
    map_version: str
    building_polygons: dict[str, list] = field(default_factory=dict)

    @classmethod
    def from_package(cls, pkg: MapPackage) -> Graph:
        nodes = {
            n.id: GraphNode(n.id, n.floor_id, n.terminal_id, n.zone, n.coordinates[0], n.coordinates[1], n.type, n.accessible,
                            n.name.model_dump(exclude_none=True) if n.name else None, n.ref_id)
            for n in pkg.nodes
        }
        edges: dict[str, GraphEdge] = {}
        out: dict[str, list[tuple[GraphEdge, str]]] = {nid: [] for nid in nodes}
        for e in pkg.edges:
            ge = GraphEdge(e.id, e.from_node, e.to, e.type, e.distance_m, e.duration_s, e.direction, e.accessible, e.status,
                           list(e.floor_ids), e.checkpoint_id, e.zone_transition)
            edges[e.id] = ge
            out[e.from_node].append((ge, e.to))
            if e.direction == "both":
                out[e.to].append((ge, e.from_node))
        return cls(
            nodes=nodes,
            edges=edges,
            out=out,
            floors={f.id: f for f in pkg.floors},
            checkpoints={c.id: c for c in pkg.checkpoints},
            gates_by_code={g.code.upper(): g for g in pkg.gates},
            gates_by_node={g.node_id: g for g in pkg.gates},
            facilities={f.id: f for f in pkg.facilities},
            facilities_by_node={f.node_id: f for f in pkg.facilities},
            defaults=pkg.routing_defaults,
            map_version=pkg.version.version,
        )

    # ------------------------------------------------------------------ helpers
    def floor_level(self, floor_id: str) -> int:
        floor = self.floors.get(floor_id)
        return floor.level if floor else 0

    def display_name(self, node_id: str) -> dict | None:
        node = self.nodes[node_id]
        gate = self.gates_by_node.get(node_id)
        if node.type == "gate" and gate is not None:
            return localized("common.labels.gateNamed", code=gate.code)
        if node.type == "gate" and node.ref_id and node.ref_id.startswith("gate_"):
            return localized("common.labels.gateNamed", code=node.ref_id[5:])
        facility = self.facilities_by_node.get(node_id)
        if node.type == "facility" and facility is not None:
            return facility.name.model_dump(exclude_none=True)
        if node.name:
            return dict(node.name)
        if facility is not None:
            return facility.name.model_dump(exclude_none=True)
        return None

    def adjacent_landmark(self, node_id: str, exclude: set[str] | None = None) -> dict | None:
        """Name of the nearest facility-type node connected by one edge on the same floor.

        Nodes in `exclude` (the route's start and destination) are never used as landmarks.
        """
        node = self.nodes[node_id]
        exclude = exclude or set()
        best: tuple[float, dict] | None = None
        for edge, other_id in self.out[node_id]:
            other = self.nodes[other_id]
            if other.type != "facility" or other.floor_id != node.floor_id or other_id in exclude:
                continue
            name = self.display_name(other_id)
            if not name:
                continue
            if best is None or edge.distance_m < best[0]:
                best = (edge.distance_m, name)
        if best is None:
            # also consider incoming one-way edges from facility nodes
            for other_id, lst in self.out.items():
                for edge, target in lst:
                    if target == node_id and other_id not in exclude and self.nodes[other_id].type == "facility" and self.nodes[other_id].floor_id == node.floor_id:
                        name = self.display_name(other_id)
                        if name and (best is None or edge.distance_m < best[0]):
                            best = (edge.distance_m, name)
        return best[1] if best else None

    def heading(self, a: str, b: str) -> float:
        na, nb = self.nodes[a], self.nodes[b]
        return heading_deg(na.lon, na.lat, nb.lon, nb.lat)
