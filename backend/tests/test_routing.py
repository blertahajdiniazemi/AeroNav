"""Routing engine tests against the demo package and the shared fixtures."""
from __future__ import annotations

import random

import pytest

from app.routing.engine import RouteOptions, find_route
from app.routing.graph import Graph
from app.routing.instructions import render_text
from app.schemas.map_package import CHECKPOINT_EDGE_TYPES, VERTICAL_EDGE_TYPES, MapPackage

TOLERANCE = 0.05


def resolve(graph: Graph, endpoint: dict) -> str:
    if "gateCode" in endpoint:
        return graph.gates_by_code[endpoint["gateCode"].upper()].node_id
    if "facilityId" in endpoint:
        return graph.facilities[endpoint["facilityId"]].node_id
    return endpoint["nodeId"]


def options_from(raw: dict) -> RouteOptions:
    return RouteOptions(
        profile=raw.get("profile", "fastest"), wheelchair=raw.get("wheelchair", False), avoid_stairs=raw.get("avoidStairs", False),
        avoid_escalators=raw.get("avoidEscalators", False), elevators_only=raw.get("elevatorsOnly", False), walking_speed_mps=raw.get("walkingSpeedMps"),
    )


def edges_of(graph: Graph, result):
    return [graph.edges[e] for e in result.edge_ids]


def test_fixture_file_has_at_least_twelve_cases(routing_fixtures):
    assert routing_fixtures["schema"] == "aeronav.routing-fixtures/1"
    assert len(routing_fixtures["cases"]) >= 12
    assert len({c["name"] for c in routing_fixtures["cases"]}) == len(routing_fixtures["cases"])


def test_fixtures_reproduce_exactly(demo_graph, routing_fixtures):
    for case in routing_fixtures["cases"]:
        start, goal = resolve(demo_graph, case["from"]), resolve(demo_graph, case["to"])
        result = find_route(demo_graph, start, goal, options_from(case["options"]))
        expected = case["expected"]
        assert result is not None, case["name"]
        assert result.node_ids == expected["nodeIds"], case["name"]
        assert result.edge_ids == expected["edgeIds"], case["name"]
        assert abs(result.distance_m - expected["distanceM"]) <= TOLERANCE, case["name"]
        assert abs(result.duration_s - expected["durationS"]) <= TOLERANCE, case["name"]
        assert result.floor_ids == expected["floorIds"], case["name"]
        assert result.floor_changes == expected["floorChanges"], case["name"]
        assert result.zones == expected["zones"], case["name"]
        assert result.checkpoint_ids == expected["checkpointIds"], case["name"]
        assert result.one_way == expected["oneWay"], case["name"]
        assert [i.type for i in result.instructions] == expected["instructionTypes"], case["name"]


def test_shortest_and_fastest_differ_only_in_cost_model(demo_graph):
    start, goal = demo_graph.gates_by_code["A12"].node_id, demo_graph.gates_by_code["A3"].node_id
    fastest = find_route(demo_graph, start, goal, RouteOptions(profile="fastest"))
    shortest = find_route(demo_graph, start, goal, RouteOptions(profile="shortest"))
    assert fastest is not None and shortest is not None
    assert shortest.distance_m <= fastest.distance_m + 1e-6


@pytest.mark.parametrize(
    ("src", "dst"),
    [("n_gate_A12", "n_gate_B5"), ("n_A_L0_entrance_150_0", "n_gate_B5"), ("n_fac_fac_station", "n_gate_A1"), ("n_gate_B3", "n_fac_fac_B_taxi"), ("n_gate_A3", "n_fac_fac_A_checkin_1"), ("n_fac_fac_A_L2_lounge", "n_fac_fac_B_L2_lounge")],
)
def test_wheelchair_routes_use_no_stairs_or_escalators(demo_graph, src, dst):
    result = find_route(demo_graph, src, dst, RouteOptions(wheelchair=True))
    assert result is not None
    for edge in edges_of(demo_graph, result):
        assert edge.type not in ("stairs", "escalator"), edge.id
        assert edge.accessible, edge.id
    for node_id in result.node_ids:
        assert demo_graph.nodes[node_id].accessible, node_id
    assert all(i.type not in ("stairs_up", "stairs_down", "escalator_up", "escalator_down") for i in result.instructions)


def test_closing_passport_controls_removes_route_instead_of_inventing_one(demo_package):
    graph = Graph.from_package(demo_package)
    start, goal = graph.gates_by_code["A12"].node_id, graph.gates_by_code["B5"].node_id
    direct = find_route(graph, start, goal)
    assert direct is not None and direct.checkpoint_ids == ["cp_skybridge_passport"]
    for edge in graph.edges.values():
        if edge.checkpoint_id == "cp_skybridge_passport":
            edge.status = "closed"
    detour = find_route(graph, start, goal)
    # Still physically possible: leave airside through arrivals/customs, re-enter Terminal B via security + passport control.
    assert detour is not None
    assert "cp_skybridge_passport" not in detour.checkpoint_ids
    assert "cp_B_passport" in detour.checkpoint_ids and detour.distance_m > direct.distance_m
    for edge in graph.edges.values():
        if edge.checkpoint_id == "cp_B_passport":
            edge.status = "closed"
    assert find_route(graph, start, goal) is None  # B5 unreachable from Terminal A -> noRoute, never an invented path


