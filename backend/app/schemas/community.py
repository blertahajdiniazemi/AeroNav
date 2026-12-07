from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.schemas.common import CamelModel

ReportType = Literal[
    "wrong_gate_location", "outdated_floor_plan", "closed_facility", "new_facility", "wrong_directions",
    "closed_corridor", "accessibility_issue", "wrong_hours", "other",
]


class ReportCreate(CamelModel):
    iata: str = Field(min_length=3, max_length=3)
    type: ReportType
    description: str = Field(min_length=5, max_length=4000)
    target_type: Literal["gate", "facility", "route", "other"] = "other"
    target_id: str | None = Field(default=None, max_length=160)
    locale: Literal["en", "sq", "de"] = "en"


class ReportOut(CamelModel):
    id: str
    airport_id: str
    type: str
    description: str
    target_type: str
    target_id: str | None
    locale: str
    status: str
    created_at: str


class ModerationDecision(CamelModel):
    status: Literal["approved", "rejected", "needs_info", "in_review"]
    notes: str | None = Field(default=None, max_length=4000)
