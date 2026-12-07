"""IATA Bar Coded Boarding Pass (BCBP, Resolution 792) parser for the mandatory 'M' items.

Privacy: the passenger name (positions 2–21) and the booking reference / PNR (positions 23–29) are
never read into a variable, returned or logged. Only flight-related items are extracted.
"""
from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from app.core.errors import AppError
from app.schemas.flights import BoardingPassParsed

BCBP_MIN_LENGTH = 58


class BoardingPassUnreadableError(AppError):
    status_code = 422
    code = "boardingPassUnreadable"


def _slice(raw: str, start: int, end: int) -> str | None:
    value = raw[start:end].strip()
    return value or None


def julian_to_date(julian_day: int, year: int) -> date | None:
    if not 1 <= julian_day <= 366:
        return None
    try:
        result = date(year, 1, 1) + timedelta(days=julian_day - 1)
    except (ValueError, OverflowError):
        return None
    return result if result.year == year else None


def parse_bcbp(barcode: str, year: int | None = None) -> BoardingPassParsed:
    raw = (barcode or "").replace("\r", "").replace("\n", "")
    if len(raw) < BCBP_MIN_LENGTH or raw[0] != "M" or not raw[1].isdigit():
        raise BoardingPassUnreadableError(details={"reason": "not an IATA BCBP 'M' format barcode"})
    legs = int(raw[1])
    # raw[2:22]  passenger name          -> intentionally skipped
    # raw[22]    electronic ticket flag   -> not needed
    # raw[23:30] operating carrier PNR    -> intentionally skipped
    from_iata = _slice(raw, 30, 33)
    to_iata = _slice(raw, 33, 36)
    airline = _slice(raw, 36, 39)
    flight_number = _slice(raw, 39, 44)
    julian_text = _slice(raw, 44, 47)
    compartment = _slice(raw, 47, 48)
    seat = _slice(raw, 48, 52)
    sequence_text = _slice(raw, 52, 57)
    passenger_status = _slice(raw, 57, 58)

    julian_day = int(julian_text) if julian_text and julian_text.isdigit() else None
    flight_date = julian_to_date(julian_day, year or datetime.now(UTC).year) if julian_day else None
    sequence = int(sequence_text) if sequence_text and sequence_text.isdigit() else None
    designator = None
    if airline and flight_number:
        designator = f"{airline}{flight_number.lstrip('0') or '0'}"
    return BoardingPassParsed(
        format="IATA BCBP M1" if legs == 1 else f"IATA BCBP M{legs}",
        legs=legs,
        airline=airline,
        flight_number=flight_number,
        flight_designator=designator,
        from_iata=from_iata,
        to_iata=to_iata,
        julian_day=julian_day,
        date=flight_date.isoformat() if flight_date else None,
        compartment=compartment,
        seat=seat,
        sequence=sequence,
        passenger_status=passenger_status,
    )
