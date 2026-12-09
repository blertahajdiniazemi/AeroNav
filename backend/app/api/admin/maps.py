"""Admin: GeoJSON and IMDF import, validation, publish, rollback and version history."""
from __future__ import annotations

import uuid
from typing import Annotated, Any

import orjson
from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from sqlalchemy import select

from app.api.admin.common import get_source as _get_source
from app.api.admin.common import iso, source_to_ref
from app.api.deps import DbSession, airport_or_404, request_id_of, require_role
from app.core.audit import record_audit
from app.core.errors import InvalidGeometryError, InvalidRequestError, LicenceBlockedError, NotFoundError
from app.gis.geojson_import import ImportResult, import_geojson
from app.gis.graph_from_corridors import GenerationOptions, GenerationReport, generate_graph
from app.gis.imdf import ImdfConversion, ImdfError, convert_bytes
from app.models import DataImport, User
from app.schemas.admin import GenerateGraphRequest, PublishRequest, RollbackRequest, ValidateRequest
from app.services.versions import check_package, get_draft, list_versions, mutate_draft, preview_package, publish_draft, rollback_to_version, validate_version, version_to_dict

router = APIRouter(prefix="/admin/maps", tags=["admin: maps"])
GisAdmin = Depends(require_role("gis_admin"))
SuperAdmin = Depends(require_role("super_admin"))
MAX_UPLOAD_BYTES = 25 * 1024 * 1024


ZIP_MAGIC = b"PK\x03\x04"
IMPORT_FORMATS = ("auto", "geojson", "imdf")


def _is_imdf(raw: bytes, filename: str | None, file_format: str) -> bool:
    if file_format != "auto":
        return file_format == "imdf"
    return raw[:4] == ZIP_MAGIC or (filename or "").lower().endswith(".zip")


