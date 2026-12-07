"""Deterministic simulated flights. Every result carries provider='simulated' and dataMode='simulated'."""
from __future__ import annotations

import hashlib
import random
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta

from app.schemas.flights import FlightInfo

STATUS_WEIGHTS = (("scheduled", 50), ("boarding", 15), ("delayed", 15), ("gate_changed", 10), ("departed", 10))
FALLBACK_DESTINATIONS = ("PRN", "TIA", "FRA", "MUC", "VIE", "ZRH", "BER", "LHR")


def _iso(value: datetime | None) -> str | None:
    return value.isoformat().replace("+00:00", "Z") if value else None


class SimulatedFlightProvider:
    name = "simulated"
    data_mode = "simulated"

    def __init__(self, gates: Sequence[tuple[str | None, str]] = (), home_iata: str = "DMO", destinations: Sequence[str] = ()) -> None:
        self.gates = [(t, c) for t, c in gates if c]
        self.home_iata = home_iata
        self.destinations = [d for d in destinations if d and d != home_iata] or list(FALLBACK_DESTINATIONS)

    def _rng(self, flight_number: str, flight_date: date) -> random.Random:
        digest = hashlib.sha256(f"{flight_number.upper()}|{flight_date.isoformat()}".encode()).hexdigest()
        return random.Random(int(digest[:16], 16))

    def build(self, flight_number: str, flight_date: date, now: datetime | None = None) -> FlightInfo:
        rng = self._rng(flight_number, flight_date)
        airline = flight_number[:2]
        scheduled = datetime(flight_date.year, flight_date.month, flight_date.day, rng.randint(6, 22), rng.choice(range(0, 60, 5)), tzinfo=UTC)
        terminal, gate = rng.choice(self.gates) if self.gates else (None, None)
        status = rng.choices([s for s, _ in STATUS_WEIGHTS], weights=[w for _, w in STATUS_WEIGHTS])[0]
        estimated = scheduled
        previous_gate = None
        if status == "delayed":
            estimated = scheduled + timedelta(minutes=rng.choice([15, 25, 40, 60]))
        if status == "gate_changed":
            alternatives = [c for t, c in self.gates if t == terminal and c != gate] or [c for _, c in self.gates if c != gate]
            if gate and alternatives:
                previous_gate, gate = gate, rng.choice(alternatives)
            else:
                status = "scheduled"  # a single-gate airport cannot change gates
        actual = estimated if status == "departed" else None
        destination = rng.choice(self.destinations)
        arrival = estimated + timedelta(minutes=rng.randint(60, 240))
        return FlightInfo(
            flight_number=flight_number,
            airline=airline,
            from_iata=self.home_iata,
            to_iata=destination,
            scheduled_departure=_iso(scheduled),
            estimated_departure=_iso(estimated),
            actual_departure=_iso(actual),
            scheduled_arrival=_iso(arrival),
            terminal=terminal,
            gate=gate,
            previous_gate=previous_gate,
            status=status,
            boarding_time=_iso(estimated - timedelta(minutes=40)),
            provider=self.name,
            data_mode="simulated",
            last_updated=_iso(now or datetime.now(UTC)),
        )

    def board(self, flight_date: date, count: int = 10) -> list[FlightInfo]:
        rng = self._rng("BOARD", flight_date)
        numbers = sorted({f"AN{rng.randint(100, 999)}" for _ in range(count * 2)})[:count]
        flights = [self.build(number, flight_date) for number in numbers]
        return sorted(flights, key=lambda f: f.scheduled_departure or "")

    def search(self, flight_number: str | None, flight_date: date) -> list[FlightInfo]:
        if flight_number:
            return [self.build(flight_number, flight_date)]
        return self.board(flight_date)

    def get(self, flight_number: str, flight_date: date) -> FlightInfo | None:
        return self.build(flight_number, flight_date)
