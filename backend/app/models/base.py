from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, Uuid, func
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class UuidPkMixin:
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)


ROLE_CODES = ("super_admin", "gis_admin", "data_reviewer", "airport_partner", "commercial_partner", "passenger")
MAPPING_STATUSES = (
    "fully_mapped_verified",
    "partially_mapped",
    "basic_information",
    "mapping_in_progress",
    "navigation_unavailable",
)
OPERATING_STATUSES = ("operational", "limited", "closed", "unverified", "fictional")
LICENSING_STATUSES = ("cleared", "pending", "blocked", "not_applicable")
VERSION_STATUSES = ("draft", "published", "rolled_back", "archived")
APPROVAL_STATUSES = ("pending", "approved", "rejected")
ZONE_KINDS = ("landside", "airside", "airside_international", "arrivals", "arrivals_international", "restricted", "unknown")
EDGE_TYPES = (
    "corridor", "door", "elevator", "escalator", "stairs", "moving_walkway", "skybridge", "shuttle",
    "security_checkpoint", "passport_control", "customs",
)
NODE_TYPES = ("corridor", "junction", "gate", "facility", "elevator", "escalator", "stairs", "checkpoint", "entrance", "landmark")
REPORT_TYPES = (
    "wrong_gate_location", "outdated_floor_plan", "closed_facility", "new_facility", "wrong_directions",
    "closed_corridor", "accessibility_issue", "wrong_hours", "other",
)
REPORT_STATUSES = ("queued", "in_review", "approved", "rejected", "needs_info")


def check_in(column: str, values: tuple[str, ...]) -> str:
    quoted = ", ".join(f"'{v}'" for v in values)
    return f"{column} IN ({quoted})"
