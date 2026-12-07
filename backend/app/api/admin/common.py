"""Shared helpers for admin routers."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError
from app.models import MapSource


def iso(value: datetime | date | None) -> str | None:
    if value is None:
        return None
    return value.isoformat().replace("+00:00", "Z")


def parse_date(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def get_source(db: Session, ident: str) -> MapSource:
    conditions = [MapSource.ref == ident]
    try:
        conditions.append(MapSource.id == uuid.UUID(str(ident)))
    except ValueError:
        pass
    source = db.scalars(select(MapSource).where(or_(*conditions))).first()
    if source is None:
        raise NotFoundError("Unknown data source.", details={"source": ident})
    return source


def source_to_dict(source: MapSource) -> dict[str, Any]:
    return {
        "id": str(source.id),
        "ref": source.ref,
        "airportId": source.airport_id,
        "name": source.name,
        "url": source.url,
        "licenseId": source.license_id,
        "license": source.license_text or (source.license.name if source.license else ""),
        "commercialUse": source.commercial_use,
        "redistribution": source.redistribution,
        "modification": source.modification,
        "attributionRequired": source.attribution_required,
        "attributionText": source.attribution_text,
        "acquiredAt": iso(source.acquired_at),
        "verifiedAt": iso(source.verified_at),
        "coverage": source.coverage,
        "completeness": source.completeness,
        "accuracy": source.accuracy,
        "approvalStatus": source.approval_status,
        "approvedAt": iso(source.approved_at),
        "notes": source.notes,
        "createdAt": iso(source.created_at),
        "updatedAt": iso(source.updated_at),
    }


def source_to_ref(source: MapSource) -> dict[str, Any]:
    """SourceRef (map-package format) for a registry source."""
    return {
        "id": source.ref,
        "name": source.name,
        "url": source.url,
        "license": source.license_text or (source.license.name if source.license else ""),
        "commercialUse": source.commercial_use,
        "redistribution": source.redistribution,
        "modification": source.modification,
        "attributionRequired": source.attribution_required,
        "attributionText": source.attribution_text,
        "acquiredAt": iso(source.acquired_at),
        "verifiedAt": iso(source.verified_at),
        "coverage": source.coverage,
        "notes": source.notes,
    }
