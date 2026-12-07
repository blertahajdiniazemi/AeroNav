"""Flight information providers. The simulated provider is the default and is always labelled as such."""
from __future__ import annotations

import re
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Airport
from app.services.flights.aerodatabox import AeroDataBoxProvider
from app.services.flights.base import FlightProvider
from app.services.flights.simulated import SimulatedFlightProvider
from app.services.packages import get_published_package

FLIGHT_NUMBER_RE = re.compile(r"^([A-Z][A-Z0-9]|[0-9][A-Z])0*([0-9]{1,4})([A-Z]?)$")


def normalize_flight_number(raw: str) -> str | None:
    text = re.sub(r"\s+", "", (raw or "").upper())
    match = FLIGHT_NUMBER_RE.match(text)
    if not match:
        return None
    return f"{match.group(1)}{match.group(2)}{match.group(3)}"


def _demo_context(db: Session) -> tuple[list[tuple[str, str]], str, list[str]]:
    gates: list[tuple[str, str]] = []
    home = "DMO"
    for airport in db.scalars(select(Airport).where(Airport.fictional.is_(True)).order_by(Airport.iata)).all():
        published = get_published_package(db, airport)
        if published is None:
            continue
        content, _, _ = published
        gates = [(g.get("terminalId"), g.get("code")) for g in content.get("gates", []) if g.get("code")]
        home = airport.iata
        break
    destinations = list(db.scalars(select(Airport.iata).where(Airport.fictional.is_(False)).order_by(Airport.iata)).all())
    return gates, home, destinations


def get_flight_provider(db: Session) -> FlightProvider:
    settings = get_settings()
    if settings.flight_provider == "aerodatabox" and settings.aerodatabox_api_key:
        return AeroDataBoxProvider(settings.aerodatabox_api_key)
    gates, home, destinations = _demo_context(db)
    return SimulatedFlightProvider(gates=gates, home_iata=home, destinations=destinations)


__all__ = ["FlightProvider", "SimulatedFlightProvider", "AeroDataBoxProvider", "get_flight_provider", "normalize_flight_number", "date"]
