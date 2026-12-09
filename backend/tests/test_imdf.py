"""IMDF archives: conversion, import with floors and zones, graph generation and the admin upload.

Everything here uses the fictional sample archive (``app.gis.imdf_sample``) or synthetic archives – no real airport.
"""
from __future__ import annotations

import collections
import io
import json
import zipfile

import pytest

from app.gis.geojson_import import import_geojson
from app.gis.graph_from_corridors import GenerationOptions, generate_graph
from app.gis.imdf import MAX_MEMBERS, ImdfError, convert_bytes, gate_code, labels_text, occupant_facility, read_archive
from app.gis.imdf_sample import SAMPLE_FILE_NAME, build_sample, build_sample_archive, sample_manifest
from app.routing.engine import RouteOptions, find_route
from app.routing.graph import Graph
from app.routing.validation import validate_package
from app.schemas.map_package import MapPackage
from tests.test_graph_generation import base_package, lonlat, rect

API = "/api/v1"


def zip_bytes(files: dict[str, object]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, content in files.items():
            zf.writestr(name, content if isinstance(content, str | bytes) else json.dumps(content))
    return buffer.getvalue()


def sample_files(prefix: str = "") -> dict[str, object]:
    files: dict[str, object] = {f"{prefix}manifest.json": sample_manifest()}
    for feature_type, features in build_sample().items():
        files[f"{prefix}{feature_type}.geojson"] = {"type": "FeatureCollection", "features": features}
    return files


@pytest.fixture(scope="module")
def sample():
    return convert_bytes(build_sample_archive())


def candidates_of(conversion, kind: str) -> list[dict]:
    return [c["properties"] for c in conversion.candidates if c["properties"]["candidate"] == kind]


# ---- archive ------------------------------------------------------------------------------------------
def test_sample_archive_is_fictional_and_reproducible():
    data = build_sample_archive()
    assert data == build_sample_archive()
    assert SAMPLE_FILE_NAME.endswith(".zip") and "fictional" in SAMPLE_FILE_NAME
    archive = read_archive(data)
    assert archive.warnings == []
    assert "fictional" in archive.manifest["generated_by"] and archive.manifest["version"] == "1.0.0"
    venue = archive.features["venue"][0]["properties"]
    assert "fictional" in venue["name"]["en"] and venue["category"] == "airport.intl"
    # every feature declares its type, and ids are unique across the archive
    ids = [f["id"] for feats in archive.features.values() for f in feats]
    assert len(ids) == len(set(ids))
    assert all(f["feature_type"] == ftype for ftype, feats in archive.features.items() for f in feats)


@pytest.mark.parametrize(("files", "message"), [
    (None, "not a ZIP archive"),
    ({"level.geojson": "{not json"}, "not valid JSON"),
    ({"level.geojson": {"type": "Feature"}}, "not a GeoJSON FeatureCollection"),
    ({"manifest.json": {"version": "1.0.0", "language": "en"}, "unit.geojson": {"type": "FeatureCollection", "features": []}}, "no levels"),
    ({"a/level.geojson": {"type": "FeatureCollection", "features": []}, "b/level.geojson": {"type": "FeatureCollection", "features": []}}, "two level files"),
    ({f"extra{i}.txt": "x" for i in range(MAX_MEMBERS + 1)}, "files"),
])
def test_unreadable_archives_are_refused(files, message):
    with pytest.raises(ImdfError, match=message):
        read_archive(b"not a zip at all" if files is None else zip_bytes(files))


def test_archive_layout_tolerance():
    files = sample_files("export/")
    files.pop("export/manifest.json")
    files["export/README.txt"] = "about this export"
    files["__MACOSX/export/._level.geojson"] = "resource fork"
    archive = read_archive(zip_bytes(files))
    assert any("manifest.json is missing" in w for w in archive.warnings)
    assert any("README.txt: not an IMDF file" in w for w in archive.warnings)
    assert not any("__MACOSX" in w for w in archive.warnings)
    assert len(archive.features["level"]) == 3
    files = sample_files()
    files["manifest.json"] = {**sample_manifest(), "version": "2.0.0"}
    assert any("manifest version '2.0.0'" in w for w in read_archive(zip_bytes(files)).warnings)


# ---- helpers ------------------------------------------------------------------------------------------
def test_labels_gate_codes_and_occupant_categories():
    assert labels_text({"en": "Departures", "sq": "Nisjet", "fr": "Départs"}) == {"en": "Departures", "sq": "Nisjet"}
    assert labels_text({"de-DE": "Ausgang", "en-US": "Exit"}) == {"en": "Exit", "de": "Ausgang"}
    assert labels_text({"fr": "Sortie", "it": "Uscita"}, "it") == {"en": "Uscita"}
    assert labels_text({"en": "  "}) is None and labels_text(None) is None
    assert gate_code({"en": "Gate A12"}, None, "en") == "A12"
    assert gate_code({"de": "Flugsteig B7"}, None, "de") == "B7"
    assert gate_code({"en": "Departure lounge"}, {"en": "S4"}, "en") == "S4"
    assert gate_code({"en": "Departure lounge"}, None, "en") is None
    assert occupant_facility("coffee") == "cafe"
    assert occupant_facility("italian") == "restaurant" and occupant_facility("italian.pizza") == "restaurant"
    assert occupant_facility("lawyer") is None and occupant_facility(None) is None


# ---- conversion ---------------------------------------------------------------------------------------
def test_sample_conversion_summary(sample):
    summary = sample.summary
    assert summary["venue"]["name"]["en"].endswith("(fictional)") and summary["venue"]["category"] == "airport.intl"
    assert [(f["floorId"], f["name"]["en"], f["name"]["sq"], f["name"]["de"]) for f in summary["floors"]] == [
        ("L-1", "Rail station", "Stacioni i trenit", "Bahnhof"),
        ("L0", "Arrivals and check-in", "Mbërritjet dhe check-in", "Ankunft und Check-in"),
        ("L1", "Departures", "Nisjet", "Abflug"),
    ]
    assert [f["id"] for f in sample.collection["floors"]] == ["L-1", "L0", "L1"]
    assert summary["featuresByKind"] == {"building": 3, "checkpoint_area": 2, "corridor": 14, "restricted": 5, "room": 13, "void": 2, "wall": 2}
    assert summary["zones"] == {"airside": 2, "landside": 2}
    assert summary["candidates"] == {"connector": 4, "door": 14, "entrance": 1, "facility": 12, "gate": 4}
    assert set(summary["review"]) == {"one_way_passages", "connectors_inferred", "international_zones", "customs_not_in_imdf", "gate_status_unknown"}
    assert summary["skipped"]["occupant"] == {"lawyer": 1}
    assert summary["skipped"]["amenity"] == {"arrivalgate": 1, "wifi": 1}
    assert summary["skipped"]["opening"] == {"access-controlled": 1, "emergencyexit": 1}
    assert any(w.startswith("not converted – occupant: lawyer (1)") for w in sample.warnings)
    checkpoints = sorted((f["properties"]["category"], f["properties"]["floorId"]) for f in sample.collection["features"] if f["properties"]["kind"] == "checkpoint_area")
    assert checkpoints == [("passport", "L1"), ("security", "L0")]
    walls = [f for f in sample.collection["features"] if f["properties"]["kind"] == "wall"]
    assert {f["properties"].get("imdfCategory") for f in walls} == {"column", "wall"}


def test_sample_candidates(sample):
    gates = {p["code"]: p["levels"] for p in candidates_of(sample, "gate")}
    assert gates == {"S1": [1], "S2": [1], "S3": [1], "S4": [1]}
    connectors = sorted((p["connectorType"], tuple(p["levels"]), p.get("direction")) for p in candidates_of(sample, "connector"))
    assert connectors == [("elevator", (-1, 0), None), ("elevator", (0, 1), None), ("escalator", (0, 1), "up"), ("stairs", (0, 1), None)]
    facilities = collections.Counter(p["category"] for p in candidates_of(sample, "facility"))
    assert facilities == {"shop": 2, "baggage_claim": 1, "train": 1, "self_check_in": 1, "information": 1, "atm": 1, "toilets": 1, "lounge": 1, "charging": 1, "check_in": 1, "cafe": 1}
    train = next(p for p in candidates_of(sample, "facility") if p["category"] == "train")
    assert train["levels"] == [-1] and train["name:sq"] == "Trenat (linjë fiktive)" and train["name:de"] == "Züge (fiktive Linie)"
    books = next(p for p in candidates_of(sample, "facility") if p.get("name") == "Fictional Books")
    assert books["opening_hours"] == "Mo-Su 06:00-22:00"
    toilets = next(p for p in candidates_of(sample, "facility") if p["category"] == "toilets")
    assert toilets["wheelchair"] == "yes"
    entrance = candidates_of(sample, "entrance")[0]
    assert entrance["name"] == "Main entrance" and entrance["name:de"] == "Haupteingang" and entrance["levels"] == [0]
    assert all(p.get("imdfId") for p in (c["properties"] for c in sample.candidates))


# ---- import, generation, routing ----------------------------------------------------------------------
def test_sample_imports_and_routes_through_security(sample):
    pkg = base_package([], floors=("L0",))
    result = import_geojson(pkg, sample.collection)
    assert result.floors_created == ["L-1", "L1"] and result.zones_imported == 4 and result.skipped == 0
    names = {f["id"]: f["name"] for f in pkg["floors"]}
    assert names["L-1"]["sq"] == "Stacioni i trenit" and names["L0"] == {"en": "L0"}  # an existing floor keeps its name
    assert pkg["terminals"][0]["floorIds"] == ["L-1", "L0", "L1"]
    landside = next(z for z in pkg["zones"] if z["zone"] == "landside")
    assert landside["name"] == {"en": "Public area", "sq": "Zona publike", "de": "Öffentlicher Bereich"} and landside["id"].startswith("zone_")

    report = generate_graph(pkg, GenerationOptions(), {"type": "FeatureCollection", "features": sample.candidates})
    assert report.unattached == [] and report.checkpoints_created == 1
    assert report.attached["gate"] == 4 and report.attached["facility"] == 12 and report.attached["entrance"] == 1
    assert all(f["components"] == 1 for f in report.floors.values()), report.floors
    model = MapPackage.model_validate(pkg)
    validation = validate_package(model, approved_source_refs={"src_test"})
    assert validation.errors == [], [i.to_dict() for i in validation.errors]
    assert [c["type"] for c in pkg["checkpoints"]] == ["security"]
    graph = Graph.from_package(model)
    entrance = next(n for n in pkg["nodes"] if n["type"] == "entrance")
    for gate in pkg["gates"]:
        route = find_route(graph, entrance["id"], gate["nodeId"], RouteOptions())
        assert route is not None, gate["code"]
        assert route.checkpoint_ids == [pkg["checkpoints"][0]["id"]] and route.zones == ["landside", "airside"] and route.floor_ids == ["L0", "L1"]
    # step-free: the airside lift instead of the escalator and the stairs
    step_free = find_route(graph, entrance["id"], pkg["gates"][0]["nodeId"], RouteOptions(wheelchair=True))
    assert step_free is not None
    vertical = {e["id"]: e["type"] for e in pkg["edges"] if e["type"] in ("elevator", "escalator", "stairs")}
    assert {vertical[e] for e in step_free.edge_ids if e in vertical} == {"elevator"}


def test_floors_and_zones_members_map_to_existing_levels():
    pkg = base_package([], floors=("G",))
    pkg["floors"].append({"id": "B1", "level": -1, "code": "B1", "shortLabel": "-1", "name": {"en": "Basement"}, "ordinal": -1})
    pkg["zones"] = [{"id": "z_old", "floorId": "G", "terminalId": None, "zone": "landside", "name": {"en": "Old"}, "geometry": rect(0, 0, 10, 10)}]
    collection = {
        "type": "FeatureCollection",
        "floors": [
            {"id": "L-1", "level": -1, "name": {"en": "Rail station"}},
            {"id": "L0", "level": 0},
            {"id": "L2", "level": 2, "code": "G2", "shortLabel": "2", "name": {"en": "Gallery", "de": "Galerie"}},
            {"level": "upstairs"},
        ],
        "zones": [
            {"floorId": "L0", "zone": "airside", "geometry": rect(0, 0, 20, 20)},
            {"floorId": "L2", "zone": "airside_international", "geometry": {"type": "Polygon", "coordinates": [[lonlat(0, 0), lonlat(10, 10), lonlat(10, 0), lonlat(0, 10), lonlat(0, 0)]]}},
            {"floorId": "L0", "zone": "duty_free", "geometry": rect(0, 0, 5, 5)},
            {"floorId": "L0", "zone": "landside", "geometry": {"type": "Point", "coordinates": lonlat(1, 1)}},
        ],
        "features": [
            {"type": "Feature", "properties": {"kind": "corridor", "floorId": "L-1"}, "geometry": rect(0, 0, 10, 4)},
            {"type": "Feature", "properties": {"kind": "corridor", "floorId": "L0"}, "geometry": rect(0, 0, 10, 4)},
            {"type": "Feature", "properties": {"kind": "corridor", "floorId": "L2"}, "geometry": rect(0, 0, 10, 4)},
        ],
    }
    result = import_geojson(pkg, collection, mode="replace")
    assert result.imported == 3 and result.floors_created == ["L2"] and result.zones_imported == 2
    assert sorted(f["properties"]["floorId"] for f in pkg["features"]["features"]) == ["B1", "G", "L2"]
    gallery = next(f for f in pkg["floors"] if f["id"] == "L2")
    assert gallery["name"] == {"en": "Gallery", "de": "Galerie"} and gallery["code"] == "G2" and gallery["level"] == 2
    assert [f["id"] for f in pkg["floors"]] == ["B1", "G", "L2"]
    assert {z["id"] for z in pkg["zones"]}.isdisjoint({"z_old"})  # replace mode replaced the old zones
    international = next(z for z in pkg["zones"] if z["zone"] == "airside_international")
    assert international["floorId"] == "L2" and international["geometry"]["type"] in ("Polygon", "MultiPolygon")  # the bow-tie was repaired
    assert international["name"]["de"] == "Internationaler Bereich"
    assert any("no integer level" in w for w in result.warnings)
    assert any("unknown zone 'duty_free'" in w for w in result.warnings)
    assert any("a zone needs a polygon" in w for w in result.warnings)
    assert any("replace mode removed existing zones" in w for w in result.warnings)
    MapPackage.model_validate(pkg)


# ---- admin API ----------------------------------------------------------------------------------------
@pytest.fixture(scope="module")
def imdf_airport(client, admin_headers) -> str:
    created = client.post(f"{API}/admin/airports", headers=admin_headers, json={
        "iata": "XIF", "name": "AeroNav IMDF Test Field (fictional)", "city": "Testville", "country": "Fictional", "countryCode": "XX",
        "latitude": 0.0, "longitude": 0.009, "timezone": "UTC", "fictional": True, "operatingStatus": "fictional", "mappingStatus": "mapping_in_progress",
    })
    assert created.status_code == 201, created.text
    source = client.post(f"{API}/admin/sources", headers=admin_headers, json={
        "ref": "src_imdf_sample", "airportId": "XIF", "name": "AeroNav IMDF sample (fictional)", "licenseId": "CC0-1.0", "acquiredAt": "2026-12-09",
    })
    assert source.status_code == 201, source.text
    return "XIF"


def upload(client, headers, data: bytes, name: str = SAMPLE_FILE_NAME, **form):
    files = {"file": (name, io.BytesIO(data), "application/zip")}
    return client.post(f"{API}/admin/maps/import", headers=headers, files=files, data={"airportId": "XIF", "sourceId": "src_imdf_sample", **form})


def test_imdf_upload_dry_run_import_and_candidates(client, admin_headers, imdf_airport):
    archive = build_sample_archive()
    preview = upload(client, admin_headers, archive, dryRun="true")
    assert preview.status_code == 200, preview.text
    body = preview.json()
    assert body["dryRun"] is True and body["format"] == "imdf" and body["sourceApproved"] is False
    assert body["featuresImported"] == 41 and body["zonesImported"] == 4 and body["floorsCreated"] == ["L-1", "L0", "L1"]
    assert body["candidateCounts"] == {"connector": 4, "door": 14, "entrance": 1, "facility": 12, "gate": 4}
    assert body["imdf"]["floors"][2]["name"]["de"] == "Abflug" and "customs_not_in_imdf" in body["imdf"]["review"]
    assert client.get(f"{API}/admin/maps/imports", headers=admin_headers, params={"airportId": "XIF"}).json() == []

    blocked = upload(client, admin_headers, archive)
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "licenceBlocked"
    assert client.put(f"{API}/admin/sources/src_imdf_sample", headers=admin_headers, json={"approvalStatus": "approved"}).status_code == 200

    imported = upload(client, admin_headers, archive)
    assert imported.status_code == 200, imported.text
    body = imported.json()
    assert body["format"] == "imdf" and body["featuresImported"] == 41 and body["zonesImported"] == 4
    assert len(body["candidates"]["features"]) == 35 and body["imdf"]["venue"]["category"] == "airport.intl"
    assert any("not converted – occupant: lawyer (1)" in w for w in body["warnings"])
    draft = client.get(f"{API}/admin/airports/XIF/draft", headers=admin_headers).json()
    assert [f["id"] for f in draft["floors"]] == ["L-1", "L0", "L1"] and len(draft["zones"]) == 4
    assert {s["id"] for s in draft["version"]["sources"]} == {"src_imdf_sample"}
    stored = client.get(f"{API}/admin/maps/imports/{body['importId']}/candidates", headers=admin_headers)
    assert stored.status_code == 200 and stored.json() == body["candidates"]
    assert client.get(f"{API}/admin/maps/imports/not-a-uuid/candidates", headers=admin_headers).status_code == 404
    history = client.get(f"{API}/admin/maps/imports", headers=admin_headers, params={"airportId": "XIF"}).json()
    assert len(history) == 1 and history[0]["format"] == "imdf" and history[0]["zonesImported"] == 4 and history[0]["candidateCounts"]["gate"] == 4
    assert history[0]["imdf"]["floors"][0]["floorId"] == "L-1" and "candidates" not in history[0]
    audit = client.get(f"{API}/admin/audit", headers=admin_headers, params={"action": "map.import"}).json()
    assert audit[0]["details"]["format"] == "imdf" and audit[0]["details"]["candidates"] == 35

    generated = client.post(f"{API}/admin/maps/generate-graph", headers=admin_headers, json={"airportId": "XIF", "candidates": body["candidates"], "sourceRef": "src_imdf_sample"})
    assert generated.status_code == 200, generated.text
    report = generated.json()["report"]
    assert report["unattached"] == [] and report["checkpointsCreated"] == 1
    terminal = generated.json()["draft"]["terminals"][0]
    assert terminal["floorIds"] == ["L-1", "L0", "L1"] and terminal["bounds"][0][0] < terminal["bounds"][1][0]  # the generated terminal gets an outline
    validation = client.post(f"{API}/admin/maps/validate", headers=admin_headers, json={"airportId": "XIF"}).json()
    assert validation["errors"] == [] and validation["licenceBlocked"] is False
    # nothing is published: the converted map stays a draft until it has been reviewed
    assert client.get(f"{API}/airports/XIF/map").status_code == 404


def test_imdf_upload_errors(client, admin_headers, imdf_airport):
    broken = upload(client, admin_headers, b"PK\x03\x04 truncated archive")
    assert broken.status_code == 422 and broken.json()["error"]["code"] == "invalidRequest" and "IMDF" in broken.json()["error"]["message"]
    no_levels = upload(client, admin_headers, zip_bytes({"manifest.json": sample_manifest()}), name="empty.zip")
    assert no_levels.status_code == 422 and "no levels" in no_levels.json()["error"]["message"]
    as_geojson = upload(client, admin_headers, build_sample_archive(), format="geojson")
    assert as_geojson.status_code == 422 and as_geojson.json()["error"]["code"] == "invalidGeometry"
    bad_format = upload(client, admin_headers, build_sample_archive(), format="dxf")
    assert bad_format.status_code == 422 and bad_format.json()["error"]["code"] == "invalidRequest"


def test_committed_fixtures_match_the_converter():
    """The dashboard tests use the sample archive and its conversion; regenerate them with scripts/imdf_import.py when the converter changes."""
    from app.config import REPO_DIR

    fixtures = REPO_DIR / "frontend" / "e2e" / "fixtures"
    archive = build_sample_archive()
    assert (fixtures / SAMPLE_FILE_NAME).read_bytes() == archive, "run: python backend/scripts/imdf_import.py --write-sample frontend/e2e/fixtures/aeronav-imdf-sample-fictional.zip"
    conversion = convert_bytes(archive)
    stem = SAMPLE_FILE_NAME.removesuffix(".zip")
    assert json.loads((fixtures / f"{stem}.geojson").read_text(encoding="utf-8")) == json.loads(json.dumps(conversion.collection)), "run: python backend/scripts/imdf_import.py --input <zip> --out <geojson>"
    assert json.loads((fixtures / f"{stem}.candidates.geojson").read_text(encoding="utf-8"))["features"] == json.loads(json.dumps(conversion.candidates))
