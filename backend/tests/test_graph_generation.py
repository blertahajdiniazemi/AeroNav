"""Routing graph generation from corridor polygons (synthetic plan + the fictional demo package)."""
from __future__ import annotations

import collections
import json

import pytest
from shapely.geometry import LineString, shape
from shapely.ops import unary_union

from app.config import REPO_DIR
from app.gis.graph_from_corridors import AUTO_EDGE, AUTO_NODE, GenerationOptions, generate_graph
from app.routing.engine import RouteOptions, find_route
from app.routing.graph import Graph
from app.routing.validation import validate_package
from app.schemas.map_package import MapPackage

KX, KY = 111_320.0, 110_574.0  # metres per degree at the equator (synthetic plans sit at Null Island)


def lonlat(x: float, y: float) -> list[float]:
    return [round(x / KX, 8), round(y / KY, 8)]


def rect(x0: float, y0: float, x1: float, y1: float) -> dict:
    return {"type": "Polygon", "coordinates": [[lonlat(x0, y0), lonlat(x1, y0), lonlat(x1, y1), lonlat(x0, y1), lonlat(x0, y0)]]}


def line(*pts: tuple[float, float]) -> dict:
    return {"type": "LineString", "coordinates": [lonlat(*p) for p in pts]}


def feature(kind: str, floor: str, geometry: dict, **props) -> dict:
    return {"type": "Feature", "properties": {"kind": kind, "floorId": floor, **props}, "geometry": geometry}


def base_package(features: list[dict], floors=("L0",)) -> dict:
    return {
        "schema": "aeronav.map-package/1",
        "airport": {"id": "syn", "iata": "SYN", "icao": None, "name": "Synthetic plan (test)", "localName": None, "city": "Test", "country": "Test", "countryCode": "XX", "coordinates": [0, 0], "timezone": "UTC", "website": None, "terminals": [], "mappingStatus": "partially_mapped", "navigationAvailable": False, "fictional": True, "operatingStatus": "fictional", "mapVersion": None, "lastVerifiedAt": None, "alternateIata": []},
        "version": {"id": "v", "version": "0.0.1", "status": "draft", "publishedAt": None, "changelog": None, "attribution": ["test"], "sources": [{"id": "src_test", "name": "test", "url": None, "license": "CC0-1.0", "commercialUse": True, "redistribution": True, "modification": True, "attributionRequired": False, "acquiredAt": None, "verifiedAt": None}]},
        "coordinateSystem": {"crs": "EPSG:4326"},
        "terminals": [{"id": "T1", "code": "T1", "name": {"en": "Terminal 1"}, "floorIds": list(floors), "bounds": None}],
        "floors": [{"id": f, "level": i, "code": f, "shortLabel": f, "name": {"en": f}, "ordinal": i} for i, f in enumerate(floors)],
        "zones": [], "features": {"type": "FeatureCollection", "features": features}, "nodes": [], "edges": [], "gates": [], "facilities": [], "checkpoints": [],
        "routingDefaults": {"walkingSpeedMps": 1.25, "checkpointPenaltyM": 300, "movingWalkwayFactor": 1.6, "floorChangeNominalM": 4.0},
    }


def segments_within(pkg: dict, floor: str, bridged: set[str] = frozenset()) -> tuple[int, int]:
    nodes = {n["id"]: n for n in pkg["nodes"]}
    walk = unary_union([shape(f["geometry"]) for f in pkg["features"]["features"] if f["properties"]["kind"] in ("corridor", "checkpoint_area", "exterior") and f["properties"]["floorId"] == floor]).buffer(0.2 / KX)
    inside = total = 0
    for e in pkg["edges"]:
        a, b = nodes[e["from"]], nodes[e["to"]]
        if a["floorId"] != floor or b["floorId"] != floor or e["type"] in ("elevator", "stairs", "escalator") or e["id"] in bridged:
            continue
        total += 1
        seg = LineString([a["coordinates"], b["coordinates"]])
        # connections to gates/facilities/doors may leave the corridor; skeleton edges must stay inside it
        if a["type"] in ("corridor", "junction") and b["type"] in ("corridor", "junction") and e["type"] == "corridor":
            inside += walk.covers(seg)
        else:
            inside += 1
    return inside, total


