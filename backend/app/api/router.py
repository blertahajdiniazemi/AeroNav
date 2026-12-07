"""Aggregates every /api/v1 router."""
from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter
from sqlalchemy import text

from app import __version__
from app.api import airports, auth, boarding_pass, community, flights, maps, navigation
from app.api.admin import airports as admin_airports
from app.api.admin import analytics as admin_analytics
from app.api.admin import community as admin_community
from app.api.admin import maps as admin_maps
from app.api.admin import partners as admin_partners
from app.api.admin import research as admin_research
from app.api.admin import sources as admin_sources
from app.api.admin import users as admin_users
from app.api.deps import DbSession
from app.config import get_settings

api_router = APIRouter()


@api_router.get("/health", tags=["meta"], summary="Liveness/readiness probe")
def health(db: DbSession) -> dict:
    settings = get_settings()
    try:
        db.execute(text("SELECT 1"))
        database = "ok"
    except Exception:  # pragma: no cover - only when the database is down
        database = "unavailable"
    return {
        "status": "ok" if database == "ok" else "degraded",
        "version": __version__,
        "database": database,
        "flightProvider": settings.flight_provider if settings.flight_provider != "aerodatabox" or settings.aerodatabox_api_key else "simulated",
        "locales": ["en", "sq", "de"],
        "time": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
    }


for module in (airports, maps, navigation, flights, boarding_pass, community, auth, admin_airports, admin_sources, admin_maps, admin_research, admin_community, admin_analytics, admin_users, admin_partners):
    api_router.include_router(module.router)
