"""Map validation rules and the readiness score."""
from __future__ import annotations

import copy

from shapely.geometry import LineString

from app.gis.geojson_import import import_geojson
from app.gis.readiness import compute_readiness
from app.routing.validation import validate_package
from app.schemas.map_package import MapPackage

APPROVED = {"src_demo"}


def test_demo_package_passes_every_rule(demo_package):
    report = validate_package(demo_package, approved_source_refs=APPROVED)
    assert report.passed, report.to_dict()
    assert report.rules_failed() == set()


def test_every_demo_edge_passes_edge_crosses_wall(demo_package):
    report = validate_package(demo_package, approved_source_refs=APPROVED)
    assert "edge_crosses_wall" not in report.rules_failed()
    nodes = {n.id: n for n in demo_package.nodes}
    walls = {}
    for feat in demo_package.features.features:
        if feat.properties.kind == "wall":
            walls.setdefault(feat.properties.floor_id, []).append(LineString(feat.geometry.coordinates))
    assert walls, "demo package should contain wall features"
    for edge in demo_package.edges:
        a, b = nodes[edge.from_node], nodes[edge.to]
        if a.floor_id != b.floor_id or a.coordinates == b.coordinates:
            continue
        segment = LineString([a.coordinates, b.coordinates])
        assert not any(segment.crosses(w) for w in walls.get(a.floor_id, [])), edge.id


def _package_with(demo_package_json, mutate) -> MapPackage:
    data = copy.deepcopy(demo_package_json)
    mutate(data)
    return MapPackage.model_validate(data)


def test_wall_crossing_edge_is_detected(demo_package_json):
    def mutate(data):
        nodes = {n["id"]: n for n in data["nodes"]}
        edge = next(e for e in data["edges"] if e["type"] == "corridor" and nodes[e["from"]]["coordinates"] != nodes[e["to"]]["coordinates"] and nodes[e["from"]]["floorId"] == "L1")
        (x1, y1), (x2, y2) = nodes[edge["from"]]["coordinates"], nodes[edge["to"]]["coordinates"]
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        dx, dy = x2 - x1, y2 - y1
        wall = [[mx - dy, my + dx], [mx + dy, my - dx]]  # perpendicular through the midpoint
        data["features"]["features"].append({"type": "Feature", "properties": {"kind": "wall", "floorId": "L1"}, "geometry": {"type": "LineString", "coordinates": wall}})
        data["_edge"] = edge["id"]

    pkg = _package_with(demo_package_json, mutate)
    report = validate_package(pkg, approved_source_refs=APPROVED)
    assert "edge_crosses_wall" in report.rules_failed()


def test_duplicate_gate_codes_are_detected(demo_package_json):
    def mutate(data):
        clone = copy.deepcopy(data["gates"][0])
        clone["id"] = "gate_dup"
        data["gates"].append(clone)

    report = validate_package(_package_with(demo_package_json, mutate), approved_source_refs=APPROVED)
    assert "duplicate_gates" in report.rules_failed()


def test_zone_transition_without_checkpoint_is_detected(demo_package_json):
    def mutate(data):
        landside = next(n for n in data["nodes"] if n["zone"] == "landside" and n["floorId"] == "L1" and n["type"] == "corridor")
        airside = next(n for n in data["nodes"] if n["zone"] == "airside" and n["floorId"] == "L1" and n["type"] == "corridor")
        data["edges"].append({"id": "e_illegal", "from": landside["id"], "to": airside["id"], "type": "corridor", "distanceM": 10, "direction": "both", "accessible": True, "status": "open", "floorIds": ["L1"], "checkpointId": None, "zoneTransition": True})

    report = validate_package(_package_with(demo_package_json, mutate), approved_source_refs=APPROVED)
    assert "zone_transition_without_checkpoint" in report.rules_failed()


def test_disconnected_gate_node_is_detected(demo_package_json):
    def mutate(data):
        data["nodes"].append({"id": "n_gate_Z9", "floorId": "L1", "terminalId": "A", "zone": "airside", "coordinates": [0.004, 0.0009], "type": "gate", "accessible": True, "name": None, "refId": "gate_Z9"})
        data["gates"].append({"id": "gate_Z9", "code": "Z9", "terminalId": "A", "floorId": "L1", "zone": "airside", "coordinates": [0.004, 0.0009], "nodeId": "n_gate_Z9", "status": "open"})

    report = validate_package(_package_with(demo_package_json, mutate), approved_source_refs=APPROVED)
    assert {"disconnected_nodes", "unreachable_gate"} <= report.rules_failed()


def test_gate_without_node_and_wrong_floor_are_detected(demo_package_json):
    def mutate(data):
        data["gates"][0]["nodeId"] = "n_missing"
        data["edges"][0]["floorIds"] = ["L2"]

    def mutate_floor(data):
        data["edges"][0]["floorIds"] = ["L2"] if data["nodes"][0]["floorId"] != "L2" else ["L0"]

    data = copy.deepcopy(demo_package_json)
    mutate(data)
    pkg = MapPackage.model_validate(data)
    report = validate_package(pkg, approved_source_refs=APPROVED)
    assert {"gate_without_node", "wrong_floor"} <= report.rules_failed()


def test_unapproved_sources_block_publication(demo_package):
    report = validate_package(demo_package, approved_source_refs=set())
    assert "unverified_dataset" in report.rules_failed()
    assert not report.passed


def test_missing_source_and_license(demo_package_json):
    def mutate(data):
        data["version"]["sources"] = []

    report = validate_package(_package_with(demo_package_json, mutate), approved_source_refs=APPROVED)
    assert "missing_source" in report.rules_failed()

    def mutate_license(data):
        data["version"]["sources"][0]["license"] = ""

    report = validate_package(_package_with(demo_package_json, mutate_license), approved_source_refs=APPROVED)
    assert "missing_license" in report.rules_failed()


def test_readiness_score(demo_package):
    full = compute_readiness(demo_package, APPROVED)
    assert full["total"] == 100
    assert sum(full["weights"].values()) == 100
    without_licence = compute_readiness(demo_package, set())
    assert without_licence["breakdown"]["licenseClarity"] == 0
    assert without_licence["total"] == 80


def test_geojson_import_merge_and_replace(demo_package_json):
    package = copy.deepcopy(demo_package_json)
    before = len(package["features"]["features"])
    collection = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"kind": "room", "floorId": "L1", "name": "Test room"}, "geometry": {"type": "Polygon", "coordinates": [[[0.001, 0.001], [0.0011, 0.001], [0.0011, 0.0011], [0.001, 0.0011], [0.001, 0.001]]]}},
        {"type": "Feature", "properties": {"indoor": "wall", "level": "3"}, "geometry": {"type": "LineString", "coordinates": [[0.001, 0.001], [0.0012, 0.001]]}},
        {"type": "Feature", "properties": {"kind": "room", "floorId": "L1"}, "geometry": None},
        {"type": "Feature", "properties": {"floorId": "L1"}, "geometry": {"type": "Point", "coordinates": [0.001, 0.001]}},
    ]}
    result = import_geojson(package, collection, mode="merge")
    assert result.imported == 2 and result.skipped == 2
    assert result.floors_created == ["L3"]
    assert len(package["features"]["features"]) == before + 2
    assert MapPackage.model_validate(package)
    replaced = import_geojson(copy.deepcopy(demo_package_json), collection, mode="replace")
    assert len(replaced.package["features"]["features"]) == 2
