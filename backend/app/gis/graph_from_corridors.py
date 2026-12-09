"""Semi-automatic routing graph generation from corridor polygons.

Instead of placing every routing node by hand, a GIS administrator imports the walkable geometry
(licensed floor plans or the OpenStreetMap converter output) and lets this module derive a first
routing graph per floor:

1. the walkable area is the union of ``corridor`` and ``checkpoint_area`` polygons (or, when a plan
   has no corridor polygons, the building outline minus rooms), minus restricted/void areas and a
   buffer around every wall;
2. its medial axis is approximated with the Voronoi diagram of the densified boundary; edges that lie
   inside the walkable area form the skeleton, which is pruned (short spurs), simplified and split into
   edges of bounded length;
3. gates, facilities, entrances, vertical connectors and isolated manual nodes are attached with the
   shortest connection that does not cross a wall (facilities inside rooms through the room's door or
   wall opening); candidate points from the OSM converter can be placed in the same run;
4. edges that change security zone inside a ``checkpoint_area`` become one-way checkpoint edges with a
   checkpoint record; other zone changes are reported for manual review.

Everything created here carries the ``auto_`` prefix, so a re-run replaces generated elements only and
keeps manual work. The result is a *draft*: validation, on-site verification and human review remain
mandatory before publication. Routes never cross walls because the skeleton stays inside the walkable
area and every attachment is checked against the wall layer.
"""
from __future__ import annotations

import math
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import shapely
from shapely.geometry import LineString, MultiPoint, Point, Polygon, shape
from shapely.ops import linemerge, nearest_points, unary_union
from shapely.prepared import prep

from app.core.i18n import localized

AUTO_NODE = "auto_"
AUTO_EDGE = "autoe_"
AUTO_CHECKPOINT = "autocp_"
AUTO_GATE = "auto_gate_"
AUTO_FACILITY = "auto_fac_"
WALKABLE_KINDS = ("corridor", "checkpoint_area", "exterior")
BLOCKING_KINDS = ("restricted", "void")
VERTICAL_TYPES = ("elevator", "escalator", "stairs")
# base seconds + seconds per level (same values as the demonstration dataset)
VERTICAL_DURATION = {"elevator": (60.0, 10.0), "escalator": (0.0, 30.0), "stairs": (0.0, 40.0)}
ZONE_RANK = {"landside": 0, "airside": 1, "airside_international": 2, "arrivals_international": 3, "arrivals": 4}


@dataclass
class GenerationOptions:
    floor_ids: list[str] | None = None
    sample_spacing_m: float = 1.5
    min_spur_m: float = 3.0
    simplify_m: float = 0.6
    max_edge_m: float = 25.0
    wall_buffer_m: float = 0.3
    attach_max_m: float = 40.0
    bridge_max_m: float = 30.0
    replace_generated: bool = True
    source_ref: str = "osm"


@dataclass
class GenerationReport:
    nodes_created: int = 0
    edges_created: int = 0
    nodes_removed: int = 0
    edges_removed: int = 0
    checkpoints_created: int = 0
    gates_created: int = 0
    facilities_created: int = 0
    floors: dict[str, dict[str, Any]] = field(default_factory=dict)
    attached: Counter = field(default_factory=Counter)
    unattached: list[dict[str, Any]] = field(default_factory=list)
    zone_changes_for_review: list[str] = field(default_factory=list)
    bridged_gaps: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "nodesCreated": self.nodes_created, "edgesCreated": self.edges_created, "nodesRemoved": self.nodes_removed, "edgesRemoved": self.edges_removed,
            "checkpointsCreated": self.checkpoints_created, "gatesCreated": self.gates_created, "facilitiesCreated": self.facilities_created,
            "floors": self.floors, "attached": dict(self.attached), "unattached": self.unattached[:200],
            "zoneChangesForReview": self.zone_changes_for_review[:200], "bridgedGaps": self.bridged_gaps[:200], "warnings": self.warnings[:200],
        }


class _Proj:
    """Equirectangular metres around a reference point (adequate for a terminal-sized area)."""

    def __init__(self, lon0: float, lat0: float) -> None:
        self.lon0, self.lat0 = lon0, lat0
        self.kx = 111_320.0 * max(math.cos(math.radians(lat0)), 1e-6)
        self.ky = 110_574.0

    def xy(self, lon: float, lat: float) -> tuple[float, float]:
        return ((lon - self.lon0) * self.kx, (lat - self.lat0) * self.ky)

    def lonlat(self, x: float, y: float) -> list[float]:
        return [round(self.lon0 + x / self.kx, 8), round(self.lat0 + y / self.ky, 8)]

    def geom(self, geometry):
        return shapely.transform(geometry, lambda a: np.column_stack(((a[:, 0] - self.lon0) * self.kx, (a[:, 1] - self.lat0) * self.ky)))


def _key(xy) -> tuple[float, float]:
    return (round(float(xy[0]), 3), round(float(xy[1]), 3))


def _polygons(geometry) -> list[Polygon]:
    if geometry is None or geometry.is_empty:
        return []
    if geometry.geom_type == "Polygon":
        return [geometry]
    if hasattr(geometry, "geoms"):
        out: list[Polygon] = []
        for g in geometry.geoms:
            out.extend(_polygons(g))
        return out
    return []


def _lines(geometry) -> list[LineString]:
    if geometry is None or geometry.is_empty:
        return []
    if geometry.geom_type == "LineString":
        return [geometry]
    if hasattr(geometry, "geoms"):
        out: list[LineString] = []
        for g in geometry.geoms:
            out.extend(_lines(g))
        return out
    return []


def _densify(poly: Polygon, spacing: float) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    for ring in (poly.exterior, *poly.interiors):
        pts.extend((float(x), float(y)) for x, y in ring.coords[:-1])
        n = max(int(ring.length / spacing), 8)
        pts.extend(ring.interpolate(i / n, normalized=True).coords[0] for i in range(n))
    seen: set[tuple[float, float]] = set()
    unique: list[tuple[float, float]] = []
    for p in pts:
        k = _key(p)
        if k not in seen:
            seen.add(k)
            unique.append(p)
    return unique


def _prune(lines: list[LineString], min_spur: float) -> list[LineString]:
    """Drop short leaf chains hanging off junctions (Voronoi 'hairs'), re-merging chains in between."""
    for _ in range(15):
        if not lines:
            return []
        degree: Counter = Counter()
        for ln in lines:
            degree[_key(ln.coords[0])] += 1
            degree[_key(ln.coords[-1])] += 1
        kept: list[LineString] = []
        changed = False
        for ln in lines:
            a, b = _key(ln.coords[0]), _key(ln.coords[-1])
            leaf = (degree[a] == 1) != (degree[b] == 1)
            other = degree[b] if degree[a] == 1 else degree[a]
            if leaf and other >= 3 and ln.length < min_spur:
                changed = True
                continue
            kept.append(ln)
        lines = kept
        if not changed:
            break
        merged = linemerge(unary_union(lines)) if lines else None
        lines = _lines(merged) if merged is not None else []
    return lines


