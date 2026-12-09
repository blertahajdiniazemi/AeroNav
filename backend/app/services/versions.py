"""Draft / publish / rollback lifecycle for map versions, with validation and licence gating."""
from __future__ import annotations

import copy
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.errors import ConflictError, InvalidRequestError, LicenceBlockedError, NotFoundError, ValidationFailedError
from app.gis.readiness import compute_readiness
from app.models import Airport, AirportResearch, DataImport, MapSource, MapVersion
from app.models import MapPackage as MapPackageRow
from app.routing.validation import validate_package
from app.schemas.map_package import MapPackage
from app.services.packages import empty_package, get_published_package, populate_normalized_tables, refresh_meta, store_package_row


def _bump(version: str) -> str:
    parts = version.split(".")
    if parts and parts[-1].isdigit():
        parts[-1] = str(int(parts[-1]) + 1)
        return ".".join(parts)
    return f"{version}.1"


def _schema_error(exc: ValidationError) -> InvalidRequestError:
    errors = exc.errors(include_url=False, include_context=False, include_input=False)[:50]
    return InvalidRequestError("The map package does not match the aeronav.map-package/1 schema.", details={"errors": errors})


def get_draft(db: Session, airport: Airport) -> MapVersion | None:
    return db.scalars(select(MapVersion).where(MapVersion.airport_id == airport.id, MapVersion.status == "draft")).first()


def preview_package(db: Session, airport: Airport) -> dict[str, Any]:
    """A copy of the package an edit would start from (the draft, else the published map, else an empty one), without creating a draft."""
    draft = get_draft(db, airport)
    if draft is not None:
        return copy.deepcopy(draft.package)
    published = get_published_package(db, airport)
    if published is not None:
        return copy.deepcopy(published[0])
    return empty_package(airport, "0.1.0")


def check_package(package: dict[str, Any]) -> None:
    """Raises the error ``mutate_draft`` would raise for a package that does not match the schema."""
    try:
        MapPackage.model_validate(package)
    except ValidationError as exc:
        raise _schema_error(exc) from exc


def get_or_create_draft(db: Session, airport: Airport, user_id: uuid.UUID | None = None) -> MapVersion:
    draft = get_draft(db, airport)
    if draft is not None:
        return draft
    published = get_published_package(db, airport)
    if published is not None:
        content, _, published_version = published
        version = _bump(published_version.version)
        package = refresh_meta(content, airport, version=version, status="draft", published_at=None, changelog=None)
    else:
        version = "0.1.0"
        package = empty_package(airport, version)
    draft = MapVersion(airport_id=airport.id, version=version, status="draft", package=package, created_by=user_id)
    db.add(draft)
    db.flush()
    return draft


def set_draft_package(db: Session, airport: Airport, data: dict[str, Any], user_id: uuid.UUID | None = None) -> MapVersion:
    try:
        pkg = MapPackage.model_validate(data)
    except ValidationError as exc:
        raise _schema_error(exc) from exc
    draft = get_or_create_draft(db, airport, user_id)
    draft.package = refresh_meta(pkg.to_json_dict(), airport, version=draft.version, status="draft", published_at=None, changelog=draft.changelog)
    draft.validation_report = None
    draft.readiness_score = None
    draft.readiness_breakdown = None
    db.flush()
    return draft


def mutate_draft(db: Session, airport: Airport, user_id: uuid.UUID | None, mutate: Callable[[dict[str, Any]], Any]) -> tuple[MapVersion, Any]:
    """Apply `mutate` to a deep copy of the draft package, validate the result and store it."""
    draft = get_or_create_draft(db, airport, user_id)
    package = copy.deepcopy(draft.package)
    result = mutate(package)
    try:
        pkg = MapPackage.model_validate(package)
    except ValidationError as exc:
        raise _schema_error(exc) from exc
    draft.package = refresh_meta(pkg.to_json_dict(), airport, version=draft.version, status="draft", published_at=None, changelog=draft.changelog)
    draft.validation_report = None
    draft.readiness_score = None
    draft.readiness_breakdown = None
    db.flush()
    return draft, result


def approved_source_refs(db: Session) -> set[str]:
    return set(db.scalars(select(MapSource.ref).where(MapSource.approval_status == "approved")).all())


def import_source_refs(db: Session, version_id: uuid.UUID) -> set[str]:
    stmt = select(MapSource.ref).join(DataImport, DataImport.source_id == MapSource.id).where(DataImport.map_version_id == version_id)
    return set(db.scalars(stmt).all())


def validate_version(db: Session, airport: Airport, version_row: MapVersion) -> dict[str, Any]:
    pkg = MapPackage.model_validate(version_row.package)
    approved = approved_source_refs(db)
    imported = import_source_refs(db, version_row.id)
    package_refs = {s.id for s in pkg.version.sources}
    all_refs = package_refs | imported
    unapproved = sorted(ref for ref in all_refs if ref not in approved)
    report = validate_package(pkg, approved_source_refs=approved, extra_unapproved_refs=(imported - package_refs) - approved)
    readiness = compute_readiness(pkg, approved)
    licence_blocked = bool(unapproved) or not all_refs
    result = {
        "passed": report.passed,
        "errors": [i.to_dict() for i in report.errors],
        "warnings": [i.to_dict() for i in report.warnings],
        "readinessScore": {"total": readiness["total"], "breakdown": readiness["breakdown"]},
        "licenceBlocked": licence_blocked,
        "unapprovedSources": unapproved,
        "checkedAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
    }
    version_row.validation_report = result
    version_row.readiness_score = readiness["total"]
    version_row.readiness_breakdown = readiness["breakdown"]
    db.flush()
    return result


