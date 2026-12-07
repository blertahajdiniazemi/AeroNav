"""Automated map validation rules (spec §17). Errors block publication; warnings do not."""
from __future__ import annotations

from collections import defaultdict, deque
from dataclasses import dataclass, field

from shapely.geometry import LineString, shape

from app.schemas.map_package import CHECKPOINT_EDGE_TYPES, VERTICAL_EDGE_TYPES, MapPackage


@dataclass
class Issue:
    rule: str
    message: str
    refs: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {"rule": self.rule, "message": self.message, "refs": self.refs}


@dataclass
class ValidationReport:
    errors: list[Issue] = field(default_factory=list)
    warnings: list[Issue] = field(default_factory=list)

    @property
    def passed(self) -> bool:
        return not self.errors

    def rules_failed(self) -> set[str]:
        return {i.rule for i in self.errors}

    def to_dict(self) -> dict:
        return {
            "passed": self.passed,
            "errors": [i.to_dict() for i in self.errors],
            "warnings": [i.to_dict() for i in self.warnings],
            "errorCount": len(self.errors),
            "warningCount": len(self.warnings),
        }


def _geom(obj) -> object | None:
    try:
        return shape(obj.model_dump(by_alias=True) if hasattr(obj, "model_dump") else obj)
    except Exception:
        return None