def _components(lines: list[LineString]) -> list[list[LineString]]:
    parent: dict[tuple[float, float], tuple[float, float]] = {}

    def find(k):
        while parent.setdefault(k, k) != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    for ln in lines:
        a, b = find(_key(ln.coords[0])), find(_key(ln.coords[-1]))
        if a != b:
            parent[a] = b
    groups: dict[tuple[float, float], list[LineString]] = defaultdict(list)
    for ln in lines:
        groups[find(_key(ln.coords[0]))].append(ln)
    return list(groups.values())


def _skeleton(poly: Polygon, opts: GenerationOptions, walls: list[LineString]) -> list[LineString]:
    pts = _densify(poly, opts.sample_spacing_m)
    if len(pts) < 4:
        return []
    inner = poly.buffer(-min(0.15, opts.sample_spacing_m / 4))
    if inner.is_empty:
        inner = poly
    prepared = prep(inner)
    voronoi = shapely.voronoi_polygons(MultiPoint(pts), only_edges=True)
    segments = [s for s in _lines(voronoi) if prepared.contains(s)]
    if not segments:
        return []
    merged = linemerge(unary_union(segments))
    lines = _prune(_lines(merged), opts.min_spur_m)
    # keep every component that is longer than a doorway; the biggest one always survives
    comps = _components(lines)
    if comps:
        biggest = max(comps, key=lambda c: sum(ln.length for ln in c))
        lines = [ln for c in comps for ln in c if c is biggest or sum(x.length for x in c) >= 2 * opts.min_spur_m]
    wall_tree = shapely.STRtree(walls) if walls else None
    out: list[LineString] = []
    for ln in lines:
        simple = ln.simplify(opts.simplify_m, preserve_topology=True)
        if simple.is_empty or len(simple.coords) < 2 or not prepared.covers(simple) or _crosses_wall(simple, wall_tree, walls):
            simple = ln
        out.append(simple)
    return out


def _crosses_wall(segment: LineString, wall_tree, walls: list[LineString], ignore_near: Point | None = None, ignore_radius: float = 0.5) -> bool:
    if wall_tree is None or segment.length == 0:
        return False
    for idx in wall_tree.query(segment, predicate="intersects"):
        wall = walls[int(idx)]
        if ignore_near is not None and wall.distance(ignore_near) <= ignore_radius:
            # the wall that holds this door: the connection only touches it at the door itself
            if not segment.crosses(wall.difference(ignore_near.buffer(ignore_radius * 2))):
                continue
        if segment.crosses(wall):
            return True
    return False


