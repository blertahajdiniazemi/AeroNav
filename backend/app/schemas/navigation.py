from __future__ import annotations

from typing import Literal

from pydantic import Field, model_validator

from app.schemas.common import CamelModel, LocalizedText
from app.schemas.map_package import Geometry

InstructionType = Literal[
    "depart", "straight", "turn_left", "turn_right", "slight_left", "slight_right", "sharp_left", "sharp_right",
    "u_turn", "elevator_up", "elevator_down", "escalator_up", "escalator_down", "stairs_up", "stairs_down",
    "security", "passport", "customs", "moving_walkway", "skybridge", "enter", "exit", "arrive",
]


class RouteEndpoint(CamelModel):
    node_id: str | None = None
    gate_code: str | None = None
    facility_id: str | None = None

    @model_validator(mode="after")
    def _one_of(self) -> RouteEndpoint:
        if not (self.node_id or self.gate_code or self.facility_id):
            raise ValueError("one of nodeId, gateCode or facilityId is required")
        return self


class RouteOptions(CamelModel):
    profile: Literal["fastest", "shortest"] = "fastest"
    wheelchair: bool = False
    avoid_stairs: bool = False
    avoid_escalators: bool = False
    elevators_only: bool = False
    walking_speed_mps: float | None = Field(default=None, gt=0.2, lt=3.0)


class RouteRequest(CamelModel):
    iata: str = Field(min_length=3, max_length=3)
    from_: RouteEndpoint = Field(alias="from")
    to: RouteEndpoint
    options: RouteOptions = Field(default_factory=RouteOptions)
    locale: Literal["en", "sq", "de"] | None = None


class CheckpointSummary(CamelModel):
    id: str
    type: str
    name: LocalizedText


class Instruction(CamelModel):
    type: InstructionType
    distance_m: float = 0
    floor_id: str
    node_id: str
    target_floor_id: str | None = None
    target: LocalizedText | None = None
    landmark: LocalizedText | None = None
    side: Literal["left", "right", "ahead"] | None = None
    checkpoint: CheckpointSummary | None = None
    text: str | None = None


class RouteResultModel(CamelModel):
    node_ids: list[str]
    edge_ids: list[str]
    distance_m: float
    duration_s: float
    floor_ids: list[str]
    floor_changes: int
    zones: list[str]
    checkpoints: list[CheckpointSummary]
    one_way: bool
    geometry: Geometry
    instructions: list[Instruction]


class StartInfo(CamelModel):
    kind: Literal["manual", "estimated", "detected"] = "manual"
    node_id: str


class RouteResponse(CamelModel):
    route: RouteResultModel
    start: StartInfo
    engine: str = "aeronav-python/1"
    map_version: str