def _sample_pairs(graph: Graph, count: int) -> list[tuple[str, str]]:
    rng = random.Random(20261207)
    candidates = [n for n in graph.nodes if graph.nodes[n].type in ("gate", "facility", "entrance")]
    return [tuple(rng.sample(candidates, 2)) for _ in range(count)]


def test_oneway_edges_are_never_traversed_backwards(demo_graph, routing_fixtures):
    pairs = [(resolve(demo_graph, c["from"]), resolve(demo_graph, c["to"])) for c in routing_fixtures["cases"]] + _sample_pairs(demo_graph, 80)
    checked = 0
    for start, goal in pairs:
        for options in (RouteOptions(), RouteOptions(profile="shortest"), RouteOptions(wheelchair=True)):
            result = find_route(demo_graph, start, goal, options)
            if result is None:
                continue
            for (u, v), edge in zip(zip(result.node_ids, result.node_ids[1:], strict=False), edges_of(demo_graph, result), strict=True):
                assert {edge.from_id, edge.to_id} == {u, v}
                if edge.direction == "oneway":
                    assert (edge.from_id, edge.to_id) == (u, v), f"one-way edge {edge.id} traversed backwards"
                    checked += 1
    assert checked > 0


def test_routes_change_zone_only_through_checkpoints_or_oneway_flow_edges(demo_graph, routing_fixtures):
    pairs = [(resolve(demo_graph, c["from"]), resolve(demo_graph, c["to"])) for c in routing_fixtures["cases"]] + _sample_pairs(demo_graph, 80)
    transitions = 0
    for start, goal in pairs:
        result = find_route(demo_graph, start, goal)
        if result is None:
            continue
        for (u, v), edge in zip(zip(result.node_ids, result.node_ids[1:], strict=False), edges_of(demo_graph, result), strict=True):
            if demo_graph.nodes[u].zone != demo_graph.nodes[v].zone:
                transitions += 1
                allowed = edge.type in CHECKPOINT_EDGE_TYPES or (edge.direction == "oneway" and edge.type in (*VERTICAL_EDGE_TYPES, "door"))
                assert allowed, f"edge {edge.id} changes zone {demo_graph.nodes[u].zone}->{demo_graph.nodes[v].zone} without a checkpoint"
    assert transitions > 0


def test_instruction_structure_rules(demo_graph, routing_fixtures):
    for case in routing_fixtures["cases"]:
        start, goal = resolve(demo_graph, case["from"]), resolve(demo_graph, case["to"])
        result = find_route(demo_graph, start, goal, options_from(case["options"]))
        assert result is not None
        ins = result.instructions
        assert ins[0].type == "depart" and ins[0].node_id == start and ins[0].distance_m == 0
        assert ins[-1].type == "arrive" and ins[-1].node_id == goal and ins[-1].side in ("left", "right", "ahead")
        assert ins[0].target is not None and ins[-1].target is not None
        for i in ins:
            if i.type.startswith(("elevator_", "escalator_", "stairs_")):
                assert i.target_floor_id is not None and i.distance_m == 0
            if i.type in ("security", "passport", "customs"):
                assert i.checkpoint is not None and i.distance_m > 0
            if i.type.startswith(("turn_", "slight_", "sharp_")) or i.type == "u_turn":
                assert i.distance_m == 0
        vertical_m = sum(e.distance_m for e in edges_of(demo_graph, result) if e.is_vertical)
        assert abs(sum(i.distance_m for i in ins) + vertical_m - result.distance_m) < 0.05, case["name"]
        assert result.floor_changes == sum(1 for e in edges_of(demo_graph, result) if e.is_vertical)


@pytest.mark.parametrize("locale", ["en", "sq", "de"])
def test_instruction_text_renders_in_every_locale(demo_graph, locale):
    result = find_route(demo_graph, demo_graph.gates_by_code["A3"].node_id, demo_graph.facilities["fac_A_taxi"].node_id, locale=locale)
    assert result is not None
    for i in result.instructions:
        assert i.text, i.type
        assert "{" not in i.text and "}" not in i.text, i.text
        assert render_text(demo_graph, i, locale) == i.text


def test_display_names_are_localized_for_gates(demo_graph):
    result = find_route(demo_graph, demo_graph.gates_by_code["A12"].node_id, demo_graph.gates_by_code["A3"].node_id)
    assert result is not None
    assert result.instructions[0].target.model_dump(exclude_none=True) == {"en": "Gate A12", "sq": "Porta A12", "de": "Gate A12"}


def test_no_route_returns_none_for_isolated_target(demo_package):
    graph = Graph.from_package(MapPackage.model_validate(demo_package.to_json_dict()))
    target = graph.gates_by_code["B16"].node_id
    for edge in list(graph.edges.values()):
        if target in (edge.from_id, edge.to_id):
            edge.status = "closed"
    assert find_route(graph, graph.gates_by_code["A1"].node_id, target) is None