class _FloorGraph:
    """Mutable per-floor graph in local metres while the skeleton is assembled."""

    def __init__(self, floor_id: str, proj: _Proj, walls: list[LineString], walkable) -> None:
        self.floor_id = floor_id
        self.proj = proj
        self.walls = walls
        self.wall_tree = shapely.STRtree(walls) if walls else None
        self.walkable = walkable
        self.nodes: dict[str, dict[str, Any]] = {}  # id -> {"xy": (x, y), "type": str, "manual": bool, "accessible": bool, "name": ..., "zone": str}
        self.edges: dict[str, dict[str, Any]] = {}  # id -> {"a": id, "b": id, "type": str, "direction": str, "accessible": bool, "duration": float|None}
        self.by_key: dict[tuple[float, float], str] = {}
        self.zlist: list[tuple[str, Any]] = []
        self.zprep: list[Any] = []
        self.cp_prep: list[Any] = []  # prepared checkpoint areas: zones inside them come from the neighbours

    # -- nodes / edges ---------------------------------------------------------------------
    def node_at(self, xy, ids, node_type: str = "corridor", accessible: bool = True, name=None, manual: bool = False, node_id: str | None = None) -> str:
        k = _key(xy)
        if node_id is None and k in self.by_key:
            return self.by_key[k]
        nid = node_id or ids.node(self.floor_id)
        self.nodes[nid] = {"xy": (float(xy[0]), float(xy[1])), "type": node_type, "accessible": accessible, "name": name, "manual": manual, "zone": "unknown"}
        self.by_key[k] = nid
        return nid

    def add_edge(self, a: str, b: str, ids, edge_type: str = "corridor", direction: str = "both", accessible: bool = True, duration: float | None = None, bridge: bool = False, connection: bool = False) -> str | None:
        if a == b:
            return None
        for eid, e in self.edges.items():
            if {e["a"], e["b"]} == {a, b}:
                return eid
        eid = ids.edge(self.floor_id)
        self.edges[eid] = {"a": a, "b": b, "type": edge_type, "direction": direction, "accessible": accessible, "duration": duration, "bridge": bridge, "connection": connection}
        return eid

    def segment(self, eid: str) -> LineString:
        e = self.edges[eid]
        return LineString([self.nodes[e["a"]]["xy"], self.nodes[e["b"]]["xy"]])

    def degree(self) -> Counter:
        deg: Counter = Counter()
        for e in self.edges.values():
            deg[e["a"]] += 1
            deg[e["b"]] += 1
        return deg

    # -- skeleton ----------------------------------------------------------------------------
    def add_polyline(self, line: LineString, ids, max_edge: float) -> None:
        coords = list(line.coords)
        pts: list[tuple[float, float]] = [coords[0]]
        for p, q in zip(coords, coords[1:], strict=False):
            seg_len = math.dist(p, q)
            parts = max(1, math.ceil(seg_len / max_edge))
            for i in range(1, parts + 1):
                pts.append((p[0] + (q[0] - p[0]) * i / parts, p[1] + (q[1] - p[1]) * i / parts))
        prev = self.node_at(pts[0], ids)
        for p in pts[1:]:
            cur = self.node_at(p, ids)
            self.add_edge(prev, cur, ids)
            prev = cur

    # -- attachment --------------------------------------------------------------------------
    def nearest_on_skeleton(self, pt: Point, max_dist: float, exclude: set[str] = frozenset()) -> tuple[str, Point, float] | None:
        best: tuple[str, Point, float] | None = None
        for eid in self.edges:
            if eid in exclude or self.edges[eid]["type"] in VERTICAL_TYPES or self.edges[eid].get("connection") or self.edges[eid].get("manual"):
                continue
            seg = self.segment(eid)
            d = seg.distance(pt)
            if d <= max_dist and (best is None or d < best[2]):
                best = (eid, seg.interpolate(seg.project(pt)), d)
        return best

    def split_edge_at(self, eid: str, pt: Point, ids) -> str:
        e = self.edges[eid]
        for end in (e["a"], e["b"]):
            if math.dist(self.nodes[end]["xy"], (pt.x, pt.y)) <= 0.5:
                return end
        mid = self.node_at((pt.x, pt.y), ids)
        a, b = e["a"], e["b"]
        attrs = {k: e[k] for k in ("type", "direction", "accessible", "duration")}
        bridge, connection = bool(e.get("bridge")), bool(e.get("connection"))
        del self.edges[eid]
        self.add_edge(a, mid, ids, attrs["type"], attrs["direction"], attrs["accessible"], attrs["duration"], bridge=bridge, connection=connection)
        self.add_edge(mid, b, ids, attrs["type"], attrs["direction"], attrs["accessible"], attrs["duration"], bridge=bridge, connection=connection)
        return mid

    def connect_point(self, nid: str, ids, max_dist: float, edge_type: str = "corridor", door_at: Point | None = None) -> bool:
        """Connect node ``nid`` to the skeleton without crossing a wall. Returns success."""
        pt = Point(self.nodes[nid]["xy"])
        own_edges = {eid for eid, e in self.edges.items() if nid in (e["a"], e["b"])}
        found = self.nearest_on_skeleton(pt, max_dist, exclude=own_edges)
        if found is None:
            return False
        eid, proj, _ = found
        conn = LineString([pt, proj])
        if conn.length > 0 and _crosses_wall(conn, self.wall_tree, self.walls, ignore_near=door_at or pt):
            return False
        target = self.split_edge_at(eid, proj, ids)
        if math.dist(self.nodes[target]["xy"], self.nodes[nid]["xy"]) < 0.05 and not self.nodes[target]["manual"] and self.nodes[target]["type"] in ("corridor", "junction"):
            self._merge_into(nid, target)
            return True
        self.add_edge(nid, target, ids, edge_type, connection=True)
        return True

    def _merge_into(self, keep: str, drop: str) -> None:
        for e in self.edges.values():
            if e["a"] == drop:
                e["a"] = keep
            if e["b"] == drop:
                e["b"] = keep
        del self.nodes[drop]
        self.by_key[_key(self.nodes[keep]["xy"])] = keep

    def connect_via_door(self, nid: str, door_xy, ids, max_dist: float) -> bool:
        pt = Point(self.nodes[nid]["xy"])
        door = Point(door_xy)
        if _crosses_wall(LineString([pt, door]), self.wall_tree, self.walls, ignore_near=door):
            return False
        found = self.nearest_on_skeleton(door, max_dist)
        if found is None:
            return False
        eid, proj, _ = found
        if _crosses_wall(LineString([door, proj]), self.wall_tree, self.walls, ignore_near=door):
            return False
        door_id = self.node_at(door_xy, ids)
        target = self.split_edge_at(eid, proj, ids)
        self.add_edge(nid, door_id, ids, "door", connection=True)
        self.add_edge(door_id, target, ids, "door", connection=True)  # doorway to corridor: unmapped floor space, part of the doorway
        return True

    def connect_second_side(self, nid: str, ids, max_dist: float, edge_type: str = "door") -> bool:
        """An entrance joins outside and inside: also connect it to the nearest skeleton part it is not yet part of."""
        comp = next((c for c in self._node_components() if nid in c), set())
        exclude = {eid for eid, e in self.edges.items() if e["a"] in comp or e["b"] in comp}
        pt = Point(self.nodes[nid]["xy"])
        found = self.nearest_on_skeleton(pt, max_dist, exclude=exclude)
        if found is None:
            return False
        eid, proj_pt, _ = found
        if _crosses_wall(LineString([pt, proj_pt]), self.wall_tree, self.walls, ignore_near=pt):
            return False
        target = self.split_edge_at(eid, proj_pt, ids)
        return self.add_edge(nid, target, ids, edge_type, connection=True) is not None

    def zone_at(self, pt: Point) -> str:
        if not self.zlist:
            return "unknown"
        strict = any(cp.intersects(pt) for cp in self.cp_prep)
        return _zone_of(pt, self.zlist, self.zprep, strict=strict) or "unknown"

    def assign_zones(self, zlist: list[tuple[str, Any]], prepared: list[Any], checkpoint_areas=()) -> None:
        self.zlist, self.zprep = zlist, prepared
        self.cp_prep = [prep(a) for a in checkpoint_areas]
        for n in self.nodes.values():
            if n["manual"] or n.get("zone", "unknown") != "unknown":
                continue
            n["zone"] = self.zone_at(Point(n["xy"]))

    def bridge_components(self, ids, max_dist: float, *, allowed_area=None, obstacles=None, openings=(), boundary=None, boundary_doors=(), checkpoint_areas=()) -> list[str]:
        """Join skeleton parts separated by a doorway or by unmapped floor space with short edges.

        A bridge is one straight segment, or two segments through an opening between wall ends. It never
        crosses a wall, never runs through a room, a restricted or a void area, never leaves the building
        footprint, crosses the building outline only at a known entrance and never joins two different
        security zones unless it passes through a checkpoint area. Bridges are reported for review.
        """
        obstacles = list(obstacles or [])
        obstacle_tree = shapely.STRtree(obstacles) if obstacles else None
        allowed = prep(allowed_area) if allowed_area is not None else None
        cp_tree = shapely.STRtree(list(checkpoint_areas)) if checkpoint_areas else None
        door_pts = [Point(d) for d in boundary_doors]

        def free(seg: LineString) -> bool:
            if seg.length == 0 or _crosses_wall(seg, self.wall_tree, self.walls):
                return False
            if allowed is not None and not allowed.covers(seg):
                return False
            if obstacle_tree is not None and any(seg.relate_pattern(obstacles[int(k)], "T********") for k in obstacle_tree.query(seg, predicate="intersects")):
                return False
            if boundary is not None and seg.crosses(boundary):
                hits = seg.intersection(boundary)
                for pt in getattr(hits, "geoms", [hits]):
                    if pt.geom_type != "Point" or not any(pt.distance(d) <= 2.0 for d in door_pts):
                        return False
            return True

        def zones_ok(p: Point, q: Point, path: LineString) -> bool:
            zp, zq = self.zone_at(p), self.zone_at(q)
            if zp == zq or "unknown" in (zp, zq):
                return True
            return bool(cp_tree is not None and len(cp_tree.query(path, predicate="intersects")) > 0)

        comps = [c for c in self._node_components() if len(c) > 1]
        comp_of = {n: i for i, c in enumerate(comps) for n in c}
        lines: dict[int, Any] = {}
        for i, comp in enumerate(comps):
            segs = [self.segment(eid) for eid, e in self.edges.items() if e["a"] in comp and e["type"] not in VERTICAL_TYPES]
            if segs:
                lines[i] = unary_union(segs)
        if len(lines) < 2:
            return []
        # the gap to cross is measured between the walkable polygons; the bridge itself runs between the centrelines
        parts = _polygons(self.walkable) if self.walkable is not None else []
        part_tree = shapely.STRtree(parts) if parts else None

        def area_of(skeleton):
            hits = part_tree.query(skeleton, predicate="intersects") if part_tree is not None else []
            if len(hits) == 0:
                return skeleton
            return parts[int(max(hits, key=lambda k: parts[int(k)].intersection(skeleton).length))]

        areas = {i: area_of(g) for i, g in lines.items()}
        opening_pts = [Point(o) for o in openings]
        opening_tree = shapely.STRtree(opening_pts) if opening_pts else None
        near_openings = {i: set(int(k) for k in opening_tree.query(g, predicate="dwithin", distance=max_dist)) if opening_tree is not None else set() for i, g in areas.items()}
        candidates: list[tuple[float, int, int, list[tuple[Point, Point]]]] = []
        keys = sorted(lines)
        for ii in range(len(keys)):
            for jj in range(ii + 1, len(keys)):
                ci, cj = keys[ii], keys[jj]
                gi, gj = lines[ci], lines[cj]
                bi, bj = areas[ci].bounds, areas[cj].bounds
                if max(bj[0] - bi[2], bi[0] - bj[2], 0) > max_dist or max(bj[1] - bi[3], bi[1] - bj[3], 0) > max_dist:
                    continue
                if areas[ci].distance(areas[cj]) <= max_dist:
                    p, q = nearest_points(gi, gj)
                    seg = LineString([p, q])
                    if free(seg) and zones_ok(p, q, seg):
                        candidates.append((seg.length, ci, cj, [(p, q)]))
                        continue
                best = None
                for k in near_openings[ci] & near_openings[cj]:
                    o = opening_pts[k]
                    if areas[ci].distance(o) > max_dist or areas[cj].distance(o) > max_dist:
                        continue
                    p, q = nearest_points(gi, o)[0], nearest_points(gj, o)[0]
                    cost = p.distance(o) + o.distance(q)
                    if best is not None and cost >= best[0]:
                        continue
                    if free(LineString([p, o])) and free(LineString([o, q])) and zones_ok(p, q, LineString([p, o, q])):
                        best = (cost, [(p, o), (o, q)])
                if best is not None:
                    candidates.append((best[0], ci, cj, best[1]))
        candidates.sort(key=lambda c: c[0])

        parent = {i: i for i in lines}

        def find(i: int) -> int:
            parent.setdefault(i, i)
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i

        def edges_of(i: int) -> list[str]:
            root = find(i)
            return [eid for eid, e in self.edges.items() if e["type"] not in VERTICAL_TYPES and find(comp_of.get(e["a"], comp_of.get(e["b"], -1))) == root]

        bridged: list[str] = []
        for _cost, ci, cj, legs in candidates:
            if find(ci) == find(cj):
                continue
            a = self._attach_point(legs[0][0], edges_of(ci), ids)
            b = self._attach_point(legs[-1][1], edges_of(cj), ids)
            if a is None or b is None or a == b:
                continue
            comp_of.setdefault(a, ci)
            comp_of.setdefault(b, cj)
            chain = [a]
            for _p, o in legs[:-1]:
                mid = self.node_at((o.x, o.y), ids)
                comp_of.setdefault(mid, ci)
                chain.append(mid)
            chain.append(b)
            for x, y in zip(chain, chain[1:], strict=False):
                eid = self.add_edge(x, y, ids, "corridor", bridge=True)
                if eid:
                    bridged.append(eid)
            parent[find(cj)] = find(ci)
        return bridged

    def _attach_point(self, pt: Point, eids: list[str], ids) -> str | None:
        best = None
        for eid in eids:
            if eid not in self.edges:
                continue
            seg = self.segment(eid)
            d = seg.distance(pt)
            if best is None or d < best[1]:
                best = (eid, d)
        if best is None:
            return None
        return self.split_edge_at(best[0], pt, ids)

    def _node_components(self) -> list[set[str]]:
        adj: dict[str, set[str]] = {n: set() for n in self.nodes}
        for e in self.edges.values():
            adj[e["a"]].add(e["b"])
            adj[e["b"]].add(e["a"])
        seen: set[str] = set()
        comps: list[set[str]] = []
        for n in self.nodes:
            if n in seen:
                continue
            comp = {n}
            stack = [n]
            while stack:
                cur = stack.pop()
                for nb in adj[cur]:
                    if nb not in comp:
                        comp.add(nb)
                        stack.append(nb)
            seen |= comp
            comps.append(comp)
        return comps


