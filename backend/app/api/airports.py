"""Public airport registry and published map content."""
from __future__ import annotations

import orjson
from fastapi import APIRouter, Query, Request, Response

from app.api.deps import DbSession, airport_or_404, published_or_404
from app.schemas.airports import Coverage, CoverageCounts
from app.schemas.map_package import AirportRecord, Facility, Floor, Gate, LicensingInfo, Terminal
from app.services.registry import airport_to_record, list_airports, search_airports

router = APIRouter(prefix="/airports", tags=["airports"])
MAP_CACHE_CONTROL = "public, max-age=300"


@router.get("", response_model=list[AirportRecord], summary="List airport registry records")
def list_airports_endpoint(db: DbSession, country: str | None = Query(None, min_length=2, max_length=2), status: str | None = Query(None, max_length=40)) -> list[AirportRecord]:
    return [airport_to_record(a) for a in list_airports(db, country=country, status=status)]


@router.get("/search", response_model=list[AirportRecord], summary="Multilingual airport search")
def search_endpoint(db: DbSession, q: str = Query(..., min_length=1, max_length=80), locale: str | None = Query(None, max_length=5), limit: int = Query(20, ge=1, le=50)) -> list[AirportRecord]:
    return [airport_to_record(a) for a in search_airports(db, q, limit=limit)]


@router.get("/{iata}", response_model=AirportRecord)
def get_airport_endpoint(iata: str, db: DbSession) -> AirportRecord:
    return airport_to_record(airport_or_404(db, iata))


@router.get("/{iata}/coverage", response_model=Coverage)
def coverage_endpoint(iata: str, db: DbSession) -> Coverage:
    airport = airport_or_404(db, iata)
    record = airport_to_record(airport)
    counts = CoverageCounts()
    published = None if airport.published_version_id is None else published_or_404(db, airport)
    if published is not None:
        content = published[0]
        counts = CoverageCounts(**{k: len(content.get(k) or []) for k in ("terminals", "floors", "gates", "facilities", "nodes", "edges")})
    return Coverage(iata=airport.iata, mapping_status=record.mapping_status, navigation_available=record.navigation_available, map_version=record.map_version, last_verified_at=record.last_verified_at, licensing=record.licensing or LicensingInfo(status="not_applicable"), counts=counts, fictional=airport.fictional)


def _content(db, iata: str, key: str) -> list[dict]:
    airport = airport_or_404(db, iata)
    if airport.published_version_id is None:
        return []
    content, _, _ = published_or_404(db, airport)
    return list(content.get(key) or [])


@router.get("/{iata}/terminals", response_model=list[Terminal])
def terminals_endpoint(iata: str, db: DbSession) -> list[dict]:
    return _content(db, iata, "terminals")


@router.get("/{iata}/floors", response_model=list[Floor])
def floors_endpoint(iata: str, db: DbSession) -> list[dict]:
    return _content(db, iata, "floors")


@router.get("/{iata}/gates", response_model=list[Gate])
def gates_endpoint(iata: str, db: DbSession, terminal: str | None = Query(None), floor: str | None = Query(None)) -> list[dict]:
    gates = _content(db, iata, "gates")
    if terminal:
        gates = [g for g in gates if g.get("terminalId") == terminal]
    if floor:
        gates = [g for g in gates if g.get("floorId") == floor]
    return gates


@router.get("/{iata}/facilities", response_model=list[Facility])
def facilities_endpoint(iata: str, db: DbSession, category: str | None = Query(None), zone: str | None = Query(None), floor: str | None = Query(None), terminal: str | None = Query(None)) -> list[dict]:
    facilities = _content(db, iata, "facilities")
    if category:
        facilities = [f for f in facilities if f.get("category") == category]
    if zone:
        facilities = [f for f in facilities if f.get("zone") == zone]
    if floor:
        facilities = [f for f in facilities if f.get("floorId") == floor]
    if terminal:
        facilities = [f for f in facilities if f.get("terminalId") == terminal]
    return facilities


def package_response(content: dict, checksum: str, version: str, request: Request, *, attachment_name: str | None = None) -> Response:
    etag = f'"{checksum[:32]}"'
    headers = {"ETag": etag, "Cache-Control": MAP_CACHE_CONTROL, "X-AeroNav-Map-Version": version}
    if attachment_name:
        headers["Content-Disposition"] = f'attachment; filename="{attachment_name}"'
    if_none_match = request.headers.get("if-none-match")
    if if_none_match and etag in [tag.strip() for tag in if_none_match.split(",")]:
        return Response(status_code=304, headers=headers)
    return Response(content=orjson.dumps(content), media_type="application/json", headers=headers)


@router.get("/{iata}/map", summary="Published map package", responses={404: {"description": "mapUnavailable"}})
def map_endpoint(iata: str, db: DbSession, request: Request) -> Response:
    airport = airport_or_404(db, iata)
    content, checksum, version = published_or_404(db, airport)
    return package_response(content, checksum, version.version, request)
