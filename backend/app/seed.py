"""Idempotent database seed: `python -m app.seed`.

Creates roles, the admin account (ADMIN_EMAIL / ADMIN_PASSWORD), facility categories, the licence catalogue,
the fictional demo airport (published as version 1.0.0 through the normal validate → licence check → publish
path), the airport registry from data/airports/airports.json (basic information only, no map packages) and one
research row per airport with every unknown value left NULL.
"""
from __future__ import annotations

import json
import logging
import sys
from datetime import UTC, date, datetime
from pathlib import Path

from geoalchemy2.shape import from_shape
from shapely.geometry import Point
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.core.rbac import ROLE_LEVELS, ROLE_NAMES
from app.core.security import hash_password
from app.db import get_sessionmaker
from app.models import Airport, AirportResearch, DataLicense, MapSource, MapVersion, Role, User, UserPreference
from app.models.base import LICENSING_STATUSES, MAPPING_STATUSES, OPERATING_STATUSES
from app.schemas.map_package import MapPackage
from app.services.packages import ensure_facility_categories
from app.services.research_sources import load_map_sources
from app.services.research_survey import load_osm_coverage_survey
from app.services.versions import get_draft, publish_draft, validate_version

log = logging.getLogger("aeronav.seed")

LICENSES = [
    {"id": "CC0-1.0", "name": "Creative Commons Zero v1.0 Universal (public domain dedication)", "url": "https://creativecommons.org/publicdomain/zero/1.0/", "commercial_use": True, "redistribution": True, "modification": True, "attribution_required": False, "share_alike": False},
    {"id": "ODbL-1.0", "name": "Open Data Commons Open Database License v1.0 (OpenStreetMap)", "url": "https://opendatacommons.org/licenses/odbl/1-0/", "commercial_use": True, "redistribution": True, "modification": True, "attribution_required": True, "share_alike": True, "notes": "Attribution '© OpenStreetMap contributors' is mandatory; derived databases must be shared under ODbL."},
    {"id": "CC-BY-4.0", "name": "Creative Commons Attribution 4.0", "url": "https://creativecommons.org/licenses/by/4.0/", "commercial_use": True, "redistribution": True, "modification": True, "attribution_required": True, "share_alike": False},
    {"id": "CC-BY-SA-4.0", "name": "Creative Commons Attribution-ShareAlike 4.0", "url": "https://creativecommons.org/licenses/by-sa/4.0/", "commercial_use": True, "redistribution": True, "modification": True, "attribution_required": True, "share_alike": True},
    {"id": "first-party", "name": "First-party data with written permission (airport partner or AeroNav)", "url": None, "commercial_use": True, "redistribution": True, "modification": True, "attribution_required": False, "share_alike": False, "notes": "Requires a signed agreement reference on the source record."},
    {"id": "proprietary-restricted", "name": "Proprietary — redistribution not permitted", "url": None, "commercial_use": False, "redistribution": False, "modification": False, "attribution_required": True, "share_alike": False, "notes": "Must never be published; kept only to document that a dataset exists but cannot be used."},
]


def _date(value) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def seed_roles(db: Session) -> dict[str, Role]:
    roles = {r.code: r for r in db.scalars(select(Role)).all()}
    for code, level in ROLE_LEVELS.items():
        if code not in roles:
            roles[code] = Role(code=code, name=ROLE_NAMES[code], level=level)
            db.add(roles[code])
    db.flush()
    return roles


def seed_admin(db: Session, roles: dict[str, Role]) -> User:
    settings = get_settings()
    email = settings.admin_email.lower()
    admin = db.scalars(select(User).where(User.email == email)).first()
    if admin is None:
        admin = User(email=email, password_hash=hash_password(settings.admin_password), role=roles["super_admin"], preferred_locale="en")
        admin.preferences = UserPreference(preferred_locale="en")
        db.add(admin)
        db.flush()
        log.info("created admin account %s", email)
    return admin


def seed_licenses(db: Session) -> None:
    existing = set(db.scalars(select(DataLicense.id)).all())
    for lic in LICENSES:
        if lic["id"] not in existing:
            db.add(DataLicense(**lic))
    db.flush()


