"""OpenStreetMap indoor conversion (synthetic Overpass answer near 0.1°E 0.1°N – not a real airport)."""
from __future__ import annotations

import json

import pytest

from app.gis.geojson_import import import_geojson
from app.gis.osm_indoor import OSM_ATTRIBUTION, bbox_around, connector_type, convert_overpass, facility_category, kind_for, overpass_query, parse_levels


def _square(x: float, y: float, size: float = 0.0004) -> list[dict[str, float]]:
    return [{"lon": x, "lat": y}, {"lon": x + size, "lat": y}, {"lon": x + size, "lat": y + size}, {"lon": x, "lat": y + size}, {"lon": x, "lat": y}]


def _way(way_id: int, tags: dict[str, str], geometry: list[dict[str, float]], *, nodes: list[int] | None = None) -> dict:
    way = {"type": "way", "id": way_id, "tags": tags}
    if nodes is not None:
        way["nodes"] = nodes
    else:
        way["geometry"] = geometry
    return way


@pytest.fixture
def overpass() -> dict:
    return {
        "version": 0.6,
        "elements": [
            _way(1, {"indoor": "level", "level": "0", "name": "Ground floor"}, _square(0.1000, 0.1000, 0.0030)),
            _way(2, {"indoor": "corridor", "level": "0", "name": "Main corridor", "name:sq": "Korridori kryesor", "name:de": "Hauptkorridor"}, _square(0.1002, 0.1002, 0.0010)),
            _way(3, {"indoor": "room", "room": "security_check", "level": "0", "name": "Security"}, _square(0.1014, 0.1002)),
            _way(4, {"indoor": "room", "shop": "clothes", "level": "0", "name": "Fashion shop", "wheelchair": "yes"}, _square(0.1020, 0.1002)),
            _way(5, {"indoor": "wall", "level": "0;1"}, [{"lon": 0.1000, "lat": 0.1015}, {"lon": 0.1030, "lat": 0.1015}]),
            {"type": "node", "id": 100, "lon": 0.1025, "lat": 0.1010, "tags": {"aeroway": "gate", "ref": "A1", "level": "1"}},
            {"type": "node", "id": 101, "lon": 0.1005, "lat": 0.1012, "tags": {"amenity": "toilets", "level": "0", "wheelchair": "yes"}},
            {"type": "node", "id": 102, "lon": 0.1000, "lat": 0.1001, "tags": {"entrance": "main", "level": "0", "name": "Main entrance"}},
            _way(6, {"indoor": "room", "level": "0.5", "name": "Mezzanine"}, _square(0.1010, 0.1010)),
            _way(7, {"indoor": "yes", "level": "0"}, _square(0.1011, 0.1011)),
            _way(8, {"indoor": "room", "name": "No level"}, _square(0.1012, 0.1012)),
            # Node-referenced way (plain `out body;` answer) on level 1.
            {"type": "node", "id": 201, "lon": 0.1002, "lat": 0.1020},
            {"type": "node", "id": 202, "lon": 0.1008, "lat": 0.1020},
            {"type": "node", "id": 203, "lon": 0.1008, "lat": 0.1026},
            {"type": "node", "id": 204, "lon": 0.1002, "lat": 0.1026},
            _way(9, {"indoor": "area", "level": "1", "name": "Departures hall"}, [], nodes=[201, 202, 203, 204, 201]),
            # Multipolygon room with a hole, level 1.
            {
                "type": "relation", "id": 500, "tags": {"type": "multipolygon", "indoor": "room", "room": "lounge", "level": "1", "name": "Lounge"},
                "members": [
                    {"type": "way", "ref": 0, "role": "outer", "geometry": _square(0.1015, 0.1020, 0.0010)},
                    {"type": "way", "ref": 0, "role": "inner", "geometry": _square(0.1018, 0.1023, 0.0002)},
                ],
            },
        ],
    }


def test_parse_levels_handles_osm_notations():
    assert parse_levels("0") == ([0], None)
    assert parse_levels("-1") == ([-1], None)
    assert parse_levels("0;1") == ([0, 1], None)
    assert parse_levels("2-0") == ([0, 1, 2], None)
    assert parse_levels("1,3") == ([1, 3], None)
    assert parse_levels(None) == ([], None)
    levels, warning = parse_levels("0.5")
    assert levels == [] and "half levels" in warning


