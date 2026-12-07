"""Airport registry plus the normalized, published map content tables."""
from __future__ import annotations

import uuid
from datetime import date

from geoalchemy2 import Geometry
from sqlalchemy import Boolean, CheckConstraint, Date, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import (
    EDGE_TYPES,
    LICENSING_STATUSES,
    MAPPING_STATUSES,
    NODE_TYPES,
    OPERATING_STATUSES,
    ZONE_KINDS,
    Base,
    TimestampMixin,
    UuidPkMixin,
    check_in,
)


class Airport(Base, TimestampMixin):
    __tablename__ = "airports"
    __table_args__ = (
        CheckConstraint(check_in("mapping_status", MAPPING_STATUSES), name="ck_airports_mapping_status"),
        CheckConstraint(check_in("operating_status", OPERATING_STATUSES), name="ck_airports_operating_status"),
        CheckConstraint(check_in("licensing_status", LICENSING_STATUSES), name="ck_airports_licensing_status"),
    )

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    iata: Mapped[str] = mapped_column(String(3), unique=True, nullable=False, index=True)
    alternate_iata: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    icao: Mapped[str | None] = mapped_column(String(4), index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    local_name: Mapped[str | None] = mapped_column(String(200))
    city: Mapped[str] = mapped_column(String(120), nullable=False)
    country: Mapped[str] = mapped_column(String(120), nullable=False)
    country_code: Mapped[str] = mapped_column(String(2), nullable=False, index=True)
    location = mapped_column(Geometry(geometry_type="POINT", srid=4326, spatial_index=True), nullable=True)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, default="UTC")
    website: Mapped[str | None] = mapped_column(String(300))
    operator: Mapped[str | None] = mapped_column(String(200))
    terminals: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    terminals_note: Mapped[str | None] = mapped_column(Text)
    mapping_status: Mapped[str] = mapped_column(String(40), nullable=False, default="basic_information")
    navigation_available: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    fictional: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    operating_status: Mapped[str] = mapped_column(String(20), nullable=False, default="unverified")
    size: Mapped[str | None] = mapped_column(String(10))
    annual_passengers: Mapped[dict | None] = mapped_column(JSONB)
    last_verified_at: Mapped[date | None] = mapped_column(Date)
    verification: Mapped[dict | None] = mapped_column(JSONB)
    sources: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    licensing_status: Mapped[str] = mapped_column(String(20), nullable=False, default="not_applicable")
    licensing_summary: Mapped[str | None] = mapped_column(Text)
    notice: Mapped[dict | None] = mapped_column(JSONB)
    published_version_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("map_versions.id", use_alter=True, name="fk_airports_published_version", ondelete="SET NULL")
    )

    published_version = relationship("MapVersion", foreign_keys=[published_version_id], post_update=True)
    versions = relationship("MapVersion", back_populates="airport", foreign_keys="MapVersion.airport_id", cascade="all, delete-orphan")


class _ContentMixin(UuidPkMixin, TimestampMixin):
    """Rows derived from a published map package. `ref` is the package-scoped id."""

    @classmethod
    def __declare_last__(cls) -> None:  # pragma: no cover
        pass


class Terminal(Base, _ContentMixin):
    __tablename__ = "terminals"
    __table_args__ = (UniqueConstraint("airport_id", "ref", name="uq_terminals_airport_ref"),)

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False)
    ref: Mapped[str] = mapped_column(String(80), nullable=False)
    code: Mapped[str] = mapped_column(String(20), nullable=False)
    name: Mapped[dict] = mapped_column(JSONB, nullable=False)
    description: Mapped[dict | None] = mapped_column(JSONB)
    floor_refs: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    bounds = mapped_column(Geometry(geometry_type="POLYGON", srid=4326, spatial_index=True), nullable=True)


class Floor(Base, _ContentMixin):
    __tablename__ = "floors"
    __table_args__ = (UniqueConstraint("airport_id", "ref", name="uq_floors_airport_ref"),)

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False)
    ref: Mapped[str] = mapped_column(String(80), nullable=False)
    level: Mapped[int] = mapped_column(Integer, nullable=False)
    code: Mapped[str] = mapped_column(String(20), nullable=False)
    short_label: Mapped[str] = mapped_column(String(10), nullable=False)
    name: Mapped[dict] = mapped_column(JSONB, nullable=False)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)


