from __future__ import annotations

from typing import Any, Literal

from pydantic import Field

from app.schemas.common import CamelModel, LocalizedText
from app.schemas.map_package import (
    Facility,
    FacilityCategory,
    Floor,
    Gate,
    LicensingStatusLiteral,
    MappingStatus,
    OperatingStatus,
    Terminal,
    ZoneKind,
)


class AirportCreate(CamelModel):
    id: str | None = Field(default=None, pattern=r"^[a-z0-9-]{2,40}$")
    iata: str = Field(min_length=3, max_length=3)
    alternate_iata: list[str] = Field(default_factory=list)
    icao: str | None = Field(default=None, min_length=4, max_length=4)
    name: str = Field(min_length=2, max_length=200)
    local_name: str | None = None
    city: str = Field(min_length=1, max_length=120)
    country: str = Field(min_length=1, max_length=120)
    country_code: str = Field(min_length=2, max_length=2)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    timezone: str = "UTC"
    website: str | None = None
    operator: str | None = None
    terminals: list[str] = Field(default_factory=list)
    mapping_status: MappingStatus = "basic_information"
    fictional: bool = False
    operating_status: OperatingStatus = "unverified"
    size: Literal["small", "medium", "large", "hub"] | None = None
    notice: LocalizedText | None = None


class AirportUpdate(CamelModel):
    iata: str | None = Field(default=None, min_length=3, max_length=3)
    alternate_iata: list[str] | None = None
    icao: str | None = None
    name: str | None = None
    local_name: str | None = None
    city: str | None = None
    country: str | None = None
    country_code: str | None = Field(default=None, min_length=2, max_length=2)
    latitude: float | None = None
    longitude: float | None = None
    timezone: str | None = None
    website: str | None = None
    operator: str | None = None
    terminals: list[str] | None = None
    mapping_status: MappingStatus | None = None
    fictional: bool | None = None
    operating_status: OperatingStatus | None = None
    size: Literal["small", "medium", "large", "hub"] | None = None
    notice: LocalizedText | None = None


class TerminalIn(CamelModel):
    id: str | None = None
    code: str
    name: LocalizedText
    description: LocalizedText | None = None
    floor_ids: list[str] = Field(default_factory=list)
    bounds: tuple[tuple[float, float], tuple[float, float]] | None = None


class FloorIn(CamelModel):
    id: str | None = None
    level: int
    code: str | None = None
    short_label: str | None = None
    name: LocalizedText | None = None
    ordinal: int | None = None


class GateIn(CamelModel):
    id: str | None = None
    code: str
    terminal_id: str
    floor_id: str
    zone: ZoneKind = "airside"
    coordinates: tuple[float, float]
    node_id: str | None = None
    status: Literal["open", "closed", "unknown"] = "open"
    connect_to_node_id: str | None = None


class FacilityIn(CamelModel):
    id: str | None = None
    category: FacilityCategory
    name: LocalizedText
    description: LocalizedText | None = None
    terminal_id: str | None = None
    floor_id: str
    zone: ZoneKind = "landside"
    coordinates: tuple[float, float]
    node_id: str | None = None
    opening_hours: dict[str, Any] | None = None
    contact: str | None = None
    website: str | None = None
    wheelchair: Literal["yes", "no", "unknown"] = "unknown"
    source: str = ""
    verified_at: str | None = None
    sponsored: bool = False
    connect_to_node_id: str | None = None


class SourceIn(CamelModel):
    ref: str | None = Field(default=None, pattern=r"^[a-zA-Z0-9_.-]{2,80}$")
    airport_id: str | None = None
    name: str = Field(min_length=2, max_length=200)
    url: str | None = None
    license_id: str | None = None
    license: str = Field(default="", max_length=120)
    commercial_use: bool = False
    redistribution: bool = False
    modification: bool = False
    attribution_required: bool = True
    attribution_text: str | None = None
    acquired_at: str | None = None
    verified_at: str | None = None
    coverage: str | None = None
    completeness: int | None = Field(default=None, ge=0, le=100)
    accuracy: str | None = None
    notes: str | None = None


class SourceUpdate(SourceIn):
    name: str | None = None  # type: ignore[assignment]
    approval_status: Literal["pending", "approved", "rejected"] | None = None


class SourceOut(CamelModel):
    id: str
    ref: str
    airport_id: str | None
    name: str
    url: str | None
    license_id: str | None
    license: str
    commercial_use: bool
    redistribution: bool
    modification: bool
    attribution_required: bool
    attribution_text: str | None
    acquired_at: str | None
    verified_at: str | None
    coverage: str | None
    completeness: int | None
    accuracy: str | None
    approval_status: str
    approved_at: str | None
    notes: str | None


class ValidateRequest(CamelModel):
    airport_id: str


class PublishRequest(CamelModel):
    airport_id: str
    version: str = Field(min_length=1, max_length=40, pattern=r"^[0-9A-Za-z.\-]+$")
    changelog: str | None = Field(default=None, max_length=4000)


class GenerateGraphRequest(CamelModel):
    """Semi-automatic routing graph from the draft's corridor polygons (see app.gis.graph_from_corridors)."""

    airport_id: str
    floor_ids: list[str] | None = None
    candidates: dict[str, Any] | None = Field(default=None, description="Optional GeoJSON FeatureCollection of gate/facility/entrance/door/connector candidates (OSM or IMDF converter output)")
    replace_generated: bool = True
    source_ref: str | None = Field(default=None, max_length=80, description="Source reference recorded on facilities created from candidates")
    max_edge_m: float = Field(default=25.0, ge=5, le=100)
    min_spur_m: float = Field(default=3.0, ge=0.5, le=20)


class RollbackRequest(CamelModel):
    airport_id: str
    version_id: str


class VersionOut(CamelModel):
    id: str
    airport_id: str
    version: str
    status: str
    changelog: str | None
    readiness_score: int | None
    readiness_breakdown: dict[str, Any] | None
    published_at: str | None
    created_at: str
    is_published: bool


class ResearchUpdate(CamelModel):
    public_map_available: bool | None = None
    osm_indoor_coverage: Literal["none", "partial", "good", "unknown"] | None = None
    mapped_gates: int | None = Field(default=None, ge=0)
    mapped_facilities: int | None = Field(default=None, ge=0)
    floor_plans_available: bool | None = None
    licensing_status: LicensingStatusLiteral | None = None
    routing_readiness: Literal["none", "preliminary", "validated", "unknown"] | None = None
    data_freshness: str | None = None
    estimated_effort: Literal["low", "medium", "high", "unknown"] | None = None
    publication_status: str | None = None
    passenger_demand: Literal["low", "medium", "high", "unknown"] | None = None
    development_priority: int | None = Field(default=None, ge=1, le=5)
    notes: str | None = None


class RoleUpdate(CamelModel):
    role: Literal["super_admin", "gis_admin", "data_reviewer", "airport_partner", "commercial_partner", "passenger"]


__all__ = [
    "AirportCreate", "AirportUpdate", "TerminalIn", "FloorIn", "GateIn", "FacilityIn", "SourceIn", "SourceUpdate", "SourceOut",
    "ValidateRequest", "PublishRequest", "RollbackRequest", "VersionOut", "ResearchUpdate", "RoleUpdate",
    "Terminal", "Floor", "Gate", "Facility",
]