def validate_package(pkg: MapPackage, *, approved_source_refs: set[str] | None = None, extra_unapproved_refs: set[str] | None = None) -> ValidationReport:
    report = ValidationReport()
    nodes = {n.id: n for n in pkg.nodes}
    floors = {f.id: f for f in pkg.floors}

    # ---- geometry validity ---------------------------------------------------------------
    invalid: list[str] = []
    for idx, feat in enumerate(pkg.features.features):
        g = _geom(feat.geometry)
        if g is None or g.is_empty or (feat.geometry.type in ("Polygon", "MultiPolygon") and not g.is_valid):
            invalid.append(f"feature#{idx}:{feat.properties.kind}")
    for z in pkg.zones:
        g = _geom(z.geometry)
        if g is None or g.is_empty or not g.is_valid:
            invalid.append(f"zone:{z.id}")
    if invalid:
        report.errors.append(Issue("invalid_polygon", "Invalid or empty geometries found.", invalid))

    # ---- gates ---------------------------------------------------------------------------
    seen: dict[str, list[str]] = defaultdict(list)
    for g in pkg.gates:
        seen[g.code.upper()].append(g.id)
    dups = [",".join(ids) for code, ids in seen.items() if len(ids) > 1]
    if dups:
        report.errors.append(Issue("duplicate_gates", "Gate codes must be unique within an airport.", dups))
    missing_nodes = [g.id for g in pkg.gates if g.node_id not in nodes]
    if missing_nodes:
        report.errors.append(Issue("gate_without_node", "Gates must reference an existing routing node.", missing_nodes))

    # ---- edges: floors, zones, walls -----------------------------------------------------
    wrong_floor: list[str] = []
    zone_issues: list[str] = []
    walls_by_floor: dict[str, list[LineString]] = defaultdict(list)
    for feat in pkg.features.features:
        if feat.properties.kind == "wall" and feat.geometry.type == "LineString":
            walls_by_floor[feat.properties.floor_id].append(LineString(feat.geometry.coordinates))
    wall_hits: list[str] = []
    for e in pkg.edges:
        a, b = nodes[e.from_node], nodes[e.to]
        expected = sorted({a.floor_id, b.floor_id}, key=lambda f: floors[f].level if f in floors else 0)
        if e.floor_ids and sorted(e.floor_ids, key=lambda f: floors[f].level if f in floors else 0) != expected:
            wrong_floor.append(e.id)
        if a.floor_id != b.floor_id and e.type not in VERTICAL_EDGE_TYPES:
            wrong_floor.append(e.id)
        if a.zone != b.zone:
            allowed = e.type in CHECKPOINT_EDGE_TYPES or (e.direction == "oneway" and e.type in (*VERTICAL_EDGE_TYPES, "door"))
            if not allowed:
                zone_issues.append(e.id)
        if a.floor_id == b.floor_id and a.floor_id in walls_by_floor:
            seg = LineString([a.coordinates, b.coordinates])
            if seg.length > 0 and any(seg.crosses(w) for w in walls_by_floor[a.floor_id]):
                wall_hits.append(e.id)
    if wrong_floor:
        report.errors.append(Issue("wrong_floor", "Edge floor assignments do not match their endpoints.", sorted(set(wrong_floor))))
    if zone_issues:
        report.errors.append(Issue("zone_transition_without_checkpoint", "Edges may only change security zone through a checkpoint or a one-way flow connection.", zone_issues))
    if wall_hits:
        report.errors.append(Issue("edge_crosses_wall", "Routing edges must not cross walls.", wall_hits))

    # ---- connectivity --------------------------------------------------------------------
    undirected: dict[str, set[str]] = {nid: set() for nid in nodes}
    directed: dict[str, list[str]] = {nid: [] for nid in nodes}
    for e in pkg.edges:
        if e.status != "open":
            continue
        undirected[e.from_node].add(e.to)
        undirected[e.to].add(e.from_node)
        directed[e.from_node].append(e.to)
        if e.direction == "both":
            directed[e.to].append(e.from_node)
    isolated = [nid for nid, nb in undirected.items() if not nb]
    components: list[set[str]] = []
    unvisited = set(nodes)
    while unvisited:
        root = next(iter(unvisited))
        comp = {root}
        dq = deque([root])
        while dq:
            cur = dq.popleft()
            for nb in undirected[cur]:
                if nb not in comp:
                    comp.add(nb)
                    dq.append(nb)
        unvisited -= comp
        components.append(comp)
    if nodes and (isolated or len(components) > 1):
        main = max(components, key=len)
        stray = sorted(set(isolated) | (set(nodes) - main))
        report.errors.append(Issue("disconnected_nodes", "Navigation nodes are not connected to the main graph.", stray))

    entrances = [n.id for n in pkg.nodes if n.type == "entrance"]
    if pkg.gates:
        if not entrances:
            report.warnings.append(Issue("unreachable_gate", "No entrance nodes defined; gate reachability was not checked.", []))
        else:
            reached: set[str] = set()
            dq = deque(entrances)
            reached.update(entrances)
            while dq:
                cur = dq.popleft()
                for nb in directed[cur]:
                    if nb not in reached:
                        reached.add(nb)
                        dq.append(nb)
            unreachable = [g.id for g in pkg.gates if g.node_id in nodes and g.node_id not in reached]
            if unreachable:
                report.errors.append(Issue("unreachable_gate", "Some gates cannot be reached from any entrance.", unreachable))

    # ---- floors --------------------------------------------------------------------------
    if len(pkg.floors) > 1:
        floors_with_nodes = {n.floor_id for n in pkg.nodes}
        floors_with_vertical = set()
        for e in pkg.edges:
            if e.type in VERTICAL_EDGE_TYPES:
                floors_with_vertical.update({nodes[e.from_node].floor_id, nodes[e.to].floor_id})
        missing = sorted(floors_with_nodes - floors_with_vertical)
        if missing:
            report.errors.append(Issue("missing_floor_connection", "Floors with routing nodes must be connected by at least one vertical connection.", missing))

    bad_elevators = [n.id for n in pkg.nodes if n.type == "elevator" and not n.accessible]
    bad_elevators += [e.id for e in pkg.edges if e.type == "elevator" and not e.accessible]
    if bad_elevators:
        report.warnings.append(Issue("inaccessible_elevator", "Elevators marked as not wheelchair accessible.", bad_elevators))

    # ---- sources & licences --------------------------------------------------------------
    if not pkg.version.sources:
        report.errors.append(Issue("missing_source", "The map version lists no data sources.", []))
    no_licence = [s.id for s in pkg.version.sources if not (s.license or "").strip()]
    if no_licence:
        report.errors.append(Issue("missing_license", "Data sources without licence information.", no_licence))
    if approved_source_refs is not None:
        unapproved = [s.id for s in pkg.version.sources if s.id not in approved_source_refs]
        unapproved += sorted(extra_unapproved_refs or set())
        if unapproved:
            report.errors.append(Issue("unverified_dataset", "Data sources that have not been approved by a data reviewer. Publication is blocked.", unapproved))

    # ---- overlapping rooms (warning) ------------------------------------------------------
    rooms: dict[str, list[tuple[str, object]]] = defaultdict(list)
    for idx, feat in enumerate(pkg.features.features):
        if feat.properties.kind == "room":
            g = _geom(feat.geometry)
            if g is not None and g.is_valid:
                rooms[feat.properties.floor_id].append((feat.properties.facility_id or f"room#{idx}", g))
    overlaps: list[str] = []
    for floor_id, items in rooms.items():
        for i in range(len(items)):
            for j in range(i + 1, len(items)):
                if items[i][1].overlaps(items[j][1]) and items[i][1].intersection(items[j][1]).area > 1e-12:
                    overlaps.append(f"{floor_id}:{items[i][0]}~{items[j][0]}")
    if overlaps:
        report.warnings.append(Issue("overlapping_geometry", "Rooms overlap each other.", overlaps))
    return report