class SecurityZone(Base, _ContentMixin):
    __tablename__ = "security_zones"
    __table_args__ = (
        UniqueConstraint("airport_id", "ref", name="uq_security_zones_airport_ref"),
        CheckConstraint(check_in("zone", ZONE_KINDS), name="ck_security_zones_zone"),
    )

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False)
    ref: Mapped[str] = mapped_column(String(80), nullable=False)
    floor_ref: Mapped[str] = mapped_column(String(80), nullable=False)
    terminal_ref: Mapped[str | None] = mapped_column(String(80))
    zone: Mapped[str] = mapped_column(String(30), nullable=False)
    name: Mapped[dict] = mapped_column(JSONB, nullable=False)
    geom = mapped_column(Geometry(geometry_type="GEOMETRY", srid=4326, spatial_index=True), nullable=False)


class SecurityCheckpoint(Base, _ContentMixin):
    __tablename__ = "security_checkpoints"
    __table_args__ = (
        UniqueConstraint("airport_id", "ref", name="uq_security_checkpoints_airport_ref"),
        CheckConstraint("type IN ('security', 'passport', 'customs')", name="ck_security_checkpoints_type"),
    )

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False)
    ref: Mapped[str] = mapped_column(String(80), nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    name: Mapped[dict] = mapped_column(JSONB, nullable=False)
    floor_ref: Mapped[str] = mapped_column(String(80), nullable=False)
    terminal_ref: Mapped[str | None] = mapped_column(String(80))
    from_zone: Mapped[str] = mapped_column(String(30), nullable=False)
    to_zone: Mapped[str] = mapped_column(String(30), nullable=False)
    location = mapped_column(Geometry(geometry_type="POINT", srid=4326, spatial_index=True), nullable=False)
    edge_refs: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)


class FloorConnection(Base, _ContentMixin):
    __tablename__ = "floor_connections"
    __table_args__ = (UniqueConstraint("airport_id", "ref", name="uq_floor_connections_airport_ref"),)

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False)
    ref: Mapped[str] = mapped_column(String(160), nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    from_floor_ref: Mapped[str] = mapped_column(String(80), nullable=False)
    to_floor_ref: Mapped[str] = mapped_column(String(80), nullable=False)
    from_node_ref: Mapped[str] = mapped_column(String(160), nullable=False)
    to_node_ref: Mapped[str] = mapped_column(String(160), nullable=False)
    direction: Mapped[str] = mapped_column(String(10), nullable=False)
    accessible: Mapped[bool] = mapped_column(Boolean, nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False)
    duration_s: Mapped[float | None] = mapped_column(Float)


class MapGeometry(Base, _ContentMixin):
    __tablename__ = "map_geometries"

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    floor_ref: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    terminal_ref: Mapped[str | None] = mapped_column(String(80))
    zone: Mapped[str | None] = mapped_column(String(30))
    name: Mapped[dict | None] = mapped_column(JSONB)
    properties: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    geom = mapped_column(Geometry(geometry_type="GEOMETRY", srid=4326, spatial_index=True), nullable=False)


class AirportGate(Base, _ContentMixin):
    __tablename__ = "airport_gates"
    __table_args__ = (
        UniqueConstraint("airport_id", "code", name="uq_airport_gates_airport_code"),
        UniqueConstraint("airport_id", "ref", name="uq_airport_gates_airport_ref"),
        CheckConstraint("status IN ('open', 'closed', 'unknown')", name="ck_airport_gates_status"),
    )

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False)
    ref: Mapped[str] = mapped_column(String(80), nullable=False)
    code: Mapped[str] = mapped_column(String(10), nullable=False)
    terminal_ref: Mapped[str] = mapped_column(String(80), nullable=False)
    floor_ref: Mapped[str] = mapped_column(String(80), nullable=False)
    zone: Mapped[str] = mapped_column(String(30), nullable=False)
    location = mapped_column(Geometry(geometry_type="POINT", srid=4326, spatial_index=True), nullable=False)
    node_ref: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="open")


class FacilityCategory(Base, TimestampMixin):
    __tablename__ = "facility_categories"

    code: Mapped[str] = mapped_column(String(40), primary_key=True)
    label_key: Mapped[str] = mapped_column(String(120), nullable=False)
    icon: Mapped[str | None] = mapped_column(String(40))
    group: Mapped[str | None] = mapped_column(String(40))


