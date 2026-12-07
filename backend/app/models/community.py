from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import REPORT_STATUSES, REPORT_TYPES, Base, TimestampMixin, UuidPkMixin, check_in

if TYPE_CHECKING:
    from app.models.airports import Airport


class CommunityReport(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "community_reports"
    __table_args__ = (
        CheckConstraint(check_in("type", REPORT_TYPES), name="ck_community_reports_type"),
        CheckConstraint(check_in("status", REPORT_STATUSES), name="ck_community_reports_status"),
    )

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    type: Mapped[str] = mapped_column(String(40), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    target_type: Mapped[str] = mapped_column(String(20), nullable=False, default="other")
    target_id: Mapped[str | None] = mapped_column(String(160))
    locale: Mapped[str] = mapped_column(String(5), nullable=False, default="en")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="queued")
    reporter_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    evidence: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    reviews: Mapped[list[ModerationReview]] = relationship(back_populates="report", cascade="all, delete-orphan")
    airport: Mapped[Airport] = relationship(lazy="joined")


class ModerationReview(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "moderation_reviews"

    report_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("community_reports.id", ondelete="CASCADE"), nullable=False, index=True)
    reviewer_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    decision: Mapped[str] = mapped_column(String(20), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)

    report: Mapped[CommunityReport] = relationship(back_populates="reviews")
