from __future__ import annotations

from app.schemas.common import CamelModel
from app.schemas.map_package import LicensingInfo, MappingStatus


class CoverageCounts(CamelModel):
    terminals: int = 0
    floors: int = 0
    gates: int = 0
    facilities: int = 0
    nodes: int = 0
    edges: int = 0


class Coverage(CamelModel):
    iata: str
    mapping_status: MappingStatus
    navigation_available: bool
    map_version: str | None
    last_verified_at: str | None
    licensing: LicensingInfo | None
    counts: CoverageCounts
    fictional: bool