class AirportFacility(Base, _ContentMixin):
    __tablename__ = "airport_facilities"
    __table_args__ = (
        UniqueConstraint("airport_id", "ref", name="uq_airport_facilities_airport_ref"),
        CheckConstraint("wheelchair IN ('yes', 'no', 'unknown')", name="ck_airport_facilities_wheelchair"),
    )

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False)
    ref: Mapped[str] = mapped_column(String(80), nullable=False)
    category: Mapped[str] = mapped_column(ForeignKey("facility_categories.code"), nullable=False, index=True)
    name: Mapped[dict] = mapped_column(JSONB, nullable=False)
    description: Mapped[dict | None] = mapped_column(JSONB)
    terminal_ref: Mapped[str | None] = mapped_column(String(80))
    floor_ref: Mapped[str] = mapped_column(String(80), nullable=False)
    zone: Mapped[str] = mapped_column(String(30), nullable=False)
    location = mapped_column(Geometry(geometry_type="POINT", srid=4326, spatial_index=True), nullable=False)
    node_ref: Mapped[str] = mapped_column(String(160), nullable=False)
    opening_hours: Mapped[dict | None] = mapped_column(JSONB)
    contact: Mapped[str | None] = mapped_column(String(200))
    website: Mapped[str | None] = mapped_column(String(300))
    wheelchair: Mapped[str] = mapped_column(String(10), nullable=False, default="unknown")
    source: Mapped[str | None] = mapped_column(String(120))
    verified_at: Mapped[date | None] = mapped_column(Date)
    sponsored: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    translations: Mapped[list[FacilityTranslation]] = relationship(back_populates="facility", cascade="all, delete-orphan")


class FacilityTranslation(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "facility_translations"
    __table_args__ = (UniqueConstraint("facility_id", "locale", name="uq_facility_translations_facility_locale"),)

    facility_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("airport_facilities.id", ondelete="CASCADE"), nullable=False, index=True)
    locale: Mapped[str] = mapped_column(String(5), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)

    facility: Mapped[AirportFacility] = relationship(back_populates="translations")


class NavigationNode(Base, _ContentMixin):
    __tablename__ = "navigation_nodes"
    __table_args__ = (
        UniqueConstraint("airport_id", "ref", name="uq_navigation_nodes_airport_ref"),
        CheckConstraint(check_in("type", NODE_TYPES), name="ck_navigation_nodes_type"),
        CheckConstraint(check_in("zone", ZONE_KINDS), name="ck_navigation_nodes_zone"),
    )

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False)
    ref: Mapped[str] = mapped_column(String(160), nullable=False)
    floor_ref: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    terminal_ref: Mapped[str | None] = mapped_column(String(80))
    zone: Mapped[str] = mapped_column(String(30), nullable=False)
    location = mapped_column(Geometry(geometry_type="POINT", srid=4326, spatial_index=True), nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    accessible: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    name: Mapped[dict | None] = mapped_column(JSONB)
    ref_id: Mapped[str | None] = mapped_column(String(80))


class NavigationEdge(Base, _ContentMixin):
    __tablename__ = "navigation_edges"
    __table_args__ = (
        UniqueConstraint("airport_id", "ref", name="uq_navigation_edges_airport_ref"),
        CheckConstraint(check_in("type", EDGE_TYPES), name="ck_navigation_edges_type"),
        CheckConstraint("direction IN ('both', 'oneway')", name="ck_navigation_edges_direction"),
        CheckConstraint("status IN ('open', 'closed')", name="ck_navigation_edges_status"),
        Index("ix_navigation_edges_airport_from", "airport_id", "from_ref"),
    )

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    map_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("map_versions.id", ondelete="CASCADE"), nullable=False)
    ref: Mapped[str] = mapped_column(String(340), nullable=False)
    from_ref: Mapped[str] = mapped_column(String(160), nullable=False)
    to_ref: Mapped[str] = mapped_column(String(160), nullable=False)
    type: Mapped[str] = mapped_column(String(30), nullable=False)
    distance_m: Mapped[float] = mapped_column(Float, nullable=False)
    duration_s: Mapped[float | None] = mapped_column(Float)
    direction: Mapped[str] = mapped_column(String(10), nullable=False)
    accessible: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="open")
    floor_refs: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    checkpoint_ref: Mapped[str | None] = mapped_column(String(80))
    zone_transition: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    geom = mapped_column(Geometry(geometry_type="LINESTRING", srid=4326, spatial_index=True), nullable=True)
