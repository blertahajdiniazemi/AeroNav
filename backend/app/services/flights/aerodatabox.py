"""AeroDataBox (RapidAPI) live flight provider. Skeleton: only enabled with FLIGHT_PROVIDER=aerodatabox and an API key."""
from __future__ import annotations

from datetime import date
from typing import Any

import httpx

from app.core.errors import FlightUnavailableError
from app.schemas.flights import FlightInfo

STATUS_MAP = {
    "Unknown": "unknown", "Expected": "scheduled", "EnRoute": "departed", "CheckIn": "scheduled", "Boarding": "boarding",
    "GateClosed": "boarding", "Departed": "departed", "Delayed": "delayed", "Approaching": "departed", "Arrived": "departed",
    "Canceled": "cancelled", "Diverted": "departed", "CanceledUncertain": "cancelled",
}


class AeroDataBoxProvider:
    name = "aerodatabox"
    data_mode = "live"

    def __init__(self, api_key: str, host: str = "aerodatabox.p.rapidapi.com", timeout: float = 8.0) -> None:
        self.api_key = api_key
        self.host = host
        self.timeout = timeout

    def _get(self, path: str) -> Any:
        headers = {"X-RapidAPI-Key": self.api_key, "X-RapidAPI-Host": self.host, "Accept": "application/json"}
        try:
            response = httpx.get(f"https://{self.host}{path}", headers=headers, timeout=self.timeout)
        except httpx.HTTPError as exc:
            raise FlightUnavailableError(details={"provider": self.name}) from exc
        if response.status_code == 204 or response.status_code == 404:
            return []
        if response.status_code >= 400:
            raise FlightUnavailableError(details={"provider": self.name, "status": response.status_code})
        return response.json()

    @staticmethod
    def _time(block: dict[str, Any] | None, key: str) -> str | None:
        if not block:
            return None
        value = block.get(key)
        if isinstance(value, dict):
            return value.get("utc") or value.get("local")
        return value

    def _parse(self, item: dict[str, Any]) -> FlightInfo:
        departure = item.get("departure") or {}
        arrival = item.get("arrival") or {}
        airline = (item.get("airline") or {}).get("iata") or (item.get("airline") or {}).get("name")
        return FlightInfo(
            flight_number=str(item.get("number", "")).replace(" ", ""),
            airline=airline,
            from_iata=(departure.get("airport") or {}).get("iata"),
            to_iata=(arrival.get("airport") or {}).get("iata"),
            scheduled_departure=self._time(departure, "scheduledTime"),
            estimated_departure=self._time(departure, "revisedTime") or self._time(departure, "predictedTime"),
            actual_departure=self._time(departure, "runwayTime"),
            scheduled_arrival=self._time(arrival, "scheduledTime"),
            terminal=departure.get("terminal"),
            gate=departure.get("gate"),
            previous_gate=None,
            status=STATUS_MAP.get(str(item.get("status")), "unknown"),
            boarding_time=None,
            provider=self.name,
            data_mode="live",
            last_updated=item.get("lastUpdatedUtc"),
        )

    def search(self, flight_number: str | None, flight_date: date) -> list[FlightInfo]:
        if not flight_number:
            return []
        data = self._get(f"/flights/number/{flight_number}/{flight_date.isoformat()}")
        return [self._parse(item) for item in (data or [])]

    def get(self, flight_number: str, flight_date: date) -> FlightInfo | None:
        results = self.search(flight_number, flight_date)
        return results[0] if results else None