class _Ids:
    def __init__(self, existing: set[str]) -> None:
        self.existing = existing
        self.counter: Counter = Counter()

    def _next(self, prefix: str, scope: str) -> str:
        while True:
            self.counter[(prefix, scope)] += 1
            candidate = f"{prefix}{scope}_{self.counter[(prefix, scope)]}"
            if candidate not in self.existing:
                self.existing.add(candidate)
                return candidate

    def node(self, floor_id: str) -> str:
        return self._next(AUTO_NODE, floor_id)

    def edge(self, floor_id: str) -> str:
        return self._next(AUTO_EDGE, floor_id)

    def checkpoint(self, floor_id: str) -> str:
        return self._next(AUTO_CHECKPOINT, floor_id)

    def gate(self, code: str) -> str:
        return self._next(AUTO_GATE, code)

    def facility(self, floor_id: str) -> str:
        return self._next(AUTO_FACILITY, floor_id)


def _remove_generated(package: dict[str, Any], report: GenerationReport) -> None:
    nodes = package.get("nodes", [])
    edges = package.get("edges", [])
    auto_nodes = {n["id"] for n in nodes if str(n["id"]).startswith(AUTO_NODE)}
    keep_nodes = [n for n in nodes if n["id"] not in auto_nodes]
    keep_edges = [e for e in edges if not str(e["id"]).startswith(AUTO_EDGE) and e["from"] not in auto_nodes and e["to"] not in auto_nodes]
    removed_edges = {e["id"] for e in edges} - {e["id"] for e in keep_edges}
    report.nodes_removed = len(nodes) - len(keep_nodes)
    report.edges_removed = len(removed_edges)
    package["nodes"] = keep_nodes
    package["edges"] = keep_edges
    checkpoints = []
    for cp in package.get("checkpoints", []):
        if str(cp["id"]).startswith(AUTO_CHECKPOINT):
            continue
        cp["edgeIds"] = [eid for eid in cp.get("edgeIds", []) if eid not in removed_edges]
        checkpoints.append(cp)
    package["checkpoints"] = checkpoints
    package["gates"] = [g for g in package.get("gates", []) if not str(g["id"]).startswith(AUTO_GATE)]
    package["facilities"] = [f for f in package.get("facilities", []) if not str(f["id"]).startswith(AUTO_FACILITY)]
    for g in package["gates"]:
        if g.get("nodeId") in auto_nodes:
            g["nodeId"] = ""
    for f in package["facilities"]:
        if f.get("nodeId") in auto_nodes:
            f["nodeId"] = ""


def _checkpoint_for(z_from: str, z_to: str) -> tuple[str, str, str] | None:
    """(checkpoint type, from zone, to zone) in passenger-flow direction, or None if no checkpoint applies."""
    if "restricted" in (z_from, z_to) or "unknown" in (z_from, z_to):
        return None
    lo, hi = sorted((z_from, z_to), key=lambda z: ZONE_RANK.get(z, 9))
    if lo == "landside" and hi in ("airside", "airside_international"):
        return ("security", lo, hi)
    if lo == "airside" and hi == "airside_international":
        return ("passport", lo, hi)
    if lo == "arrivals_international" and hi == "arrivals":
        return ("passport", lo, hi)
    if lo == "arrivals_international" and hi == "landside":
        return ("customs", lo, hi)
    if {z_from, z_to} == {"arrivals", "landside"}:
        return ("customs", "arrivals", "landside")  # a customs exit where an area is drawn, otherwise a one-way exit
    if (lo, hi) in (("airside", "arrivals"), ("airside_international", "arrivals_international")):
        return ("exit", lo, hi)  # deboarding flow: airside → arrivals, one way, no control
    return None