def test_kind_and_category_mapping():
    assert kind_for({"indoor": "corridor"}) == "corridor" and kind_for({"indoor": "area"}) == "corridor"
    assert kind_for({"indoor": "room", "room": "security_check"}) == "checkpoint_area"
    assert kind_for({"indoor": "level"}) == "building" and kind_for({"indoor": "wall"}) == "wall"
    assert kind_for({"aeroway": "terminal", "building": "yes"}) == "building"
    assert kind_for({"amenity": "toilets"}) is None
    assert facility_category({"amenity": "toilets"}) == "toilets"
    assert facility_category({"shop": "clothes"}) == "fashion" and facility_category({"shop": "books"}) == "shop"
    assert facility_category({"room": "prayer"}) == "prayer_room" and facility_category({"amenity": "bureau_de_change"}) == "currency_exchange"
    assert facility_category({"indoor": "room"}) is None


def test_convert_overpass_builds_importable_features(overpass):
    result = convert_overpass(overpass)
    features = result.collection["features"]
    assert result.collection["attribution"] == OSM_ATTRIBUTION and "OpenStreetMap contributors" in OSM_ATTRIBUTION
    kinds = sorted((f["properties"]["kind"], f["properties"]["floorId"]) for f in features)
    assert kinds == [
        ("building", "L0"), ("checkpoint_area", "L0"), ("corridor", "L0"), ("corridor", "L1"), ("room", "L0"), ("room", "L1"), ("wall", "L0"), ("wall", "L1"),
    ]
    corridor = next(f for f in features if f["properties"].get("name") == "Main corridor")
    assert corridor["properties"]["name:sq"] == "Korridori kryesor" and corridor["properties"]["name:de"] == "Hauptkorridor"
    shop = next(f for f in features if f["properties"].get("name") == "Fashion shop")
    assert shop["properties"]["category"] == "fashion" and shop["properties"]["wheelchair"] == "yes" and shop["properties"]["osmId"] == "way/4"
    lounge = next(f for f in features if f["properties"].get("name") == "Lounge")
    assert lounge["geometry"]["type"] == "Polygon" and len(lounge["geometry"]["coordinates"]) == 2  # outer ring + hole
    hall = next(f for f in features if f["properties"].get("name") == "Departures hall")
    assert hall["geometry"]["type"] == "Polygon" and hall["properties"]["floorId"] == "L1"
    walls = [f for f in features if f["properties"]["kind"] == "wall"]
    assert all(f["geometry"]["type"] == "LineString" for f in walls) and {f["properties"]["floorId"] for f in walls} == {"L0", "L1"}

    # Points are candidates for the editor, never placed automatically.
    by_kind = {c["properties"]["candidate"]: c for c in result.candidates}
    assert set(by_kind) == {"gate", "facility", "entrance"}
    assert by_kind["gate"]["properties"]["code"] == "A1" and by_kind["gate"]["properties"]["levels"] == [1]
    facilities = [c for c in result.candidates if c["properties"]["candidate"] == "facility"]
    assert sorted(c["properties"]["category"] for c in facilities) == ["fashion", "lounge", "toilets"]
    assert by_kind["entrance"]["properties"]["name"] == "Main entrance"

    warnings = "\n".join(result.warnings)
    assert "way/6: level '0.5'" in warnings and "way/8: room without a 'level'" in warnings
    assert not any("way/7" in w for w in result.warnings)  # indoor=yes without area is silently ignored

    summary = result.summary
    assert summary["features"] == 8 and summary["featuresByKind"]["wall"] == 2 and summary["featuresByLevel"] == {"L0": 5, "L1": 3}
    assert summary["candidates"] == {"gate": 1, "facility": 3, "entrance": 1} and summary["suggestedOsmIndoorCoverage"] == "partial"

    # The output goes straight through the existing importer and creates the floors it needs.
    package: dict = {"floors": [], "features": {"type": "FeatureCollection", "features": []}}
    imported = import_geojson(package, json.loads(json.dumps(result.collection)), floor_property="floorId", kind_property="kind")
    assert imported.imported == 8 and imported.skipped == 0 and imported.floors_created == ["L0", "L1"]
    assert {f["properties"]["kind"] for f in package["features"]["features"]} == {"building", "checkpoint_area", "corridor", "room", "wall"}
    assert next(f for f in package["features"]["features"] if f["properties"].get("name", {}).get("sq") == "Korridori kryesor")


def test_convert_rejects_non_overpass_input():
    with pytest.raises(ValueError):
        convert_overpass({"type": "FeatureCollection"})