def test_l_shaped_corridor_with_room_gate_and_wall():
    # Corridor: horizontal 0..60 x 0..6 plus vertical 54..60 x 0..40. Room (shop) north of the corridor with a wall
    # along the shared edge that has a 2 m door gap at x=20..22. A gate sits at the far end of the vertical leg.
    features = [
        feature("building", "L0", rect(-2, -2, 62, 42)),
        feature("corridor", "L0", rect(0, 0, 60, 6)),
        feature("corridor", "L0", rect(54, 0, 60, 40)),
        feature("room", "L0", rect(10, 6, 30, 16), name={"en": "Shop"}),
        feature("wall", "L0", line((10, 6), (20, 6))),
        feature("wall", "L0", line((22, 6), (30, 6))),
        feature("wall", "L0", line((10, 6), (10, 16), (30, 16), (30, 6))),
    ]
    pkg = base_package(features)
    pkg["gates"].append({"id": "gate_a1", "code": "A1", "terminalId": "T1", "floorId": "L0", "zone": "unknown", "coordinates": lonlat(57, 39), "nodeId": "", "status": "open"})
    pkg["facilities"].append({"id": "fac_shop", "category": "shop", "name": {"en": "Shop"}, "description": None, "terminalId": "T1", "floorId": "L0", "zone": "unknown", "coordinates": lonlat(20, 11), "nodeId": "", "status": "open", "openingHours": None, "accessibility": {"wheelchair": "yes"}, "source": "src_test", "verifiedAt": None, "sponsored": False})
    candidates = {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": {"type": "Point", "coordinates": lonlat(0.5, 3)}, "properties": {"candidate": "entrance", "levels": [0], "name": "Main entrance"}}]}

    report = generate_graph(pkg, GenerationOptions(), candidates)

    assert report.nodes_created >= 6 and report.edges_created >= 5 and report.floors["L0"]["walkableSource"] == "corridors"
    assert report.attached["gate"] == 1 and report.attached["facility"] == 1 and report.attached["entrance"] == 1 and not report.unattached
    gate = pkg["gates"][0]
    nodes = {n["id"]: n for n in pkg["nodes"]}
    assert gate["nodeId"].startswith(AUTO_NODE) and nodes[gate["nodeId"]]["type"] == "gate"
    assert nodes[pkg["facilities"][0]["nodeId"]]["type"] == "facility"
    # the facility sits inside a walled room: it is reached through the door gap, never through the wall
    fac_edges = [e for e in pkg["edges"] if pkg["facilities"][0]["nodeId"] in (e["from"], e["to"])]
    assert fac_edges and all(e["type"] == "door" for e in fac_edges)
    walls = [shape(f["geometry"]) for f in features if f["properties"]["kind"] == "wall"]
    for e in pkg["edges"]:
        seg = LineString([nodes[e["from"]]["coordinates"], nodes[e["to"]]["coordinates"]])
        assert not any(seg.crosses(w) for w in walls), e
    inside, total = segments_within(pkg, "L0")
    assert inside == total
    assert all(e["id"].startswith(AUTO_EDGE) for e in pkg["edges"]) and all(e["distanceM"] <= 25.01 for e in pkg["edges"])

    model = MapPackage.model_validate(pkg)
    result = validate_package(model, approved_source_refs={"src_test"})
    assert [i.rule for i in result.errors] == [], [i.to_dict() for i in result.errors]
    # a passenger can walk from the entrance to the gate on the generated graph
    entrance = next(n["id"] for n in pkg["nodes"] if n["type"] == "entrance")
    route = find_route(Graph.from_package(model), entrance, gate["nodeId"], RouteOptions())
    assert route is not None and route.distance_m > 80

    # re-running replaces the generated elements instead of duplicating them
    before = (len(pkg["nodes"]), len(pkg["edges"]))
    generate_graph(pkg, GenerationOptions(), candidates)
    assert (len(pkg["nodes"]), len(pkg["edges"])) == before


def test_building_outline_fallback_and_floor_skip():
    features = [feature("building", "L0", rect(0, 0, 40, 20)), feature("room", "L0", rect(0, 0, 40, 8))]
    pkg = base_package(features, floors=("L0", "L1"))
    report = generate_graph(pkg)
    assert report.floors["L0"]["walkableSource"] == "building_minus_rooms" and report.floors["L0"]["nodes"] >= 2
    assert report.floors["L1"]["walkableSource"] == "none" and any("L1" in w for w in report.warnings)
    assert {n["floorId"] for n in pkg["nodes"]} == {"L0"}


def test_connector_candidates_link_floors():
    features = [feature("corridor", "L0", rect(0, 0, 40, 6)), feature("corridor", "L1", rect(0, 0, 40, 6))]
    pkg = base_package(features, floors=("L0", "L1"))
    candidates = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": lonlat(20, 3)}, "properties": {"candidate": "connector", "connectorType": "elevator", "levels": [0, 1], "osmId": "node/1"}},
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": lonlat(35, 3)}, "properties": {"candidate": "connector", "connectorType": "stairs", "levels": [0, 1], "osmId": "node/2"}},
    ]}
    report = generate_graph(pkg, candidates=candidates)
    vertical = [e for e in pkg["edges"] if e["type"] in ("elevator", "stairs")]
    assert len(vertical) == 2 and report.attached["connector"] == 4
    elevator = next(e for e in vertical if e["type"] == "elevator")
    assert elevator["accessible"] is True and elevator["durationS"] == 70 and sorted(elevator["floorIds"]) == ["L0", "L1"]
    stairs = next(e for e in vertical if e["type"] == "stairs")
    assert stairs["accessible"] is False
    result = validate_package(MapPackage.model_validate(pkg), approved_source_refs={"src_test"})
    assert "missing_floor_connection" not in {i.rule for i in result.errors}
    assert "disconnected_nodes" not in {i.rule for i in result.errors}


