"""Admin: aggregate analytics and the audit log (super_admin)."""
from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select

from app.api.admin.common import iso
from app.api.deps import DbSession, require_role
from app.models import Airport, AnalyticsEvent, AuditLog, CommunityReport, MapVersion, User

router = APIRouter(prefix="/admin", tags=["admin: analytics"], dependencies=[Depends(require_role("super_admin"))])


@router.get("/analytics/summary")
def analytics_summary(db: DbSession) -> dict:
    route_events = db.scalar(select(func.count()).select_from(AnalyticsEvent).where(AnalyticsEvent.event_type == "route_computed")) or 0
    total_events = db.scalar(select(func.count()).select_from(AnalyticsEvent)) or 0
    by_airport = db.execute(
        select(AnalyticsEvent.airport_id, func.count()).where(AnalyticsEvent.event_type == "route_computed").group_by(AnalyticsEvent.airport_id)
    ).all()
    by_locale = db.execute(select(AnalyticsEvent.locale, func.count()).where(AnalyticsEvent.event_type == "route_computed").group_by(AnalyticsEvent.locale)).all()
    return {
        "dataMode": "demo" if total_events == 0 else "live",
        "generatedAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "airports": {
            "total": db.scalar(select(func.count()).select_from(Airport)) or 0,
            "published": db.scalar(select(func.count()).select_from(Airport).where(Airport.published_version_id.is_not(None))) or 0,
            "fictional": db.scalar(select(func.count()).select_from(Airport).where(Airport.fictional.is_(True))) or 0,
        },
        "versions": {"published": db.scalar(select(func.count()).select_from(MapVersion).where(MapVersion.status == "published")) or 0, "drafts": db.scalar(select(func.count()).select_from(MapVersion).where(MapVersion.status == "draft")) or 0},
        "users": {"total": db.scalar(select(func.count()).select_from(User)) or 0},
        "reports": {"queued": db.scalar(select(func.count()).select_from(CommunityReport).where(CommunityReport.status == "queued")) or 0, "total": db.scalar(select(func.count()).select_from(CommunityReport)) or 0},
        "routes": {"computed": route_events, "byAirport": {k or "unknown": v for k, v in by_airport}, "byLocale": {k or "unknown": v for k, v in by_locale}},
        "note": "Counters are aggregates of privacy-preserving events; no personal data or positions are stored.",
    }


@router.get("/audit")
def audit_log(db: DbSession, limit: int = Query(100, ge=1, le=1000), action: str | None = Query(None), targetType: str | None = Query(None, alias="targetType")) -> list[dict]:
    stmt = select(AuditLog, User.email).outerjoin(User, User.id == AuditLog.user_id).order_by(AuditLog.created_at.desc()).limit(limit)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if targetType:
        stmt = stmt.where(AuditLog.target_type == targetType)
    return [
        {
            "id": str(a.id), "userId": str(a.user_id) if a.user_id else None, "userEmail": email, "action": a.action, "targetType": a.target_type,
            "targetId": a.target_id, "details": a.details, "requestId": a.request_id, "createdAt": iso(a.created_at),
        }
        for a, email in db.execute(stmt).all()
    ]
