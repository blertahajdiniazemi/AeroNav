"""Test configuration: a dedicated PostGIS database (aeronav_test) that is migrated with Alembic and seeded."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

TEST_DB_URL = os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://aeronav:aeronav@localhost:5432/aeronav_test")
os.environ["DATABASE_URL"] = TEST_DB_URL
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["JWT_SECRET"] = "test-secret-not-for-production-0123456789"
os.environ["FLIGHT_PROVIDER"] = "simulated"
os.environ["ENVIRONMENT"] = "test"
os.environ["LOG_LEVEL"] = "WARNING"
os.environ.pop("AERODATABOX_API_KEY", None)
os.environ.pop("REDIS_URL", None)

import pytest  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402

ADMIN_EMAIL = "admin@aeronav.local"
ADMIN_PASSWORD = "AeroNav-Demo-2026"


def _ensure_database() -> None:
    url = make_url(TEST_DB_URL)
    engine = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with engine.connect() as conn:
        exists = conn.execute(text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": url.database}).scalar()
        if not exists:
            conn.execute(text(f'CREATE DATABASE "{url.database}"'))
    engine.dispose()


def _reset_schema() -> None:
    engine = create_engine(TEST_DB_URL, isolation_level="AUTOCOMMIT")
    with engine.connect() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
    engine.dispose()


@pytest.fixture(scope="session", autouse=True)
def database() -> None:
    _ensure_database()
    _reset_schema()
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(cfg, "head")

    from app.config import reset_settings_cache
    from app.db import get_sessionmaker, reset_engine_cache
    from app.seed import seed

    reset_settings_cache()
    reset_engine_cache()
    db = get_sessionmaker()()
    try:
        seed(db)
    finally:
        db.close()


@pytest.fixture(scope="session")
def client(database):
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
def admin_headers(client) -> dict[str, str]:
    response = client.post("/api/v1/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['accessToken']}"}


@pytest.fixture(scope="session")
def passenger_headers(client) -> dict[str, str]:
    response = client.post("/api/v1/auth/register", json={"email": "passenger@example.test", "password": "passenger-pass-123", "preferredLocale": "sq"})
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['accessToken']}"}


@pytest.fixture(scope="session")
def demo_package_json() -> dict:
    return json.loads((REPO_DIR / "data" / "demo" / "aeronav-demo.map-package.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def demo_package(demo_package_json):
    from app.schemas.map_package import MapPackage

    return MapPackage.model_validate(demo_package_json)


@pytest.fixture(scope="session")
def demo_graph(demo_package):
    from app.routing.graph import Graph

    return Graph.from_package(demo_package)


@pytest.fixture(scope="session")
def routing_fixtures() -> dict:
    return json.loads((REPO_DIR / "data" / "demo" / "routing-fixtures.json").read_text(encoding="utf-8"))


def tiny_package(airport_record: dict, source_ref: dict) -> dict:
    """A minimal valid package: entrance -(door)- corridor -(one-way)-> gate T1, one floor, one building polygon."""
    base = {"floorId": "L0", "terminalId": "T", "zone": "landside", "accessible": True, "name": None, "refId": None}
    nodes = [
        {**base, "id": "n_T_entrance", "type": "entrance", "coordinates": [0.1000, 0.1000], "name": {"en": "Main entrance", "sq": "Hyrja kryesore", "de": "Haupteingang"}},
        {**base, "id": "n_T_corridor", "type": "corridor", "coordinates": [0.1003, 0.1000]},
        {**base, "id": "n_gate_T1", "type": "gate", "coordinates": [0.1006, 0.1000], "refId": "gate_T1"},
    ]
    edge_base = {"durationS": None, "accessible": True, "status": "open", "floorIds": ["L0"], "checkpointId": None, "zoneTransition": False}
    edges = [
        {**edge_base, "id": "e_n_T_entrance__n_T_corridor", "from": "n_T_entrance", "to": "n_T_corridor", "type": "door", "distanceM": 33.4, "direction": "both"},
        {**edge_base, "id": "e_n_T_corridor__n_gate_T1", "from": "n_T_corridor", "to": "n_gate_T1", "type": "corridor", "distanceM": 33.4, "direction": "oneway"},
    ]
    return {
        "schema": "aeronav.map-package/1",
        "airport": airport_record,
        "version": {"id": "tst-0.1.0", "version": "0.1.0", "status": "draft", "publishedAt": None, "changelog": None, "attribution": ["Fictional test dataset"], "sources": [source_ref]},
        "coordinateSystem": {"crs": "EPSG:4326", "note": "fictional"},
        "terminals": [{"id": "T", "code": "T", "name": {"en": "Terminal T", "sq": "Terminali T", "de": "Terminal T"}, "floorIds": ["L0"]}],
        "floors": [{"id": "L0", "level": 0, "code": "L0", "shortLabel": "0", "name": {"en": "Ground floor", "sq": "Kati përdhes", "de": "Erdgeschoss"}, "ordinal": 0}],
        "zones": [],
        "features": {"type": "FeatureCollection", "features": [
            {"type": "Feature", "properties": {"kind": "building", "floorId": "L0", "terminalId": "T"}, "geometry": {"type": "Polygon", "coordinates": [[[0.0998, 0.0998], [0.1008, 0.0998], [0.1008, 0.1002], [0.0998, 0.1002], [0.0998, 0.0998]]]}},
        ]},
        "gates": [{"id": "gate_T1", "code": "T1", "terminalId": "T", "floorId": "L0", "zone": "landside", "coordinates": [0.1006, 0.1000], "nodeId": "n_gate_T1", "status": "open"}],
        "facilities": [],
        "checkpoints": [],
        "nodes": nodes,
        "edges": edges,
        "routingDefaults": {"walkingSpeedMps": 1.25, "checkpointPenaltyM": 300, "movingWalkwayFactor": 1.6, "floorChangeNominalM": 4.0},
    }


@pytest.fixture(scope="session")
def test_airport(client, admin_headers) -> dict:
    """Runs the full admin flow for a fictional test airport TST and records every response for the assertions."""
    api = "/api/v1"
    steps: dict[str, object] = {}
    created = client.post(f"{api}/admin/airports", headers=admin_headers, json={
        "iata": "TST", "name": "AeroNav Test Field", "city": "Testville", "country": "Fictional", "countryCode": "XX",
        "latitude": 0.1, "longitude": 0.1, "timezone": "UTC", "fictional": True, "operatingStatus": "fictional", "mappingStatus": "mapping_in_progress",
        "notice": {"en": "Fictional test airport.", "sq": "Aeroport fiktiv testues.", "de": "Fiktiver Testflughafen."},
    })
    steps["create"] = (created.status_code, created.json())
    source = client.post(f"{api}/admin/sources", headers=admin_headers, json={
        "ref": "src_test", "airportId": "TST", "name": "Fictional test dataset", "licenseId": "CC0-1.0", "acquiredAt": "2026-12-07", "verifiedAt": "2026-12-07",
        "coverage": "entire fictional test field", "completeness": 100,
    })
    steps["source"] = (source.status_code, source.json())
    source_ref = {
        "id": "src_test", "name": "Fictional test dataset", "url": None, "license": "CC0-1.0", "commercialUse": True, "redistribution": True,
        "modification": True, "attributionRequired": False, "acquiredAt": "2026-12-07", "verifiedAt": "2026-12-07", "coverage": "entire fictional test field",
    }
    airport_record = created.json() if created.status_code == 201 else client.get(f"{api}/admin/airports/TST", headers=admin_headers).json()
    draft = client.put(f"{api}/admin/airports/TST/draft", headers=admin_headers, json=tiny_package(airport_record, source_ref))
    steps["draft"] = (draft.status_code, draft.json())
    validate = client.post(f"{api}/admin/maps/validate", headers=admin_headers, json={"airportId": "TST"})
    steps["validate_before_approval"] = (validate.status_code, validate.json())
    publish_blocked = client.post(f"{api}/admin/maps/publish", headers=admin_headers, json={"airportId": "TST", "version": "1.0.0", "changelog": "first"})
    steps["publish_blocked"] = (publish_blocked.status_code, publish_blocked.json())
    steps["map_before_approval"] = client.get(f"{api}/airports/TST/map").status_code
    steps["route_before_approval"] = client.post(f"{api}/navigation/route", json={"iata": "TST", "from": {"nodeId": "n_T_entrance"}, "to": {"gateCode": "T1"}}).status_code
    approve = client.put(f"{api}/admin/sources/src_test", headers=admin_headers, json={"approvalStatus": "approved"})
    steps["approve"] = (approve.status_code, approve.json())
    validate_after = client.post(f"{api}/admin/maps/validate", headers=admin_headers, json={"airportId": "TST"})
    steps["validate_after_approval"] = (validate_after.status_code, validate_after.json())
    published = client.post(f"{api}/admin/maps/publish", headers=admin_headers, json={"airportId": "TST", "version": "1.0.0", "changelog": "first"})
    steps["publish"] = (published.status_code, published.json())
    return steps