def _candidate_counts(candidates: list[dict[str, Any]]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for c in candidates:
        kind = str((c.get("properties") or {}).get("candidate") or "?")
        counts[kind] = counts.get(kind, 0) + 1
    return dict(sorted(counts.items()))


@router.post("/import", dependencies=[GisAdmin], summary="Import a GeoJSON FeatureCollection or an IMDF archive into the airport's draft")
async def import_endpoint(
    db: DbSession,
    request: Request,
    file: Annotated[UploadFile, File(...)],
    airportId: Annotated[str, Form(...)],
    sourceId: Annotated[str, Form(...)],
    floorProperty: Annotated[str, Form()] = "floorId",
    kindProperty: Annotated[str, Form()] = "kind",
    mode: Annotated[str, Form()] = "merge",
    terminalId: Annotated[str | None, Form()] = None,
    fileFormat: Annotated[str, Form(alias="format")] = "auto",
    dryRun: Annotated[bool, Form()] = False,
    user: User = GisAdmin,
) -> dict:
    """GeoJSON is imported as it is. An IMDF archive (ZIP) is converted first (``app.gis.imdf``): features, floors and
    zones go into the draft, gate / facility / door / connector candidates are kept with the import record for the
    map editor and the graph generator. ``dryRun`` converts and checks the upload against the current draft without
    storing anything (also before the source is approved, so that a reviewer can see what an export contains)."""
    airport = airport_or_404(db, airportId)
    source = _get_source(db, sourceId)
    if source.approval_status != "approved" and not dryRun:
        raise LicenceBlockedError("The data source must be approved by a data reviewer before it can be imported.", details={"sourceId": str(source.id), "ref": source.ref, "approvalStatus": source.approval_status})
    if mode not in ("merge", "replace"):
        raise InvalidRequestError("mode must be 'merge' or 'replace'.", details={"mode": mode})
    if fileFormat not in IMPORT_FORMATS:
        raise InvalidRequestError("format must be 'auto', 'geojson' or 'imdf'.", details={"format": fileFormat})
    raw = await file.read()
    if len(raw) > MAX_UPLOAD_BYTES:
        raise InvalidRequestError("The upload exceeds 25 MiB.")
    conversion: ImdfConversion | None = None
    if _is_imdf(raw, file.filename, fileFormat):
        try:
            conversion = convert_bytes(raw)
        except ImdfError as exc:
            raise InvalidRequestError(f"The IMDF archive cannot be read: {exc}", details={"format": "imdf"}) from exc
        collection: dict[str, Any] = conversion.collection
        floorProperty, kindProperty = "floorId", "kind"
    else:
        try:
            collection = orjson.loads(raw)
        except orjson.JSONDecodeError as exc:
            raise InvalidGeometryError("The uploaded file is not valid JSON/GeoJSON.") from exc
        if not isinstance(collection, dict):
            raise InvalidGeometryError("expected a GeoJSON FeatureCollection")
    import_format = "imdf" if conversion is not None else "geojson"
    candidates = conversion.candidates if conversion is not None else []

    def mutate(package: dict) -> ImportResult:
        try:
            result = import_geojson(package, collection, floor_property=floorProperty, kind_property=kindProperty, mode=mode, terminal_id=terminalId)
        except ValueError as exc:
            raise InvalidGeometryError(str(exc)) from exc
        if result.imported == 0 and result.zones_imported == 0:
            raise InvalidGeometryError("No feature could be imported.", details={"warnings": result.warnings[:50]})
        sources = package.setdefault("version", {}).setdefault("sources", [])
        if not any(s.get("id") == source.ref for s in sources):
            sources.append(source_to_ref(source))
        return result

    warnings_prefix = conversion.warnings if conversion is not None else []
    if dryRun:
        package = preview_package(db, airport)
        result = mutate(package)
        check_package(package)
        return {
            "dryRun": True, "format": import_format, "fileName": file.filename, "featuresImported": result.imported, "featuresSkipped": result.skipped,
            "zonesImported": result.zones_imported, "floorsCreated": result.floors_created, "warnings": (warnings_prefix + result.warnings)[:200],
            "candidateCounts": _candidate_counts(candidates), "imdf": conversion.summary if conversion is not None else None,
            "sourceApproved": source.approval_status == "approved",
        }

    draft, result = mutate_draft(db, airport, user.id, mutate)
    warnings = (warnings_prefix + result.warnings)[:200]
    details: dict[str, Any] = {"skipped": result.skipped, "floorsCreated": result.floors_created, "zonesImported": result.zones_imported, "floorProperty": floorProperty, "kindProperty": kindProperty}
    if conversion is not None:
        details.update({"imdf": conversion.summary, "candidates": {"type": "FeatureCollection", "features": candidates}, "candidateCounts": _candidate_counts(candidates)})
    data_import = DataImport(
        airport_id=airport.id, map_version_id=draft.id, source_id=source.id, filename=(file.filename or f"upload.{'zip' if conversion is not None else 'geojson'}")[:300], format=import_format,
        mode=mode, feature_count=result.imported, status="completed", warnings=warnings, details=details, created_by=user.id,
    )
    db.add(data_import)
    db.flush()
    record_audit(db, user_id=user.id, action="map.import", target_type="data_import", target_id=str(data_import.id), details={"airportId": airport.id, "sourceRef": source.ref, "format": import_format, "imported": result.imported, "skipped": result.skipped, "zones": result.zones_imported, "candidates": len(candidates), "mode": mode}, request_id=request_id_of(request))
    db.commit()
    response = {
        "importId": str(data_import.id), "format": import_format, "featuresImported": result.imported, "featuresSkipped": result.skipped, "zonesImported": result.zones_imported,
        "warnings": warnings, "floorsCreated": result.floors_created, "draftVersionId": str(draft.id), "candidateCounts": details.get("candidateCounts") or {},
        "imdf": conversion.summary if conversion is not None else None,
    }
    if conversion is not None:
        response["candidates"] = details["candidates"]
    return response


def import_to_dict(data_import: DataImport) -> dict:
    details = data_import.details or {}
    return {
        "importId": str(data_import.id), "airportId": data_import.airport_id, "sourceId": str(data_import.source_id), "sourceRef": data_import.source.ref if data_import.source is not None else None,
        "fileName": data_import.filename, "format": data_import.format, "mode": data_import.mode, "status": data_import.status,
        "featuresImported": data_import.feature_count, "featuresSkipped": int(details.get("skipped") or 0), "zonesImported": int(details.get("zonesImported") or 0),
        "floorsCreated": list(details.get("floorsCreated") or []), "candidateCounts": dict(details.get("candidateCounts") or {}), "imdf": details.get("imdf"),
        "warnings": list(data_import.warnings or []), "draftVersionId": str(data_import.map_version_id) if data_import.map_version_id else None, "createdAt": iso(data_import.created_at),
    }


@router.get("/imports/{import_id}/candidates", dependencies=[GisAdmin], summary="Gate / facility / door / connector candidates an IMDF import produced (GeoJSON)")
def import_candidates(import_id: str, db: DbSession) -> dict:
    try:
        key = uuid.UUID(import_id)
    except ValueError:
        raise NotFoundError("Import not found.", details={"importId": import_id}) from None
    data_import = db.get(DataImport, key)
    if data_import is None:
        raise NotFoundError("Import not found.", details={"importId": import_id})
    candidates = (data_import.details or {}).get("candidates")
    return candidates if isinstance(candidates, dict) else {"type": "FeatureCollection", "features": []}


@router.get("/imports", dependencies=[GisAdmin], summary="Import history (newest first)")
def list_imports(db: DbSession, airportId: str | None = Query(None, alias="airportId"), limit: int = Query(100, ge=1, le=500)) -> list[dict]:
    stmt = select(DataImport).order_by(DataImport.created_at.desc()).limit(limit)
    if airportId:
        airport = airport_or_404(db, airportId)
        stmt = stmt.where(DataImport.airport_id == airport.id)
    return [import_to_dict(i) for i in db.scalars(stmt).all()]


@router.post("/generate-graph", dependencies=[GisAdmin], summary="Derive a routing graph from the draft's corridor polygons")
def generate_graph_endpoint(body: GenerateGraphRequest, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    """Replaces previously generated (``auto_``) elements, keeps manual work, attaches gates, facilities and candidates.

    The result is a draft that still has to pass validation and human review; nothing is published here.
    """
    airport = airport_or_404(db, body.airport_id)
    if body.candidates is not None and (not isinstance(body.candidates.get("features"), list) or len(body.candidates["features"]) > 20000):
        raise InvalidRequestError("candidates must be a GeoJSON FeatureCollection with at most 20000 features.")
    options = GenerationOptions(floor_ids=body.floor_ids, replace_generated=body.replace_generated, source_ref=body.source_ref or "osm", max_edge_m=body.max_edge_m, min_spur_m=body.min_spur_m)

    def mutate(package: dict) -> GenerationReport:
        report = generate_graph(package, options, body.candidates)
        if report.nodes_created == 0:
            raise InvalidGeometryError("No routing graph could be generated: the draft has no corridor or building polygons on the requested floors.", details={"warnings": report.warnings[:50]})
        return report

    draft, report = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="map.generate_graph", target_type="map_version", target_id=str(draft.id), details={"airportId": airport.id, "nodesCreated": report.nodes_created, "edgesCreated": report.edges_created, "floors": body.floor_ids, "candidates": len((body.candidates or {}).get("features", []))}, request_id=request_id_of(request))
    db.commit()
    return {"draftVersionId": str(draft.id), "report": report.to_dict(), "draft": draft.package}


@router.post("/validate", dependencies=[GisAdmin], summary="Validate the draft and compute the readiness score")
def validate_endpoint(body: ValidateRequest, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    airport = airport_or_404(db, body.airport_id)
    draft = get_draft(db, airport)
    if draft is None:
        raise NotFoundError("There is no draft for this airport.", details={"airportId": airport.id})
    result = validate_version(db, airport, draft)
    record_audit(db, user_id=user.id, action="map.validate", target_type="map_version", target_id=str(draft.id), details={"airportId": airport.id, "passed": result["passed"], "licenceBlocked": result["licenceBlocked"], "readiness": result["readinessScore"]["total"]}, request_id=request_id_of(request))
    db.commit()
    return {**result, "versionId": str(draft.id), "airportId": airport.id}


@router.post("/publish", dependencies=[GisAdmin], summary="Publish the draft as an immutable version")
def publish_endpoint(body: PublishRequest, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    airport = airport_or_404(db, body.airport_id)
    version = publish_draft(db, airport, version=body.version, changelog=body.changelog, user_id=user.id, request_id=request_id_of(request))
    db.commit()
    return version_to_dict(version, airport)


@router.post("/rollback", dependencies=[SuperAdmin], summary="Make a previous version the published one again")
def rollback_endpoint(body: RollbackRequest, db: DbSession, request: Request, user: User = SuperAdmin) -> dict:
    airport = airport_or_404(db, body.airport_id)
    version = rollback_to_version(db, airport, body.version_id, user_id=user.id, request_id=request_id_of(request))
    db.commit()
    return version_to_dict(version, airport)


@router.get("/versions", dependencies=[GisAdmin], summary="Version history")
def versions_endpoint(db: DbSession, airportId: str = Query(..., alias="airportId")) -> list[dict]:
    airport = airport_or_404(db, airportId)
    return [version_to_dict(v, airport) for v in list_versions(db, airport)]


@router.get("/versions/{version_id}", dependencies=[GisAdmin], summary="One version including its package")
def version_detail_endpoint(version_id: str, db: DbSession) -> dict:
    import uuid

    from app.models import MapVersion

    try:
        row = db.get(MapVersion, uuid.UUID(version_id))
    except ValueError:
        row = None
    if row is None:
        raise NotFoundError("Unknown map version.", details={"versionId": version_id})
    airport = airport_or_404(db, row.airport_id)
    return {**version_to_dict(row, airport), "validationReport": row.validation_report, "package": row.package}