def test_overpass_query_covers_indoor_tags_and_gates():
    query = overpass_query(41.41, 19.71, 41.42, 19.72)
    assert query.startswith("[out:json]") and 'nwr["indoor"](41.410000,19.710000,41.420000,19.720000);' in query
    assert '"aeroway"="gate"' in query and query.rstrip().endswith("out body geom;")


def test_connector_candidates_for_elevators_stairs_and_escalators():
    assert connector_type({"highway": "elevator"}) == ("elevator", None)
    assert connector_type({"highway": "steps"}) == ("stairs", None)
    assert connector_type({"highway": "steps", "conveying": "forward", "incline": "up"}) == ("escalator", "up")
    assert connector_type({"highway": "steps", "conveying": "backward", "incline": "up"}) == ("escalator", "down")
    assert connector_type({"highway": "steps", "conveying": "reversible"}) == ("escalator", None)
    assert connector_type({"indoor": "room", "room": "stairs"}) == ("stairs", None)
    assert connector_type({"amenity": "toilets"}) is None
    data = {"elements": [
        {"type": "node", "id": 1, "lon": 0.1, "lat": 0.1, "tags": {"highway": "elevator", "level": "0;1;2", "wheelchair": "yes"}},
        {"type": "way", "id": 2, "tags": {"highway": "steps", "level": "0;1", "conveying": "forward", "incline": "up"}, "geometry": [{"lon": 0.1, "lat": 0.1}, {"lon": 0.1001, "lat": 0.1}]},
        {"type": "node", "id": 3, "lon": 0.2, "lat": 0.2, "tags": {"highway": "elevator"}},
    ]}
    result = convert_overpass(data)
    connectors = {c["properties"]["osmId"]: c["properties"] for c in result.candidates if c["properties"]["candidate"] == "connector"}
    assert connectors["node/1"]["connectorType"] == "elevator" and connectors["node/1"]["levels"] == [0, 1, 2]
    assert connectors["way/2"]["connectorType"] == "escalator" and connectors["way/2"]["direction"] == "up" and connectors["way/2"]["levels"] == [0, 1]
    assert "levels" not in connectors["node/3"] and any("node/3" in w for w in result.warnings)
    assert result.summary["candidates"] == {"connector": 3}


def test_bbox_around_is_a_square_in_metres():
    south, west, north, east = bbox_around(41.4147, 19.7206, 1000)
    assert 0.0180 < north - south < 0.0182 and 0.0239 < east - west < 0.0241  # 2 km tall; wider in degrees at 41° N


def test_survey_runs_offline_with_an_injected_fetcher(overpass, tmp_path):
    import sys

    sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[1] / "scripts"))
    from survey_osm_indoor import run_survey

    airports = [
        {"iata": "AAA", "size": "small", "latitude": 0.1, "longitude": 0.1},
        {"iata": "BBB", "size": "hub", "latitude": 0.2, "longitude": 0.2},
        {"iata": "CCC", "size": "medium"},
    ]
    calls: list[str] = []

    def fetcher(query: str) -> dict:
        calls.append(query)
        if "0.173" in query:  # BBB's bounding box (0.2 ± 3000 m) → simulate an Overpass outage
            raise OSError("boom")
        return overpass

    waits: list[float] = []
    doc = run_survey(airports, fetcher, work_dir=tmp_path / "work", pause_s=5, sleep=waits.append)
    assert doc["schema"] == "aeronav.osm-indoor-coverage/1" and "OpenStreetMap contributors" in doc["attribution"]
    assert set(doc["airports"]) == {"AAA"} and set(doc["failures"]) == {"BBB", "CCC"}
    entry = doc["airports"]["AAA"]
    assert entry["radiusM"] == 800 and entry["features"] == 8 and entry["levels"] == ["L0", "L1"] and entry["gateCodes"] == ["A1"] and entry["suggestedOsmIndoorCoverage"] == "partial"
    assert waits == [5] and len(calls) == 2  # one pause between the two queries; CCC has no coordinates and is skipped
    assert (tmp_path / "work" / "AAA.geojson").exists() and (tmp_path / "work" / "AAA.candidates.geojson").exists() and (tmp_path / "work" / "AAA.overpass.json").exists()
    # a later run keeps earlier results and clears a failure once the airport succeeds
    doc2 = run_survey([airports[1]], lambda q: overpass, existing=doc)
    assert set(doc2["airports"]) == {"AAA", "BBB"} and set(doc2["failures"]) == {"CCC"}
