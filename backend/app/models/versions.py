"""Map versioning, packages, sources, licences and imports."""
from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, String, Text, Uuid, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import APPROVAL_STATUSES, VERSION_STATUSES, Base, TimestampMixin, UuidPkMixin, check_in


class MapVersion(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "map_versions"
    __table_args__ = (
        CheckConstraint(check_in("status", VERSION_STATUSES), name="ck_map_versions_status"),
        Index(
            "uq_map_versions_airport_version_published",
            "airport_id",
            "version",
            unique=True,
            postgresql_where=text("status <> 'draft'"),
        ),
        Index("uq_map_versions_single_draft", "airport_id", unique=True, postgresql_where=text("status = 'draft'")),
    )

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    version: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    package: Mapped[dict] = mapped_column(JSONB, nullable=False)
    changelog: Mapped[str | None] = mapped_column(Text)
    readiness_score: Mapped[int | None] = mapped_column(Integer)
    readiness_breakdown: Mapped[dict | None] = mapped_column(JSONB)
    validation_report: Mapped[dict | None] = mapped_column(JSONB)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    airport = relationship("Airport", back_populates="versions", foreign_keys=[airport_id])
    packages: Mapped[list[MapPackage]] = relationship(back_populates="version", cascade="all, delete-orphan")


class MapPackage(Base, UuidPkMixin, TimestampMixin):
    """Downloadable offline package built from a published version."""

    __tablename__ = "map_packages"

    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False, index=True)
    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    format: Mapped[str] = mapped_column(String(20), nullable=False, default="json")
    schema_version: Mapped[str] = mapped_column(String(40), nullable=False, default="aeronav.map-package/1")
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    checksum: Mapped[str] = mapped_column(String(64), nullable=False)
    content: Mapped[dict] = mapped_column(JSONB, nullable=False)

    version: Mapped[MapVersion] = relationship(back_populates="packages")


class DataLicense(Base, TimestampMixin):
    __tablename__ = "data_licenses"

    id: Mapped[str] = mapped_column(String(60), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    url: Mapped[str | None] = mapped_column(String(300))
    commercial_use: Mapped[bool] = mapped_column(Boolean, nullable=False)
    redistribution: Mapped[bool] = mapped_column(Boolean, nullable=False)
    modification: Mapped[bool] = mapped_column(Boolean, nullable=False)
    attribution_required: Mapped[bool] = mapped_column(Boolean, nullable=False)
    share_alike: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    notes: Mapped[str | None] = mapped_column(Text)


class MapSource(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "map_sources"
    __table_args__ = (CheckConstraint(check_in("approval_status", APPROVAL_STATUSES), name="ck_map_sources_approval"),)

    ref: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    airport_id: Mapped[str | None] = mapped_column(ForeignKey("airports.id", ondelete="SET NULL"), index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    url: Mapped[str | None] = mapped_column(String(500))
    license_id: Mapped[str | None] = mapped_column(ForeignKey("data_licenses.id"))
    license_text: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    commercial_use: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    redistribution: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    modification: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    attribution_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    attribution_text: Mapped[str | None] = mapped_column(Text)
    acquired_at: Mapped[date | None] = mapped_column(Date)
    verified_at: Mapped[date | None] = mapped_column(Date)
    coverage: Mapped[str | None] = mapped_column(Text)
    completeness: Mapped[int | None] = mapped_column(Integer)
    accuracy: Mapped[str | None] = mapped_column(String(120))
    approval_status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    approved_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)

    license = relationship("DataLicense")


class DataImport(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "data_imports"
    __table_args__ = (CheckConstraint("status IN ('completed', 'failed', 'pending')", name="ck_data_imports_status"),)

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("map_versions.id", ondelete="SET NULL"))
    source_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_sources.id", ondelete="RESTRICT"), nullable=False)
    filename: Mapped[str] = mapped_column(String(300), nullable=False)
    format: Mapped[str] = mapped_column(String(30), nullable=False, default="geojson")
    mode: Mapped[str] = mapped_column(String(10), nullable=False, default="merge")
    feature_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="completed")
    warnings: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    details: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    source: Mapped[MapSource] = relationship()


__all__ = ["MapVersion", "MapPackage", "DataLicense", "MapSource", "DataImport", "Uuid"]
