"""Pydantic mirror of frontend/src/lib/map-package/types.ts — the `aeronav.map-package/1` format."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import Field, model_validator

from app.schemas.common import CamelModel, LocalizedText

LonLat = tuple[float, float]

MappingStatus = Literal[
    "fully_mapped_verified", "partially_mapped", "basic_information", "mapping_in_progress", "navigation_unavailable"
]
OperatingStatus = Literal["operational", "limited", "closed", "unverified", "fictional"]
AirportSize = Literal["small", "medium", "large", "hub"]
LicensingStatusLiteral = Literal["cleared", "pending", "blocked", "not_applicable"]
ZoneKind = Literal["landside", "airside", "airside_international", "arrivals", "arrivals_international", "restricted", "unknown"]
FeatureKind = Literal["building", "exterior", "restricted", "corridor", "checkpoint_area", "room", "wall", "void"]
FacilityCategory = Literal[
    "restaurant", "cafe", "fast_food", "duty_free", "fashion", "electronics", "shop", "pharmacy", "toilets", "baby_care",
    "family", "prayer_room", "smoking_area", "lounge", "charging", "atm", "currency_exchange", "medical", "information",
    "taxi", "train", "bus", "car_rental", "parking", "check_in", "self_check_in", "baggage_claim", "baggage_services",
]
FACILITY_CATEGORIES: tuple[str, ...] = FacilityCategory.__args__  # type: ignore[attr-defined]
CheckpointType = Literal["security", "passport", "customs"]
NodeType = Literal["corridor", "junction", "gate", "facility", "elevator", "escalator", "stairs", "checkpoint", "entrance", "landmark"]
EdgeType = Literal[
    "corridor", "door", "elevator", "escalator", "stairs", "moving_walkway", "skybridge", "shuttle",
    "security_checkpoint", "passport_control", "customs",
]
VERTICAL_EDGE_TYPES: frozenset[str] = frozenset({"elevator", "escalator", "stairs"})
CHECKPOINT_EDGE_TYPES: frozenset[str] = frozenset({"security_checkpoint", "passport_control", "customs"})


class Geometry(CamelModel):
    type: Literal["Point", "LineString", "Polygon", "MultiPolygon", "MultiLineString", "MultiPoint"]
    coordinates: Any


class SourceRef(CamelModel):
    id: str
    name: str
    url: str | None = None
    license: str
    commercial_use: bool
    redistribution: bool
    modification: bool
    attribution_required: bool
    attribution_text: str | None = None
    acquired_at: str | None = None
    verified_at: str | None = None
    coverage: str | None = None
    notes: str | None = None


class LicensingInfo(CamelModel):
    status: LicensingStatusLiteral
    summary: str | None = None


class AirportRecord(CamelModel):
    id: str
    iata: str = Field(min_length=3, max_length=3)
    alternate_iata: list[str] = Field(default_factory=list)
    icao: str | None = None
    name: str
    local_name: str | None = None
    city: str
    country: str
    country_code: str = Field(min_length=2, max_length=2)
    coordinates: LonLat | None = None
    timezone: str = "UTC"
    website: str | None = None
    operator: str | None = None
    terminals: list[str] = Field(default_factory=list)
    terminals_note: str | None = None
    mapping_status: MappingStatus = "basic_information"
    navigation_available: bool = False
    fictional: bool = False
    operating_status: OperatingStatus = "unverified"
    size: AirportSize | None = None
    annual_passengers: dict[str, Any] | None = None
    map_version: str | None = None
    last_verified_at: str | None = None
    licensing: LicensingInfo | None = None
    notice: LocalizedText | None = None
    sources: list[SourceRef] | None = None
    verification: dict[str, Any] | None = None


class MapVersionInfo(CamelModel):
    id: str
    version: str
    status: Literal["draft", "published", "rolled_back", "archived"]
    published_at: str | None = None
    changelog: str | None = None
    attribution: list[str] = Field(default_factory=list)
    sources: list[SourceRef] = Field(default_factory=list)


class Terminal(CamelModel):
    id: str
    code: str
    name: LocalizedText
    description: LocalizedText | None = None
    floor_ids: list[str] = Field(default_factory=list)
    bounds: tuple[LonLat, LonLat] | None = None


class Floor(CamelModel):
    id: str
    level: int
    code: str
    short_label: str
    name: LocalizedText
    ordinal: int


class SecurityZone(CamelModel):
    id: str
    floor_id: str
    terminal_id: str | None = None
    zone: ZoneKind
    name: LocalizedText
    geometry: Geometry


class MapFeatureProperties(CamelModel):
    model_config = CamelModel.model_config | {"extra": "allow"}

    kind: FeatureKind
    floor_id: str
    terminal_id: str | None = None
    zone: str | None = None
    name: LocalizedText | None = None
    category: str | None = None
    facility_id: str | None = None


class MapFeature(CamelModel):
    type: Literal["Feature"] = "Feature"
    properties: MapFeatureProperties
    geometry: Geometry
    id: str | int | None = None


class FeatureCollection(CamelModel):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[MapFeature] = Field(default_factory=list)


class Gate(CamelModel):
    id: str
    code: str
    terminal_id: str
    floor_id: str
    zone: ZoneKind
    coordinates: LonLat
    node_id: str
    status: Literal["open", "closed", "unknown"] = "open"


class OpeningHours(CamelModel):
    text: str


class Accessibility(CamelModel):
    wheelchair: Literal["yes", "no", "unknown"] = "unknown"


class Facility(CamelModel):
    id: str
    category: FacilityCategory
    name: LocalizedText
    description: LocalizedText | None = None
    terminal_id: str | None = None
    floor_id: str
    zone: ZoneKind
    coordinates: LonLat
    node_id: str
    opening_hours: OpeningHours | None = None
    contact: str | None = None
    website: str | None = None
    accessibility: Accessibility = Field(default_factory=Accessibility)
    source: str = ""
    verified_at: str | None = None
    sponsored: bool = False


class Checkpoint(CamelModel):
    id: str
    type: CheckpointType
    name: LocalizedText
    floor_id: str
    terminal_id: str | None = None
    from_zone: ZoneKind
    to_zone: ZoneKind
    coordinates: LonLat
    edge_ids: list[str] = Field(default_factory=list)


class NavNode(CamelModel):
    id: str
    floor_id: str
    terminal_id: str | None = None
    zone: ZoneKind
    coordinates: LonLat
    type: NodeType
    accessible: bool = True
    name: LocalizedText | None = None
    ref_id: str | None = None


class NavEdge(CamelModel):
    id: str
    from_node: str = Field(alias="from")
    to: str
    type: EdgeType
    distance_m: float = Field(ge=0)
    duration_s: float | None = None
    direction: Literal["both", "oneway"] = "both"
    accessible: bool = True
    status: Literal["open", "closed"] = "open"
    floor_ids: list[str] = Field(default_factory=list)
    checkpoint_id: str | None = None
    zone_transition: bool = False


class RoutingDefaults(CamelModel):
    walking_speed_mps: float = 1.25
    checkpoint_penalty_m: float = 300
    moving_walkway_factor: float = 1.6
    floor_change_nominal_m: float = 4.0


class CoordinateSystem(CamelModel):
    crs: str = "EPSG:4326"
    note: str | None = None


class MapPackage(CamelModel):
    schema_: Literal["aeronav.map-package/1"] = Field(alias="schema", default="aeronav.map-package/1")
    airport: AirportRecord
    version: MapVersionInfo
    coordinate_system: CoordinateSystem | None = None
    terminals: list[Terminal] = Field(default_factory=list)
    floors: list[Floor] = Field(default_factory=list)
    zones: list[SecurityZone] = Field(default_factory=list)
    features: FeatureCollection = Field(default_factory=FeatureCollection)
    gates: list[Gate] = Field(default_factory=list)
    facilities: list[Facility] = Field(default_factory=list)
    checkpoints: list[Checkpoint] = Field(default_factory=list)
    nodes: list[NavNode] = Field(default_factory=list)
    edges: list[NavEdge] = Field(default_factory=list)
    routing_defaults: RoutingDefaults = Field(default_factory=RoutingDefaults)

    @model_validator(mode="after")
    def _check_references(self) -> MapPackage:
        node_ids = {n.id for n in self.nodes}
        duplicates = len(node_ids) != len(self.nodes)
        if duplicates:
            raise ValueError("duplicate node ids in package")
        for e in self.edges:
            if e.from_node not in node_ids or e.to not in node_ids:
                raise ValueError(f"edge {e.id} references a missing node")
        floor_ids = {f.id for f in self.floors}
        for n in self.nodes:
            if n.floor_id not in floor_ids:
                raise ValueError(f"node {n.id} references unknown floor {n.floor_id}")
        return self

    def to_json_dict(self) -> dict[str, Any]:
        return self.model_dump(by_alias=True, mode="json")