def _one_way_exit(decision: tuple[str, str, str] | None) -> bool:
    """Zone changes that may be a plain one-way door when no checkpoint area is drawn."""
    return decision is not None and (decision[0] == "exit" or (decision[1], decision[2]) == ("arrivals", "landside"))


def _zone_of(pt: Point, zones: list[tuple[str, Any]], prepared: list[Any], strict: bool = False) -> str | None:
    for (zone, _geom), pz in zip(zones, prepared, strict=True):
        if pz.contains(pt):
            return zone
    if strict:
        return None
    best = None
    for zone, geom in zones:
        d = geom.distance(pt)
        if d <= 10 and (best is None or d < best[1]):
            best = (zone, d)
    return best[0] if best else None


def generate_graph(package: dict[str, Any], options: GenerationOptions | None = None, candidates: dict[str, Any] | None = None) -> GenerationReport:
    """Mutates ``package`` (a map-package dict) in place and returns the report."""
    opts = options or GenerationOptions()
    report = GenerationReport()
    floors = {f["id"]: f for f in package.get("floors", [])}
    floor_by_level = {f["level"]: f["id"] for f in package.get("floors", [])}
    wanted = [fid for fid in floors if not opts.floor_ids or fid in opts.floor_ids]
    if opts.replace_generated:
        _remove_generated(package, report)
    features = package.get("features", {}).get("features", [])
    all_coords = [c for f in features for c in _coords(f.get("geometry"))]
    if not all_coords:
        report.warnings.append("The package has no drawable geometry; nothing to generate from.")
        return report
    lon0 = sum(c[0] for c in all_coords) / len(all_coords)
    lat0 = sum(c[1] for c in all_coords) / len(all_coords)
    proj = _Proj(lon0, lat0)
    ids = _Ids({n["id"] for n in package.get("nodes", [])} | {e["id"] for e in package.get("edges", [])} | {c["id"] for c in package.get("checkpoints", [])} | {g["id"] for g in package.get("gates", [])} | {f["id"] for f in package.get("facilities", [])})
    nominal_floor_change = float(package.get("routingDefaults", {}).get("floorChangeNominalM", 4.0))

    # ---- per-floor geometry --------------------------------------------------------------
    feats: dict[str, dict[str, list[Any]]] = defaultdict(lambda: defaultdict(list))
    rooms: dict[str, list[tuple[Polygon, dict[str, Any]]]] = defaultdict(list)
    cp_props: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for f in features:
        props = f.get("properties", {})
        kind, fid = props.get("kind"), props.get("floorId")
        if fid not in floors or f.get("geometry") is None:
            continue
        try:
            g = proj.geom(shape(f["geometry"]))
        except Exception:  # noqa: BLE001 - invalid geometry is reported by validation, not here
            continue
        if kind == "wall":
            feats[fid]["wall"].extend(_lines(g))
        else:
            polys = _polygons(shapely.make_valid(g))
            feats[fid][kind].extend(polys)
            if kind == "room":
                rooms[fid].extend((p, props) for p in polys)
            elif kind == "checkpoint_area":
                cp_props[fid].extend(props for _ in polys)
    zones: dict[str, list[tuple[str, Any]]] = defaultdict(list)
    for z in package.get("zones", []):
        try:
            zones[z["floorId"]].append((z["zone"], proj.geom(shape(z["geometry"]))))
        except Exception:  # noqa: BLE001
            continue

    candidates_doors: dict[str, list[tuple[float, float]]] = defaultdict(list)
    cand_features = (candidates or {}).get("features", []) if candidates else []
    for c in cand_features:
        props = c.get("properties", {})
        if props.get("candidate") in ("door", "entrance") and c.get("geometry", {}).get("type") == "Point":
            for level in props.get("levels") or []:
                fid = floor_by_level.get(level)
                if fid:
                    candidates_doors[fid].append(proj.xy(*c["geometry"]["coordinates"]))

    graphs: dict[str, _FloorGraph] = {}
    for fid in wanted:
        fk = feats.get(fid, {})
        walls = list(fk.get("wall", []))
        walkable, source = _walkable(fk, walls, opts)
        if walkable is None:
            report.floors[fid] = {"walkableSource": "none", "nodes": 0, "edges": 0}
            report.warnings.append(f"{fid}: no corridor or building polygons; the floor was skipped")
            continue
        fg = _FloorGraph(fid, proj, walls, walkable)
        for part in _polygons(walkable):
            if part.area < 2:
                continue
            for line in _skeleton(part, opts, walls):
                fg.add_polyline(line, ids, opts.max_edge_m)
        zlist = zones.get(fid, [])
        fg.assign_zones(zlist, [prep(g) for _, g in zlist], fk.get("checkpoint_area", []))
        buildings = list(fk.get("building", []))
        allowed_area = unary_union(buildings + list(fk.get("exterior", []))).buffer(0.5) if buildings else None
        obstacles = [g for kind in ("room", "restricted", "void") for g in fk.get(kind, [])]
        doors = candidates_doors.get(fid, []) + [proj.xy(*n["coordinates"]) for n in package.get("nodes", []) if n.get("type") == "entrance" and n.get("floorId") == fid]
        bridged = fg.bridge_components(
            ids, opts.bridge_max_m, allowed_area=allowed_area, obstacles=obstacles, openings=_wall_openings(walls, opts.bridge_max_m) + doors,
            boundary=unary_union(buildings).boundary if buildings else None, boundary_doors=doors, checkpoint_areas=fk.get("checkpoint_area", []),
        )
        graphs[fid] = fg
        report.floors[fid] = {"walkableSource": source, "walkableAreaM2": round(walkable.area, 1), "skeletonLengthM": round(sum(fg.segment(e).length for e in fg.edges), 1), "bridgedGaps": len(bridged)}

    # ---- keep manual nodes in the picture (needed for attachments and zone checks) ------------
    manual_nodes = {n["id"]: n for n in package.get("nodes", [])}
    for n in manual_nodes.values():
        fg = graphs.get(n["floorId"])
        if fg is None:
            continue
        xy = proj.xy(*n["coordinates"])
        fg.nodes[n["id"]] = {"xy": xy, "type": n["type"], "accessible": n.get("accessible", True), "name": n.get("name"), "manual": True, "zone": n.get("zone", "unknown")}
        fg.by_key.setdefault(_key(xy), n["id"])
    manual_edges = {e["id"]: e for e in package.get("edges", [])}
    for e in manual_edges.values():
        a, b = manual_nodes.get(e["from"]), manual_nodes.get(e["to"])
        if a and b and a["floorId"] == b["floorId"] and a["floorId"] in graphs:
            graphs[a["floorId"]].edges[e["id"]] = {"a": e["from"], "b": e["to"], "type": e["type"], "direction": e["direction"], "accessible": e.get("accessible", True), "duration": e.get("durationS"), "manual": True}
    parent = {nid: nid for nid in manual_nodes}

    def root(nid: str) -> str:
        while parent[nid] != nid:
            parent[nid] = parent[parent[nid]]
            nid = parent[nid]
        return nid

    for e in manual_edges.values():
        if e["from"] in parent and e["to"] in parent:
            parent[root(e["from"])] = root(e["to"])
    components: dict[str, list[str]] = defaultdict(list)
    for nid in manual_nodes:
        components[root(nid)].append(nid)
    for members in components.values():
        # one connection per hand-made component and floor, from the member closest to the skeleton
        by_floor: dict[str, list[str]] = defaultdict(list)
        for nid in members:
            by_floor[manual_nodes[nid]["floorId"]].append(nid)
        for fid, nids in by_floor.items():
            fg = graphs.get(fid)
            if fg is None:
                continue
            ranked = sorted(nids, key=lambda nid: (fg.nearest_on_skeleton(Point(fg.nodes[nid]["xy"]), opts.attach_max_m) or (None, None, math.inf))[2])
            if any(fg.connect_point(nid, ids, opts.attach_max_m) for nid in ranked):
                report.attached["manualNode" if len(nids) == 1 else "manualComponent"] += 1
            else:
                report.unattached.append({"kind": "node", "id": ranked[0], "floorId": fid, "reason": "every connection would cross a wall or the skeleton is too far away"})

    # ---- gates / facilities already in the package but without a node --------------------------
    def attach_poi(kind: str, fid: str, lonlat, poi_id: str, node_type: str, name=None, accessible: bool = True) -> str | None:
        fg = graphs.get(fid)
        if fg is None:
            report.unattached.append({"kind": kind, "id": poi_id, "floorId": fid, "reason": "floor has no walkable area"})
            return None
        xy = proj.xy(*lonlat)
        existing = fg.by_key.get(_key(xy))
        if kind == "entrance" and existing is not None and not fg.nodes[existing]["manual"]:
            fg.nodes[existing].update({"type": "entrance", "name": name or fg.nodes[existing]["name"]})
            fg.connect_second_side(existing, ids, opts.attach_max_m)
            report.attached[kind] += 1
            return existing
        nid = fg.node_at(xy, ids, node_type, accessible, name, node_id=ids.node(fid))
        pt = Point(xy)
        inside_room = next((room for room, _ in rooms.get(fid, []) if room.contains(pt)), None)
        if fg.connect_point(nid, ids, opts.attach_max_m, "door" if inside_room is not None or kind == "entrance" else "corridor"):
            report.attached[kind] += 1
            if kind == "entrance":
                fg.connect_second_side(nid, ids, opts.attach_max_m)
            return nid
        if inside_room is not None:
            for door_xy in _room_doors(inside_room, fg.walls, candidates_doors.get(fid, [])):
                if fg.connect_via_door(nid, door_xy, ids, opts.attach_max_m):
                    report.attached[kind] += 1
                    return nid
        del fg.nodes[nid]
        fg.by_key.pop(_key(xy), None)
        report.unattached.append({"kind": kind, "id": poi_id, "floorId": fid, "reason": "every connection would cross a wall or the skeleton is too far away"})
        return None

    for g in package.get("gates", []):
        if g.get("nodeId") in manual_nodes:
            continue
        nid = attach_poi("gate", g["floorId"], g["coordinates"], g["id"], "gate", name=g.get("name") or localized("common.labels.gate") | {} and {loc: f"{txt} {g['code']}" for loc, txt in localized("common.labels.gate").items()})
        if nid:
            g["nodeId"] = nid
    for f in package.get("facilities", []):
        if f.get("nodeId") in manual_nodes:
            continue
        nid = attach_poi("facility", f["floorId"], f["coordinates"], f["id"], "facility", name=f.get("name"))
        if nid:
            f["nodeId"] = nid

    # ---- candidates from the OpenStreetMap converter ------------------------------------------
    terminals = package.get("terminals", [])
    for c in cand_features:
        props = c.get("properties", {})
        kind = props.get("candidate")
        if c.get("geometry", {}).get("type") != "Point" or kind not in ("gate", "facility", "entrance", "connector"):
            continue
        lonlat = c["geometry"]["coordinates"]
        levels = props.get("levels") or []
        level_floors = [floor_by_level[lv] for lv in levels if lv in floor_by_level]
        if kind == "connector":
            _place_connector(package, graphs, proj, ids, props, lonlat, level_floors, floors, nominal_floor_change, report, opts)
            continue
        if not level_floors:
            report.unattached.append({"kind": kind, "id": props.get("osmId"), "reason": "no level tag or unknown floor"})
            continue
        fid = level_floors[0]
        name = _names_from(props)
        if kind == "gate":
            code = str(props.get("code") or "").strip()
            if not code:
                report.unattached.append({"kind": "gate", "id": props.get("osmId"), "floorId": fid, "reason": "gate without ref"})
                continue
            if any(g["code"].upper() == code.upper() for g in package.get("gates", [])):
                continue
            gate_name = {loc: f"{txt} {code}" for loc, txt in localized("common.labels.gate").items()}
            nid = attach_poi("gate", fid, lonlat, props.get("osmId", code), "gate", name=gate_name)
            if nid:
                zone = graphs[fid].nodes[nid]["zone"]
                package.setdefault("gates", []).append({"id": ids.gate(code.lower().replace(" ", "")), "code": code, "terminalId": _terminal_for(terminals, lonlat, package), "floorId": fid, "zone": zone, "coordinates": [float(lonlat[0]), float(lonlat[1])], "nodeId": nid, "status": "unknown"})
                report.gates_created += 1
        elif kind == "facility":
            category = props.get("category")
            if not category:
                continue
            fac_name = name or localized(f"facilities.categories.{category}")
            nid = attach_poi("facility", fid, lonlat, props.get("osmId", category), "facility", name=fac_name)
            if nid:
                wheelchair = str(props.get("wheelchair", "unknown")).lower()
                package.setdefault("facilities", []).append({
                    "id": ids.facility(fid), "category": category, "name": fac_name, "description": None, "terminalId": _terminal_for(terminals, lonlat, package, allow_none=True), "floorId": fid, "zone": "unknown",
                    "coordinates": [float(lonlat[0]), float(lonlat[1])], "nodeId": nid, "openingHours": {"text": props["opening_hours"]} if props.get("opening_hours") else None,
                    "contact": props.get("phone"), "website": props.get("website"), "accessibility": {"wheelchair": wheelchair if wheelchair in ("yes", "no") else "unknown"},
                    "source": opts.source_ref, "verifiedAt": None, "sponsored": False,
                })
                report.facilities_created += 1
        elif kind == "entrance":
            attach_poi("entrance", fid, lonlat, props.get("osmId", "entrance"), "entrance", name=name)

    # ---- zones, checkpoints, node types; write back ----------------------------------------------
    new_nodes: list[dict[str, Any]] = []
    new_edges: list[dict[str, Any]] = []
    for fid, fg in graphs.items():
        zlist = zones.get(fid, [])
        fg.assign_zones(zlist, [prep(g) for _, g in zlist], feats.get(fid, {}).get("checkpoint_area", []))
        _propagate_zones(fg)
        degree = fg.degree()
        for nid, n in fg.nodes.items():
            if n["manual"]:
                continue
            node_type = n["type"]
            if node_type == "corridor" and degree[nid] >= 3:
                node_type = "junction"
            new_nodes.append({"id": nid, "floorId": fid, "terminalId": _terminal_for(terminals, proj.lonlat(*n["xy"]), package, allow_none=True), "zone": n["zone"], "coordinates": proj.lonlat(*n["xy"]), "type": node_type, "accessible": n["accessible"], "name": n["name"], "refId": None})
            report.nodes_created += 1
        checkpoint_areas = feats.get(fid, {}).get("checkpoint_area", [])
        area_props = cp_props.get(fid, [])
        cp_tree = shapely.STRtree(checkpoint_areas) if checkpoint_areas else None
        cp_records: dict[tuple[int, str, str, str], dict[str, Any]] = {}
        for eid, e in fg.edges.items():
            if e.get("manual"):
                continue
            a, b = fg.nodes[e["a"]], fg.nodes[e["b"]]
            seg = fg.segment(eid)
            edge = {"id": eid, "from": e["a"], "to": e["b"], "type": e["type"], "distanceM": round(seg.length, 2), "durationS": e["duration"], "direction": e["direction"], "accessible": e["accessible"], "status": "open", "floorIds": [fid], "checkpointId": None, "zoneTransition": a["zone"] != b["zone"]}
            if a["zone"] != b["zone"] and e["type"] not in VERTICAL_TYPES:
                decision = _checkpoint_for(a["zone"], b["zone"])
                hits = list(cp_tree.query(seg, predicate="intersects")) if cp_tree is not None else []
                if decision is None:
                    report.zone_changes_for_review.append(eid)
                elif not hits and _one_way_exit(decision):
                    edge["type"], edge["direction"] = "door", "oneway"
                    if a["zone"] != decision[1]:
                        edge["from"], edge["to"] = e["b"], e["a"]
                elif hits and decision[0] == "exit":
                    edge["type"], edge["direction"] = "door", "oneway"
                    if a["zone"] != decision[1]:
                        edge["from"], edge["to"] = e["b"], e["a"]
                elif hits:
                    cp_type, z_from, z_to = decision
                    edge["type"] = {"security": "security_checkpoint", "passport": "passport_control", "customs": "customs"}[cp_type]
                    edge["direction"] = "oneway"
                    if a["zone"] != z_from:
                        edge["from"], edge["to"] = e["b"], e["a"]
                    area_idx = int(hits[0])
                    record = cp_records.get((area_idx, cp_type, z_from, z_to))
                    if record is None:
                        props = area_props[area_idx] if area_idx < len(area_props) else {}
                        centre = checkpoint_areas[area_idx].centroid
                        record = {
                            "id": ids.checkpoint(fid), "type": cp_type, "name": props.get("name") or localized(f"facilities.categories.{cp_type}"), "floorId": fid,
                            "terminalId": props.get("terminalId") or _terminal_for(terminals, proj.lonlat(centre.x, centre.y), package, allow_none=True),
                            "fromZone": z_from, "toZone": z_to, "coordinates": proj.lonlat(centre.x, centre.y), "edgeIds": [],
                        }
                        cp_records[(area_idx, cp_type, z_from, z_to)] = record
                        package.setdefault("checkpoints", []).append(record)
                        report.checkpoints_created += 1
                    edge["checkpointId"] = record["id"]
                    record["edgeIds"].append(eid)
                else:
                    report.zone_changes_for_review.append(eid)
            new_edges.append(edge)
            report.edges_created += 1
        report.bridged_gaps.extend(eid for eid, e in fg.edges.items() if e.get("bridge"))
        report.floors[fid]["nodes"] = sum(1 for n in fg.nodes.values() if not n["manual"])
        report.floors[fid]["edges"] = sum(1 for e in fg.edges.values() if not e.get("manual"))
        report.floors[fid]["components"] = len(fg._node_components())
    # vertical edges created by connectors (see _place_connector): a zone change between floors is a one-way
    # deboarding flow (airside → arrivals) or something a human has to look at
    zone_by_node = {n["id"]: n["zone"] for n in new_nodes}
    vertical_edges = []
    for edge in package.pop("_pendingVerticalEdges", []):
        za, zb = zone_by_node.get(edge["from"], "unknown"), zone_by_node.get(edge["to"], "unknown")
        if za != zb:
            edge["zoneTransition"] = True
            decision = _checkpoint_for(za, zb)
            if decision is not None and decision[0] == "exit":  # deboarding flow between floors; a customs exit needs its area
                edge["direction"] = "oneway"
                if za != decision[1]:
                    edge["from"], edge["to"] = edge["to"], edge["from"]
            else:
                report.zone_changes_for_review.append(edge["id"])
        vertical_edges.append(edge)
    package["nodes"] = package.get("nodes", []) + new_nodes
    package["edges"] = package.get("edges", []) + new_edges + vertical_edges
    for g in package.get("gates", []):
        node = next((n for n in package["nodes"] if n["id"] == g.get("nodeId")), None)
        if node is not None and g.get("zone") in (None, "unknown"):
            g["zone"] = node["zone"]
    for f in package.get("facilities", []):
        node = next((n for n in package["nodes"] if n["id"] == f.get("nodeId")), None)
        if node is not None and f.get("zone") in (None, "unknown"):
            f["zone"] = node["zone"]
    if report.unattached:
        report.warnings.append(f"{len(report.unattached)} element(s) could not be attached without crossing a wall; place them manually in the editor.")
    if report.zone_changes_for_review:
        report.warnings.append(f"{len(report.zone_changes_for_review)} edge(s) change security zone outside a checkpoint area; review them in the editor.")
    if report.bridged_gaps:
        report.warnings.append(f"{len(report.bridged_gaps)} connection(s) bridge unmapped floor space between corridor polygons; confirm them on site.")
    return report


