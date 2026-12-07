from __future__ import annotations

from typing import Literal

from app.schemas.common import CamelModel

FlightStatus = Literal["scheduled", "boarding", "delayed", "cancelled", "departed", "gate_changed", "unknown"]


class FlightInfo(CamelModel):
    flight_number: str
    airline: str | None
    from_iata: str | None
    to_iata: str | None
    scheduled_departure: str | None
    estimated_departure: str | None
    actual_departure: str | None
    scheduled_arrival: str | None
    terminal: str | None
    gate: str | None
    previous_gate: str | None
    status: FlightStatus
    boarding_time: str | None
    provider: str
    data_mode: Literal["live", "simulated"]
    last_updated: str | None

    def model_dump_wire(self) -> dict:
        data = self.model_dump(by_alias=True)
        data["from"] = data.pop("fromIata")
        data["to"] = data.pop("toIata")
        return data


class BoardingPassParseRequest(CamelModel):
    barcode: str
    year: int | None = None


class BoardingPassParsed(CamelModel):
    format: str
    legs: int
    airline: str | None
    flight_number: str | None
    flight_designator: str | None
    from_iata: str | None
    to_iata: str | None
    julian_day: int | None
    date: str | None
    compartment: str | None
    seat: str | None
    sequence: int | None
    passenger_status: str | None
    note: str = "Passenger name and booking reference are intentionally not extracted or stored."

    def model_dump_wire(self) -> dict:
        data = self.model_dump(by_alias=True)
        data["from"] = data.pop("fromIata")
        data["to"] = data.pop("toIata")
        return data