def _airport_from_record(rec: dict, *, fictional: bool) -> Airport | None:
    iata = (rec.get("iata") or "").strip().upper()
    name = rec.get("name")
    country_code = (rec.get("countryCode") or "").strip().upper()
    if len(iata) != 3 or not name or len(country_code) != 2:
        log.warning("skipping registry record without iata/name/countryCode: %r", rec.get("iata"))
        return None
    coordinates = rec.get("coordinates")
    latitude = rec.get("latitude") if rec.get("latitude") is not None else (coordinates[1] if coordinates else None)
    longitude = rec.get("longitude") if rec.get("longitude") is not None else (coordinates[0] if coordinates else None)
    licensing = rec.get("licensing") or {}
    licensing_status = rec.get("licensingStatus") or licensing.get("status")
    verification = rec.get("verification")
    airport = Airport(
        id=rec.get("id") or iata.lower(),
        iata=iata,
        alternate_iata=[str(x).upper() for x in (rec.get("alternateIata") or []) if x],
        icao=(rec.get("icao") or None),
        name=name,
        local_name=rec.get("localName") or None,
        city=rec.get("city") or "",
        country=rec.get("country") or "",
        country_code=country_code,
        latitude=latitude,
        longitude=longitude,
        location=from_shape(Point(longitude, latitude), srid=4326) if latitude is not None and longitude is not None else None,
        timezone=rec.get("timezone") or "UTC",
        website=rec.get("website") or None,
        operator=rec.get("operator") or None,
        terminals=[t for t in (rec.get("terminals") or []) if isinstance(t, str)],
        terminals_note=rec.get("terminalsNote") or None,
        mapping_status=rec.get("mappingStatus") if rec.get("mappingStatus") in MAPPING_STATUSES else "basic_information",
        navigation_available=False,
        fictional=bool(rec.get("fictional")) or fictional,
        operating_status=rec.get("operatingStatus") if rec.get("operatingStatus") in OPERATING_STATUSES else ("fictional" if fictional else "unverified"),
        size=rec.get("size") if rec.get("size") in ("small", "medium", "large", "hub") else None,
        annual_passengers=rec.get("annualPassengers") or None,
        last_verified_at=_date(rec.get("lastVerifiedAt") or (verification or {}).get("verifiedAt")),
        verification=verification or None,
        sources=rec.get("sources") if isinstance(rec.get("sources"), list) else [],
        licensing_status=licensing_status if licensing_status in LICENSING_STATUSES else "not_applicable",
        licensing_summary=rec.get("licensingSummary") or licensing.get("summary"),
        notice=rec.get("notice") or None,
    )
    return airport


def seed_demo_airport(db: Session, data_dir: Path, admin: User) -> Airport | None:
    path = data_dir / "demo" / "aeronav-demo.map-package.json"
    if not path.exists():
        log.warning("demo package not found at %s; skipping demo airport", path)
        return None
    raw = json.loads(path.read_text(encoding="utf-8"))
    pkg = MapPackage.model_validate(raw)
    record = raw["airport"]
    airport = db.get(Airport, record["id"]) or db.scalars(select(Airport).where(Airport.iata == record["iata"].upper())).first()
    if airport is None:
        airport = _airport_from_record(record, fictional=True)
        if airport is None:
            return None
        airport.sources = []
        db.add(airport)
        db.flush()
        log.info("created demo airport %s", airport.iata)
    for source in pkg.version.sources:
        if db.scalars(select(MapSource).where(MapSource.ref == source.id)).first() is None:
            db.add(MapSource(
                ref=source.id, airport_id=airport.id, name=source.name, url=source.url,
                license_id=source.license if db.get(DataLicense, source.license) else None, license_text=source.license,
                commercial_use=source.commercial_use, redistribution=source.redistribution, modification=source.modification,
                attribution_required=source.attribution_required, attribution_text=source.attribution_text,
                acquired_at=_date(source.acquired_at), verified_at=_date(source.verified_at), coverage=source.coverage,
                completeness=100, accuracy="fictional dataset, exact by construction", approval_status="approved",
                approved_by=admin.id, approved_at=datetime.now(UTC), notes=source.notes,
            ))
    db.flush()
    if airport.published_version_id is None:
        draft = get_draft(db, airport)
        if draft is None:
            package = dict(raw)
            package["version"] = {**raw["version"], "status": "draft", "publishedAt": None}
            draft = MapVersion(airport_id=airport.id, version=pkg.version.version, status="draft", package=package, created_by=admin.id)
            db.add(draft)
            db.flush()
        if db.get(AirportResearch, airport.id) is None:
            db.add(AirportResearch(airport_id=airport.id))
            db.flush()
        publish_draft(db, airport, version=pkg.version.version, changelog=pkg.version.changelog or "Initial fictional demonstration dataset.", user_id=admin.id, request_id="seed")
        log.info("published demo airport %s version %s", airport.iata, pkg.version.version)
    research = db.get(AirportResearch, airport.id)
    if research is not None and research.notes is None:
        published = db.get(MapVersion, airport.published_version_id)
        report = published.validation_report or validate_version(db, airport, published)
        research.public_map_available = True
        research.osm_indoor_coverage = "none"
        research.mapped_gates = len(pkg.gates)
        research.mapped_facilities = len(pkg.facilities)
        research.floor_plans_available = True
        research.licensing_status = "cleared"
        research.routing_readiness = "validated" if report.get("passed") else "preliminary"
        research.data_freshness = _date(pkg.airport.last_verified_at) or datetime.now(UTC).date()
        research.estimated_effort = "low"
        research.publication_status = "published"
        research.readiness_score = report.get("readinessScore", {}).get("total")
        research.notes = "Fictional demonstration airport generated by data/demo/build_demo_airport.py. Not a real airport."
    return airport


