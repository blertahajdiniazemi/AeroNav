"""Admin: moderation queue for community reports."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from app.api.admin.common import iso
from app.api.deps import DbSession, request_id_of, require_role
from app.core.audit import record_audit
from app.core.errors import NotFoundError
from app.models import CommunityReport, ModerationReview, User
from app.schemas.community import ModerationDecision
from app.services.registry import get_airport

router = APIRouter(prefix="/admin/community", tags=["admin: community"], dependencies=[Depends(require_role("data_reviewer"))])
Reviewer = Depends(require_role("data_reviewer"))


def report_to_dict(report: CommunityReport) -> dict:
    return {
        "id": str(report.id), "airportId": report.airport_id, "iata": report.airport.iata if report.airport is not None else None, "type": report.type, "description": report.description, "targetType": report.target_type,
        "targetId": report.target_id, "locale": report.locale, "status": report.status, "createdAt": iso(report.created_at), "updatedAt": iso(report.updated_at),
        "reviews": [{"id": str(r.id), "decision": r.decision, "notes": r.notes, "createdAt": iso(r.created_at)} for r in report.reviews],
    }


@router.get("/reports")
def list_reports(db: DbSession, status: str | None = Query(None), airportId: str | None = Query(None, alias="airportId"), limit: int = Query(100, ge=1, le=500)) -> list[dict]:
    stmt = select(CommunityReport).order_by(CommunityReport.created_at.desc()).limit(limit)
    if status:
        stmt = stmt.where(CommunityReport.status == status)
    if airportId:
        airport = get_airport(db, airportId)
        stmt = stmt.where(CommunityReport.airport_id == (airport.id if airport else airportId))
    return [report_to_dict(r) for r in db.scalars(stmt).all()]


@router.put("/reports/{report_id}")
def moderate_report(report_id: str, body: ModerationDecision, db: DbSession, request: Request, user: User = Reviewer) -> dict:
    try:
        report = db.get(CommunityReport, uuid.UUID(report_id))
    except ValueError:
        report = None
    if report is None:
        raise NotFoundError("Unknown report.", details={"id": report_id})
    report.status = body.status
    report.reviews.append(ModerationReview(reviewer_id=user.id, decision=body.status, notes=body.notes))
    record_audit(db, user_id=user.id, action="community.moderate", target_type="community_report", target_id=str(report.id), details={"status": body.status}, request_id=request_id_of(request))
    db.commit()
    return report_to_dict(report)
