"""Community reports. Reports are queued for moderation and never change published data."""
from __future__ import annotations

from fastapi import APIRouter, Response

from app.api.deps import DbSession, OptionalUser, airport_or_404
from app.models import CommunityReport
from app.schemas.community import ReportCreate

router = APIRouter(prefix="/community", tags=["community"])


@router.post("/report", status_code=201, summary="Report a map problem")
def create_report(body: ReportCreate, db: DbSession, user: OptionalUser, response: Response) -> dict:
    airport = airport_or_404(db, body.iata)
    report = CommunityReport(
        airport_id=airport.id, type=body.type, description=body.description.strip(), target_type=body.target_type,
        target_id=body.target_id, locale=body.locale, status="queued", reporter_user_id=user.id if user else None, evidence={},
    )
    db.add(report)
    db.commit()
    return {"id": str(report.id), "status": report.status}