def seed_registry(db: Session, data_dir: Path) -> int:
    path = data_dir / "airports" / "airports.json"
    if not path.exists():
        log.warning("airport registry not found at %s; only the demo airport is seeded", path)
        return 0
    data = json.loads(path.read_text(encoding="utf-8"))
    records = data.get("airports", data) if isinstance(data, dict) else data
    existing = {a.iata for a in db.scalars(select(Airport)).all()}
    created = 0
    for rec in records:
        if not isinstance(rec, dict):
            continue
        iata = (rec.get("iata") or "").strip().upper()
        if iata in existing:
            continue
        airport = _airport_from_record(rec, fictional=False)
        if airport is None:
            continue
        if db.get(Airport, airport.id) is not None:
            airport.id = f"{airport.id}-{iata.lower()}"
        db.add(airport)
        existing.add(iata)
        created += 1
    db.flush()
    return created


def seed_research_rows(db: Session, data_dir: Path | None = None) -> int:
    have = set(db.scalars(select(AirportResearch.airport_id)).all())
    created = 0
    for airport in db.scalars(select(Airport)).all():
        if airport.id not in have:
            db.add(AirportResearch(airport_id=airport.id))  # every field NULL = unknown
            created += 1
    db.flush()
    if data_dir is not None:
        apply_osm_coverage_survey(db, data_dir)
        apply_map_sources(db, data_dir)
    return created


def apply_osm_coverage_survey(db: Session, data_dir: Path) -> int:
    """Fill the research field "OSM indoor coverage" from the survey where nobody has set it yet.

    The survey value is a suggestion derived from OpenStreetMap counts; a reviewer's own value is never overwritten.
    Fictional airports are skipped: they have no OpenStreetMap data by definition.
    """
    survey = load_osm_coverage_survey(data_dir)
    if not survey:
        return 0
    updated = 0
    for airport in db.scalars(select(Airport)).all():
        entry = survey.get(airport.iata.upper())
        if entry is None or airport.fictional:
            continue
        research = db.get(AirportResearch, airport.id)
        suggested = entry.get("suggestedOsmIndoorCoverage")
        if research is None or research.osm_indoor_coverage not in (None, "unknown") or suggested not in ("none", "partial", "good"):
            continue
        research.osm_indoor_coverage = str(suggested)
        updated += 1
    db.flush()
    return updated


def apply_map_sources(db: Session, data_dir: Path) -> int:
    """Mark "public map available" where the published-map catalogue lists an official map and nobody has set the field.

    Only this one fact is derived: the catalogue proves that a map is published, not what it may be used for.
    Fictional airports are skipped.
    """
    sources = load_map_sources(data_dir)
    if not sources:
        return 0
    updated = 0
    for airport in db.scalars(select(Airport)).all():
        entry = sources.get(airport.iata.upper())
        if entry is None or airport.fictional or not entry.get("officialMaps"):
            continue
        research = db.get(AirportResearch, airport.id)
        if research is None or research.public_map_available is not None:
            continue
        research.public_map_available = True
        updated += 1
    db.flush()
    return updated


def seed(db: Session, data_dir: Path | None = None) -> dict[str, object]:
    settings = get_settings()
    data_dir = data_dir or settings.data_dir
    roles = seed_roles(db)
    admin = seed_admin(db, roles)
    ensure_facility_categories(db)
    seed_licenses(db)
    db.commit()
    demo = seed_demo_airport(db, data_dir, admin)
    db.commit()
    registry_created = seed_registry(db, data_dir)
    research_created = seed_research_rows(db, data_dir)
    db.commit()
    summary = {"admin": admin.email, "demoAirport": demo.iata if demo else None, "registryCreated": registry_created, "researchRowsCreated": research_created, "airports": db.scalar(select(Airport.id).limit(1)) is not None}
    return summary


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    db = get_sessionmaker()()
    try:
        summary = seed(db)
    except Exception:
        db.rollback()
        log.exception("seed failed")
        return 1
    finally:
        db.close()
    log.info("seed complete: %s", summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
