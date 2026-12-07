from __future__ import annotations

from datetime import date
from typing import Protocol

from app.schemas.flights import FlightInfo


class FlightProvider(Protocol):
    name: str
    data_mode: str

    def search(self, flight_number: str | None, flight_date: date) -> list[FlightInfo]: ...

    def get(self, flight_number: str, flight_date: date) -> FlightInfo | None: ...
