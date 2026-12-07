from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import Boolean, Date, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UuidPkMixin


class AnalyticsEvent(Base, UuidPkMixin, TimestampMixin):
    """Privacy-preserving aggregate events. Never store identifiers or precise positions."""

    __tablename__ = "analytics_events"

    event_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    airport_id: Mapped[str | None] = mapped_column(ForeignKey("airports.id", ondelete="SET NULL"), index=True)
    locale: Mapped[str | None] = mapped_column(String(5))
    properties: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class AuditLog(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "audit_logs"

    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    target_type: Mapped[str] = mapped_column(String(40), nullable=False)
    target_id: Mapped[str | None] = mapped_column(String(160))
    details: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    request_id: Mapped[str | None] = mapped_column(String(64))


class AirportResearch(Base, TimestampMixin):
    """Mapping research dashboard rows. Every unknown value is NULL — nothing is fabricated."""

    __tablename__ = "airport_research"

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), primary_key=True)
    public_map_available: Mapped[bool | None] = mapped_column(Boolean)
    osm_indoor_coverage: Mapped[str | None] = mapped_column(String(20))
    mapped_gates: Mapped[int | None] = mapped_column(Integer)
    mapped_facilities: Mapped[int | None] = mapped_column(Integer)
    floor_plans_available: Mapped[bool | None] = mapped_column(Boolean)
    licensing_status: Mapped[str | None] = mapped_column(String(20))
    routing_readiness: Mapped[str | None] = mapped_column(String(20))
    data_freshness: Mapped[date | None] = mapped_column(Date)
    estimated_effort: Mapped[str | None] = mapped_column(String(10))
    publication_status: Mapped[str | None] = mapped_column(String(40))
    readiness_score: Mapped[int | None] = mapped_column(Integer)
    passenger_demand: Mapped[str | None] = mapped_column(String(10))
    development_priority: Mapped[int | None] = mapped_column(Integer)
    notes: Mapped[str | None] = mapped_column(Text)
