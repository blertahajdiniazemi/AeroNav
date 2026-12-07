"""Admin: data sources & licensing registry (data_reviewer+)."""
from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from app.api.admin.common import get_source, parse_date, source_to_dict
from app.api.deps import DbSession, request_id_of, require_role
from app.core.audit import record_audit
from app.core.errors import ConflictError, InvalidRequestError
from app.models import DataLicense, MapSource, User
from app.schemas.admin import SourceIn, SourceUpdate
from app.services.registry import get_airport

router = APIRouter(prefix="/admin/sources", tags=["admin: sources"], dependencies=[Depends(require_role("data_reviewer"))])
Reviewer = Depends(require_role("data_reviewer"))


@router.get("")
def list_sources(db: DbSession, airportId: str | None = Query(None, alias="airportId"), status: str | None = Query(None)) -> list[dict]:
    stmt = select(MapSource).order_by(MapSource.created_at.desc())
    if airportId:
        airport = get_airport(db, airportId)
        stmt = stmt.where(MapSource.airport_id == (airport.id if airport else airportId))
    if status:
        stmt = stmt.where(MapSource.approval_status == status)
    return [source_to_dict(s) for s in db.scalars(stmt).all()]


@router.get("/licenses")
def list_licenses(db: DbSession) -> list[dict]:
    return [
        {"id": lic.id, "name": lic.name, "url": lic.url, "commercialUse": lic.commercial_use, "redistribution": lic.redistribution, "modification": lic.modification, "attributionRequired": lic.attribution_required, "shareAlike": lic.share_alike, "notes": lic.notes}
        for lic in db.scalars(select(DataLicense).order_by(DataLicense.id)).all()
    ]


def _apply(source: MapSource, body: SourceIn | SourceUpdate, db) -> None:
    data = body.model_dump(exclude_unset=True)
    if "airport_id" in data and data["airport_id"]:
        airport = get_airport(db, data["airport_id"])
        if airport is None:
            raise InvalidRequestError("Unknown airport.", details={"airportId": data["airport_id"]})
        source.airport_id = airport.id
    if "license_id" in data and data["license_id"]:
        lic = db.get(DataLicense, data["license_id"])
        if lic is None:
            raise InvalidRequestError("Unknown licence id.", details={"licenseId": data["license_id"]})
        source.license_id = lic.id
        if not data.get("license"):
            source.license_text = lic.name
        source.commercial_use = data.get("commercial_use", lic.commercial_use)
        source.redistribution = data.get("redistribution", lic.redistribution)
        source.modification = data.get("modification", lic.modification)
        source.attribution_required = data.get("attribution_required", lic.attribution_required)
    for key in ("name", "url", "attribution_text", "coverage", "completeness", "accuracy", "notes"):
        if key in data:
            setattr(source, key, data[key])
    if "license" in data:
        source.license_text = data["license"] or source.license_text
    if "license_id" not in data or not data.get("license_id"):
        for key in ("commercial_use", "redistribution", "modification", "attribution_required"):
            if key in data:
                setattr(source, key, data[key])
    if "acquired_at" in data:
        source.acquired_at = parse_date(data["acquired_at"])
    if "verified_at" in data:
        source.verified_at = parse_date(data["verified_at"])


@router.post("", status_code=201)
def create_source(body: SourceIn, db: DbSession, request: Request, user: User = Reviewer) -> dict:
    ref = body.ref or ("src_" + re.sub(r"[^a-z0-9]+", "_", body.name.lower()).strip("_")[:40] + "_" + uuid.uuid4().hex[:6])
    if db.scalars(select(MapSource).where(MapSource.ref == ref)).first() is not None:
        raise ConflictError("A source with this ref already exists.", details={"ref": ref})
    source = MapSource(ref=ref, name=body.name, approval_status="pending")
    _apply(source, body, db)
    db.add(source)
    db.flush()
    record_audit(db, user_id=user.id, action="source.create", target_type="map_source", target_id=str(source.id), details={"ref": ref}, request_id=request_id_of(request))
    db.commit()
    return source_to_dict(source)


@router.get("/{ident}")
def get_source_endpoint(ident: str, db: DbSession) -> dict:
    return source_to_dict(get_source(db, ident))


@router.put("/{ident}")
def update_source(ident: str, body: SourceUpdate, db: DbSession, request: Request, user: User = Reviewer) -> dict:
    source = get_source(db, ident)
    _apply(source, body, db)
    action = "source.update"
    if body.approval_status is not None and body.approval_status != source.approval_status:
        source.approval_status = body.approval_status
        if body.approval_status == "approved":
            source.approved_by = user.id
            source.approved_at = datetime.now(UTC)
            action = "source.approve"
        else:
            source.approved_by = None
            source.approved_at = None
            action = "source.reject" if body.approval_status == "rejected" else "source.unapprove"
    record_audit(db, user_id=user.id, action=action, target_type="map_source", target_id=str(source.id), details={"ref": source.ref, "approvalStatus": source.approval_status}, request_id=request_id_of(request))
    db.commit()
    return source_to_dict(source)