def _coords(geometry: dict[str, Any] | None) -> list[tuple[float, float]]:
    if not geometry:
        return []
    try:
        return [tuple(c) for c in shapely.get_coordinates(shape(geometry)).tolist()]
    except Exception:  # noqa: BLE001
        return []


def _walkable(fk: dict[str, list[Any]], walls: list[LineString], opts: GenerationOptions):
    corridors = [g for kind in WALKABLE_KINDS for g in fk.get(kind, [])]
    if corridors:
        walkable = unary_union(corridors)
        source = "corridors"
    else:
        buildings = fk.get("building", [])
        if not buildings:
            return None, "none"
        walkable = unary_union(buildings)
        if fk.get("room"):
            walkable = walkable.difference(unary_union(fk["room"]))
        source = "building_minus_rooms"
    blockers = [g for kind in BLOCKING_KINDS for g in fk.get(kind, [])]
    if blockers:
        walkable = walkable.difference(unary_union(blockers))
    if walls:
        walkable = walkable.difference(unary_union(walls).buffer(opts.wall_buffer_m))
    walkable = shapely.make_valid(walkable)
    parts = [p for p in _polygons(walkable) if p.area >= 2]
    if not parts:
        return None, source
    return unary_union(parts), source


def _wall_openings(walls: list[LineString], max_gap: float) -> list[tuple[float, float]]:
    """Midpoints of the gaps between wall ends: the doorways and open sides a bridge may pass through."""
    ends: list[tuple[int, Point]] = []
    for idx, w in enumerate(walls):
        coords = list(w.coords)
        if len(coords) < 2 or w.is_ring:
            continue
        ends.append((idx, Point(coords[0])))
        ends.append((idx, Point(coords[-1])))
    if len(ends) < 2:
        return []
    end_tree = shapely.STRtree([pt for _, pt in ends])
    wall_tree = shapely.STRtree(walls)
    seen: set[tuple[float, float]] = set()
    out: list[tuple[float, float]] = []
    for i, (wi, p) in enumerate(ends):
        for j in end_tree.query(p, predicate="dwithin", distance=max_gap):
            j = int(j)
            if j <= i or ends[j][0] == wi:
                continue
            gap = LineString([p, ends[j][1]])
            if gap.length < 0.6:
                continue
            blocked = False
            for k in wall_tree.query(gap, predicate="intersects"):
                w = walls[int(k)]
                if gap.crosses(w) or gap.intersection(w).length > 0.3:
                    blocked = True
                    break
            if blocked:
                continue
            mid = gap.interpolate(0.5, normalized=True)
            key = _key((mid.x, mid.y))
            if key not in seen:
                seen.add(key)
                out.append((mid.x, mid.y))
    return out


