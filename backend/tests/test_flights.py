"""Simulated flight provider: deterministic and always labelled as simulated."""
from __future__ import annotations

from datetime import date

from app.services.flights import normalize_flight_number
from app.services.flights.simulated import SimulatedFlightProvider


def test_normalize_flight_number():
    assert normalize_flight_number("an 0123") == "AN123"
    assert normalize_flight_number("W6 4321") == "W64321"
    assert normalize_flight_number("lh1234a") == "LH1234A"
    assert normalize_flight_number("") is None and normalize_flight_number("A") is None and normalize_flight_number("AN12345") is None


def test_simulated_provider_is_deterministic_and_labelled():
    provider = SimulatedFlightProvider(gates=[("A", "A1"), ("A", "A2"), ("B", "B5")], home_iata="DMO", destinations=["PRN", "FRA"])
    first = provider.build("AN123", date(2026, 12, 7))
    second = provider.build("AN123", date(2026, 12, 7))
    assert first.model_dump_wire() | {"lastUpdated": None} == second.model_dump_wire() | {"lastUpdated": None}
    other_day = provider.build("AN123", date(2026, 12, 8))
    assert other_day.scheduled_departure != first.scheduled_departure or other_day.gate != first.gate or other_day.status != first.status
    for flight in (first, other_day, *provider.board(date(2026, 12, 7))):
        assert flight.data_mode == "simulated" and flight.provider == "simulated"
        assert flight.from_iata == "DMO" and flight.to_iata in ("PRN", "FRA")
        assert flight.gate in ("A1", "A2", "B5") and flight.terminal in ("A", "B")
        if flight.status == "gate_changed":
            assert flight.previous_gate and flight.previous_gate != flight.gate
        if flight.status == "delayed":
            assert flight.estimated_departure > flight.scheduled_departure
    assert provider.get("AN123", date(2026, 12, 7)).gate == first.gate
    assert len(provider.search(None, date(2026, 12, 7))) >= 5