def publish_draft(db: Session, airport: Airport, *, version: str, changelog: str | None, user_id: uuid.UUID | None, request_id: str | None = None) -> MapVersion:
    draft = get_draft(db, airport)
    if draft is None:
        raise NotFoundError("There is no draft to publish for this airport.", details={"airportId": airport.id})
    result = validate_version(db, airport, draft)
    if result["licenceBlocked"]:
        raise LicenceBlockedError(details={"unapprovedSources": result["unapprovedSources"], "errors": result["errors"]})
    if not result["passed"]:
        raise ValidationFailedError(details={"errors": result["errors"], "warnings": result["warnings"]})
    clash = db.scalars(select(MapVersion).where(MapVersion.airport_id == airport.id, MapVersion.version == version, MapVersion.status != "draft")).first()
    if clash is not None:
        raise ConflictError(f"Version {version} already exists for this airport.", details={"version": version})

    now = datetime.now(UTC)
    previous = db.get(MapVersion, airport.published_version_id) if airport.published_version_id else None
    if previous is not None and previous.id != draft.id:
        previous.status = "archived"
    airport.navigation_available = bool(draft.package.get("nodes") and draft.package.get("edges"))
    airport.licensing_status = "cleared"
    package = refresh_meta(draft.package, airport, version=version, status="published", published_at=now, changelog=changelog)
    pkg = MapPackage.model_validate(package)
    draft.version = version
    draft.status = "published"
    draft.package = package
    draft.changelog = changelog
    draft.published_at = now
    db.flush()
    airport.published_version_id = draft.id
    store_package_row(db, airport, draft, package)
    populate_normalized_tables(db, airport, draft, pkg)
    research = db.get(AirportResearch, airport.id)
    if research is not None:
        research.readiness_score = draft.readiness_score
        research.publication_status = "published"
        research.mapped_gates = len(pkg.gates)
        research.mapped_facilities = len(pkg.facilities)
    record_audit(db, user_id=user_id, action="map.publish", target_type="map_version", target_id=str(draft.id), details={"airportId": airport.id, "version": version, "readiness": draft.readiness_score}, request_id=request_id)
    db.flush()
    return draft


def rollback_to_version(db: Session, airport: Airport, version_id: str, *, user_id: uuid.UUID | None, request_id: str | None = None) -> MapVersion:
    try:
        target_id = uuid.UUID(str(version_id))
    except ValueError as exc:
        raise NotFoundError("Unknown map version.", details={"versionId": version_id}) from exc
    target = db.get(MapVersion, target_id)
    if target is None or target.airport_id != airport.id:
        raise NotFoundError("Unknown map version for this airport.", details={"versionId": version_id})
    if target.status == "draft":
        raise ConflictError("A draft cannot be rolled back to; publish it instead.")
    if airport.published_version_id == target.id:
        raise ConflictError("This version is already the published version.")
    current = db.get(MapVersion, airport.published_version_id) if airport.published_version_id else None
    if current is not None:
        current.status = "rolled_back"
    target.status = "published"
    airport.published_version_id = target.id
    pkg = MapPackage.model_validate(target.package)
    airport.navigation_available = bool(pkg.nodes and pkg.edges)
    existing_row = db.scalars(select(MapPackageRow).where(MapPackageRow.map_version_id == target.id)).first()
    if existing_row is None:
        store_package_row(db, airport, target, target.package)
    populate_normalized_tables(db, airport, target, pkg)
    record_audit(db, user_id=user_id, action="map.rollback", target_type="map_version", target_id=str(target.id), details={"airportId": airport.id, "version": target.version, "replaced": str(current.id) if current else None}, request_id=request_id)
    db.flush()
    return target


def list_versions(db: Session, airport: Airport) -> list[MapVersion]:
    return list(db.scalars(select(MapVersion).where(MapVersion.airport_id == airport.id).order_by(MapVersion.created_at.desc())).all())


def version_to_dict(version: MapVersion, airport: Airport) -> dict[str, Any]:
    package_version = (version.package or {}).get("version") or {}
    return {
        "id": str(version.id),
        "airportId": version.airport_id,
        "version": version.version,
        "status": version.status,
        "changelog": version.changelog,
        "readinessScore": version.readiness_score,
        "readinessBreakdown": version.readiness_breakdown,
        "publishedAt": version.published_at.isoformat().replace("+00:00", "Z") if version.published_at else None,
        "createdAt": version.created_at.isoformat().replace("+00:00", "Z") if version.created_at else None,
        "isPublished": airport.published_version_id == version.id,
        # The admin UI renders the same MapVersionInfo shape as the package: provenance travels with the version.
        "sources": package_version.get("sources") or [],
        "attribution": package_version.get("attribution") or [],
        "counts": {k: len(version.package.get(k) or []) for k in ("terminals", "floors", "gates", "facilities", "nodes", "edges")},
    }