def _room_doors(room: Polygon, walls: list[LineString], explicit: list[tuple[float, float]]) -> list[tuple[float, float]]:
    doors = [d for d in explicit if room.exterior.distance(Point(d)) <= 1.0]
    if walls:
        wall_union = unary_union(walls).buffer(0.25)
        openings = room.exterior.difference(wall_union)
        for part in _lines(openings):
            if 0.5 <= part.length <= 8:
                p = part.interpolate(0.5, normalized=True)
                doors.append((p.x, p.y))
    center = room.centroid
    return sorted(doors, key=lambda d: math.dist(d, (center.x, center.y)))


def _names_from(props: dict[str, Any]) -> dict[str, str] | None:
    if not props.get("name"):
        return None
    out = {"en": props.get("name:en") or props["name"]}
    for loc in ("sq", "de"):
        if props.get(f"name:{loc}"):
            out[loc] = props[f"name:{loc}"]
    return out


def _terminal_for(terminals: list[dict[str, Any]], lonlat, package: dict[str, Any], allow_none: bool = False) -> str | None:
    if not terminals:
        if allow_none:
            return None
        coords = [c for f in package.get("features", {}).get("features", []) for c in _coords(f.get("geometry"))]
        bounds = [[min(c[0] for c in coords), min(c[1] for c in coords)], [max(c[0] for c in coords), max(c[1] for c in coords)]] if coords else None
        terminal = {"id": "T1", "code": "T1", "name": {loc: f"{txt} 1" for loc, txt in localized("common.labels.terminal").items()}, "description": None, "floorIds": [f["id"] for f in package.get("floors", [])], "bounds": bounds}
        package.setdefault("terminals", []).append(terminal)
        terminals.append(terminal)
        return terminal["id"]
    lon, lat = float(lonlat[0]), float(lonlat[1])
    for t in terminals:
        b = t.get("bounds")
        if b and b[0][0] <= lon <= b[1][0] and b[0][1] <= lat <= b[1][1]:
            return t["id"]
    if allow_none and len(terminals) > 1:
        return None
    return terminals[0]["id"]