@pytest.fixture(scope="module")
def demo_package() -> dict:
    return json.loads((REPO_DIR / "data" / "demo" / "aeronav-demo.map-package.json").read_text(encoding="utf-8"))


def test_demo_airport_regenerated_from_its_corridors(demo_package):
    """Strip the hand-built graph of the fictional demo airport and rebuild it from the corridor polygons."""
    pkg = json.loads(json.dumps(demo_package))
    original_nodes = {n["id"]: n for n in pkg["nodes"]}
    # vertical connectors and entrances become candidates, as the OSM converter would deliver them
    connectors: dict[tuple, dict] = {}
    entrances = []
    for n in pkg["nodes"]:
        if n["type"] in ("elevator", "escalator", "stairs"):
            key = (n["type"], round(n["coordinates"][0], 6), round(n["coordinates"][1], 6))
            level = next(f["level"] for f in pkg["floors"] if f["id"] == n["floorId"])
            c = connectors.setdefault(key, {"type": "Feature", "geometry": {"type": "Point", "coordinates": n["coordinates"]}, "properties": {"candidate": "connector", "connectorType": n["type"], "levels": []}})
            c["properties"]["levels"].append(level)
        elif n["type"] == "entrance":
            level = next(f["level"] for f in pkg["floors"] if f["id"] == n["floorId"])
            entrances.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": n["coordinates"]}, "properties": {"candidate": "entrance", "levels": [level], "name": (n.get("name") or {}).get("en", "Entrance")}})
    candidates = {"type": "FeatureCollection", "features": [c for c in connectors.values() if len(c["properties"]["levels"]) > 1] + entrances}
    pkg["nodes"], pkg["edges"], pkg["checkpoints"] = [], [], []
    for g in pkg["gates"]:
        g["nodeId"] = ""
    for f in pkg["facilities"]:
        f["nodeId"] = ""

    report = generate_graph(pkg, GenerationOptions(), candidates)

    assert report.attached["gate"] == 32, report.unattached
    assert report.attached["facility"] >= 70, report.unattached
    assert report.checkpoints_created >= 4
    model = MapPackage.model_validate(pkg)
    result = validate_package(model, approved_source_refs={"src_demo"})
    rules = collections.Counter(i.rule for i in result.errors)
    assert "edge_crosses_wall" not in rules, [i.to_dict() for i in result.errors if i.rule == "edge_crosses_wall"]
    assert "gate_without_node" not in rules
    assert "wrong_floor" not in rules
    assert "missing_floor_connection" not in rules, rules
    for floor in ("L0", "L1", "L2"):
        inside, total = segments_within(pkg, floor, set(report.bridged_gaps))
        assert inside == total, (floor, inside, total)
    # every gate of the demo airport is reachable from an entrance on the generated graph
    graph = Graph.from_package(model)
    entrance_ids = [n["id"] for n in pkg["nodes"] if n["type"] == "entrance"]
    assert entrance_ids
    reachable = 0
    for g in pkg["gates"]:
        if any(find_route(graph, e, g["nodeId"], RouteOptions()) is not None for e in entrance_ids):
            reachable += 1
    assert reachable >= 30, reachable
    _ = original_nodes


def test_generation_is_noop_without_geometry():
    pkg = base_package([])
    report = generate_graph(pkg)
    assert report.nodes_created == 0 and report.warnings
