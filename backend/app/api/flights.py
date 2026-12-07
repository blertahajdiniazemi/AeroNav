"""Flight lookups. With the default simulated provider every answer is labelled dataMode='simulated'."""
from __future__ import annotations

from datetime import UTC, date, datetime

from fastapi import APIRouter, Query
from sqlalchemy import select

from app.api.deps import DbSession
from app.core.errors import FlightUnavailableError, InvalidRequestError
from app.models import Flight, FlightUpdate
from app.schemas.flights import FlightInfo
from app.services.flights import get_flight_provider, normalize_flight_number

router = APIRouter(prefix="/flights", tags=["flights"])


def _parse_date(value: str | None) -> date:
    if not value:
        return datetime.now(UTC).date()
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise InvalidRequestError("date must be an ISO date (YYYY-MM-DD).", details={"date": value}) from exc


def _dt(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def record_flight(db, info: FlightInfo, flight_date: date) -> None:
    """Upsert the flight row; keep a flight_updates trail when the gate or status changes."""
    row = db.scalars(select(Flight).where(Flight.flight_number == info.flight_number, Flight.flight_date == flight_date, Flight.provider == info.provider)).first()
    if row is None:
        row = Flight(flight_number=info.flight_number, flight_date=flight_date, provider=info.provider)
        db.add(row)
    else:
        if row.gate != info.gate:
            db.add(FlightUpdate(flight=row, kind="gate", previous_value=row.gate, new_value=info.gate, provider=info.provider))
        if row.status != info.status:
            db.add(FlightUpdate(flight=row, kind="status", previous_value=row.status, new_value=info.status, provider=info.provider))
    row.airline = info.airline
    row.departure_iata = info.from_iata
    row.arrival_iata = info.to_iata
    row.scheduled_departure = _dt(info.scheduled_departure)
    row.estimated_departure = _dt(info.estimated_departure)
    row.actual_departure = _dt(info.actual_departure)
    row.scheduled_arrival = _dt(info.scheduled_arrival)
    row.terminal = info.terminal
    row.gate = info.gate
    row.previous_gate = info.previous_gate
    row.status = info.status
    row.boarding_time = _dt(info.boarding_time)
    row.data_mode = info.data_mode
    row.last_updated = _dt(info.last_updated)
    row.raw = info.model_dump_wire()
    db.commit()


@router.get("/search", summary="Search flights by number and date")
def search_flights(db: DbSession, flightNumber: str | None = Query(None, alias="flightNumber", max_length=12), date_text: str | None = Query(None, alias="date")) -> list[dict]:
    flight_date = _parse_date(date_text)
    number = None
    if flightNumber:
        number = normalize_flight_number(flightNumber)
        if number is None:
            raise InvalidRequestError("flightNumber must look like AN123.", details={"flightNumber": flightNumber})
    provider = get_flight_provider(db)
    try:
        flights = provider.search(number, flight_date)
    except FlightUnavailableError:
        raise
    except Exception as exc:  # provider failure must never leak as a 500
        raise FlightUnavailableError(details={"provider": provider.name}) from exc
    for info in flights:
        record_flight(db, info, flight_date)
    return [f.model_dump_wire() for f in flights]


@router.get("/{flight_number}", summary="Single flight")
def get_flight(flight_number: str, db: DbSession, date_text: str | None = Query(None, alias="date")) -> dict:
    flight_date = _parse_date(date_text)
    number = normalize_flight_number(flight_number)
    if number is None:
        raise InvalidRequestError("flightNumber must look like AN123.", details={"flightNumber": flight_number})
    provider = get_flight_provider(db)
    try:
        info = provider.get(number, flight_date)
    except FlightUnavailableError:
        raise
    except Exception as exc:
        raise FlightUnavailableError(details={"provider": provider.name}) from exc
    if info is None:
        raise FlightUnavailableError(details={"flightNumber": number, "date": flight_date.isoformat()})
    record_flight(db, info, flight_date)
    return info.model_dump_wire()
