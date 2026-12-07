"""Role-based access control. Roles form a hierarchy; partner roles sit beside each other."""
from __future__ import annotations

ROLE_LEVELS: dict[str, int] = {
    "passenger": 0,
    "commercial_partner": 10,
    "airport_partner": 10,
    "data_reviewer": 20,
    "gis_admin": 30,
    "super_admin": 40,
}

ROLE_NAMES: dict[str, str] = {
    "super_admin": "Super administrator",
    "gis_admin": "GIS administrator",
    "data_reviewer": "Data reviewer",
    "airport_partner": "Airport partner",
    "commercial_partner": "Commercial partner",
    "passenger": "Passenger",
}


def has_at_least(role: str, minimum: str) -> bool:
    return ROLE_LEVELS.get(role, -1) >= ROLE_LEVELS[minimum]


def is_allowed(role: str, *, minimum: str | None = None, allowed: set[str] | None = None) -> bool:
    if allowed and role in allowed:
        return True
    if minimum and has_at_least(role, minimum):
        return True
    return False
