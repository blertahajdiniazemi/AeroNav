"""IATA BCBP parser: flight fields only, never the passenger name or PNR."""
from __future__ import annotations

import pytest

from app.services.bcbp import BoardingPassUnreadableError, julian_to_date, parse_bcbp

BARCODE = "M1DESMARAIS/LUC       EABC123 YULFRAAC 0834 226F001A0025 100"


def test_parse_extracts_flight_fields_only():
    parsed = parse_bcbp(BARCODE, year=2026)
    wire = parsed.model_dump_wire()
    assert wire["airline"] == "AC" and wire["flightNumber"] == "0834" and wire["flightDesignator"] == "AC834"
    assert wire["from"] == "YUL" and wire["to"] == "FRA" and wire["seat"] == "001A" and wire["sequence"] == 25
    assert wire["compartment"] == "F" and wire["julianDay"] == 226 and wire["date"] == "2026-08-14" and wire["legs"] == 1
    assert wire["format"] == "IATA BCBP M1"
    dumped = str(wire)
    assert "DESMARAIS" not in dumped and "ABC123" not in dumped
    assert not any(k.lower().startswith(("passenger_name", "name", "pnr", "booking")) for k in wire if k != "passengerStatus")


def test_parse_without_year_uses_current_year_and_tolerates_newlines():
    parsed = parse_bcbp(BARCODE + "\n")
    assert parsed.date is not None and parsed.date.endswith("-08-14") or parsed.date.endswith("-08-13")


@pytest.mark.parametrize("bad", ["", "hello", "M1" + "x" * 10, "X1DESMARAIS/LUC       EABC123 YULFRAAC 0834 226F001A0025 100"])
def test_unreadable_barcodes_raise(bad):
    with pytest.raises(BoardingPassUnreadableError) as exc:
        parse_bcbp(bad)
    assert exc.value.status_code == 422 and exc.value.code == "boardingPassUnreadable"


def test_julian_day_conversion():
    assert julian_to_date(1, 2026).isoformat() == "2026-01-01"
    assert julian_to_date(366, 2024).isoformat() == "2024-12-31"
    assert julian_to_date(366, 2026) is None and julian_to_date(0, 2026) is None
