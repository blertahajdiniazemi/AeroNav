"""Generate data/demo/routing-fixtures.json from the demo package with the Python engine.

Every case must have a unique optimal path (count_optimal_paths == 1) so the TypeScript engine can be compared
exactly on nodeIds and instruction types. Run: python scripts/generate_routing_fixtures.py
"""
from __future__ import annotations

import json
import sys
from datetime import UTC, datetime
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import REPO_DIR  # noqa: E402
from app.routing.engine import RouteOptions, count_optimal_paths, find_route  # noqa: E402
from app.routing.graph import Graph  # noqa: E402
from app.schemas.map_package import MapPackage  # noqa: E402

PACKAGE_PATH = REPO_DIR / "data" / "demo" / "aeronav-demo.map-package.json"
OUTPUT_PATH = REPO_DIR / "data" / "demo" / "routing-fixtures.json"

CASES: list[tuple[str, dict, dict, dict]] = [
    ("gate_A12_to_gate_A3_fastest", {"gateCode": "A12"}, {"gateCode": "A3"}, {"profile": "fastest"}),
    ("gate_A12_to_gate_A3_shortest", {"gateCode": "A12"}, {"gateCode": "A3"}, {"profile": "shortest"}),
    ("gate_A12_to_horizon_lounge", {"gateCode": "A12"}, {"facilityId": "fac_A_L2_lounge"}, {"profile": "fastest"}),
    ("entrance_A_L0_to_gate_B5_fastest", {"nodeId": "n_A_L0_entrance_150_0"}, {"gateCode": "B5"}, {"profile": "fastest"}),
    ("entrance_A_L0_to_gate_B5_wheelchair", {"nodeId": "n_A_L0_entrance_150_0"}, {"gateCode": "B5"}, {"profile": "fastest", "wheelchair": True}),
    ("kiosks_B_to_gate_B14", {"facilityId": "fac_B_kiosks"}, {"gateCode": "B14"}, {"profile": "fastest"}),
    ("gate_B14_to_gate_A5", {"gateCode": "B14"}, {"gateCode": "A5"}, {"profile": "fastest"}),
    ("gate_A3_to_taxi_rank_A", {"gateCode": "A3"}, {"facilityId": "fac_A_taxi"}, {"profile": "fastest"}),
    ("gate_B3_to_taxi_rank_B", {"gateCode": "B3"}, {"facilityId": "fac_B_taxi"}, {"profile": "fastest"}),
    ("gate_A3_to_checkin_A_01_12_via_arrivals", {"gateCode": "A3"}, {"facilityId": "fac_A_checkin_1"}, {"profile": "fastest"}),
    ("railway_station_to_gate_A1", {"facilityId": "fac_station"}, {"gateCode": "A1"}, {"profile": "fastest"}),
    ("horizon_lounge_to_skyline_lounge_avoid_escalators", {"facilityId": "fac_A_L2_lounge"}, {"facilityId": "fac_B_L2_lounge"}, {"profile": "fastest", "avoidEscalators": True}),
]

EXPECTATIONS = {
    "gate_A3_to_checkin_A_01_12_via_arrivals": {"checkpointIds": ["cp_A_customs"]},
}


def resolve(graph: Graph, endpoint: dict) -> str:
    if "gateCode" in endpoint:
        return graph.gates_by_code[endpoint["gateCode"].upper()].node_id
    if "facilityId" in endpoint:
        return graph.facilities[endpoint["facilityId"]].node_id
    return endpoint["nodeId"]


def to_options(raw: dict) -> RouteOptions:
    return RouteOptions(
        profile=raw.get("profile", "fastest"), wheelchair=raw.get("wheelchair", False), avoid_stairs=raw.get("avoidStairs", False),
        avoid_escalators=raw.get("avoidEscalators", False), elevators_only=raw.get("elevatorsOnly", False), walking_speed_mps=raw.get("walkingSpeedMps"),
    )


def main() -> int:
    pkg = MapPackage.model_validate(json.loads(PACKAGE_PATH.read_text(encoding="utf-8")))
    graph = Graph.from_package(pkg)
    cases = []
    failures = 0
    for name, src, dst, raw_options in CASES:
        start, goal = resolve(graph, src), resolve(graph, dst)
        options = to_options(raw_options)
        result = find_route(graph, start, goal, options, locale="en")
        if result is None:
            print(f"FAIL {name}: no route")
            failures += 1
            continue
        ties = count_optimal_paths(graph, start, goal, options)
        if ties != 1:
            print(f"FAIL {name}: {ties} optimal paths (fixture must be unique)")
            failures += 1
        for key, expected in EXPECTATIONS.get(name, {}).items():
            actual = {"checkpointIds": result.checkpoint_ids}[key]
            if actual != expected:
                print(f"FAIL {name}: {key}={actual!r}, expected {expected!r}")
                failures += 1
        cases.append({
            "name": name,
            "from": src,
            "to": dst,
            "options": raw_options,
            "expected": {
                "nodeIds": result.node_ids,
                "edgeIds": result.edge_ids,
                "distanceM": round(result.distance_m, 2),
                "durationS": round(result.duration_s, 2),
                "floorIds": result.floor_ids,
                "floorChanges": result.floor_changes,
                "zones": result.zones,
                "checkpointIds": result.checkpoint_ids,
                "oneWay": result.one_way,
                "instructionTypes": [i.type for i in result.instructions],
            },
        })
        print(f"ok   {name}: {len(result.node_ids)} nodes, {result.distance_m} m, {result.duration_s} s, floors {result.floor_ids}, checkpoints {result.checkpoint_ids}")
    if failures:
        print(f"{failures} failure(s); fixtures not written")
        return 1
    OUTPUT_PATH.write_text(json.dumps({
        "schema": "aeronav.routing-fixtures/1",
        "generatedAt": datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "generator": "backend/scripts/generate_routing_fixtures.py (aeronav-python/1)",
        "package": PACKAGE_PATH.relative_to(REPO_DIR).as_posix(),
        "mapVersion": pkg.version.version,
        "tolerances": {"distanceM": 0.05, "durationS": 0.05},
        "cases": cases,
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {len(cases)} cases to {OUTPUT_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