def _propagate_zones(fg: _FloorGraph) -> None:
    """Generated nodes outside every zone polygon adopt the zone of their neighbours (never 'restricted')."""
    adj: dict[str, set[str]] = defaultdict(set)
    for e in fg.edges.values():
        adj[e["a"]].add(e["b"])
        adj[e["b"]].add(e["a"])
    for _ in range(200):
        updates: dict[str, str] = {}
        for nid, n in fg.nodes.items():
            if n["manual"] or n["zone"] != "unknown":
                continue
            votes = Counter(fg.nodes[nb]["zone"] for nb in adj[nid] if fg.nodes[nb]["zone"] not in ("unknown", "restricted"))
            if votes:
                updates[nid] = votes.most_common(1)[0][0]
        if not updates:
            break
        for nid, zone in updates.items():
            fg.nodes[nid]["zone"] = zone


def _place_connector(package, graphs, proj, ids, props, lonlat, level_floors, floors, nominal_floor_change, report, opts) -> None:
    ctype = str(props.get("connectorType") or "stairs")
    if ctype not in VERTICAL_TYPES:
        report.unattached.append({"kind": "connector", "id": props.get("osmId"), "reason": f"unsupported connector type {ctype}"})
        return
    placed: list[tuple[str, str]] = []
    xy = proj.xy(*lonlat)
    accessible = ctype == "elevator"
    name = _names_from(props)
    for fid in sorted(set(level_floors), key=lambda f: floors[f]["level"]):
        fg = graphs.get(fid)
        if fg is None:
            continue
        nid = fg.node_at(xy, ids, ctype, accessible, name, node_id=ids.node(fid))
        if fg.connect_point(nid, ids, opts.attach_max_m):
            placed.append((fid, nid))
            report.attached["connector"] += 1
        else:
            del fg.nodes[nid]
            fg.by_key.pop(_key(xy), None)
            report.unattached.append({"kind": "connector", "id": props.get("osmId"), "floorId": fid, "reason": "could not reach the skeleton without crossing a wall"})
    if len(placed) < 2:
        return
    base, per_level = VERTICAL_DURATION[ctype]
    direction = "both"
    if ctype == "escalator" and props.get("direction") in ("up", "down"):
        direction = "oneway"
    pending = package.setdefault("_pendingVerticalEdges", [])
    for (fa, na), (fb, nb) in zip(placed, placed[1:], strict=False):
        delta = abs(floors[fb]["level"] - floors[fa]["level"]) or 1
        frm, to = (na, nb) if props.get("direction") != "down" else (nb, na)
        pending.append({"id": ids.edge(f"{fa}_{fb}"), "from": frm, "to": to, "type": ctype, "distanceM": round(nominal_floor_change * delta, 2), "durationS": base + per_level * delta, "direction": direction, "accessible": accessible, "status": "open", "floorIds": [fa, fb], "checkpointId": None, "zoneTransition": False})
        report.edges_created += 1


__all__ = ["AUTO_EDGE", "AUTO_NODE", "GenerationOptions", "GenerationReport", "generate_graph"]
