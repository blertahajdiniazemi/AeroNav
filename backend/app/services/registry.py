"""Airport registry: ORM <-> AirportRecord conversion and multilingual, diacritic-insensitive search."""
from __future__ import annotations

import json
import re
import unicodedata
from functools import lru_cache

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Airport, MapVersion
from app.schemas.map_package import AirportRecord, LicensingInfo, SourceRef

_TRANSLIT = {"ß": "ss", "đ": "d", "Đ": "d", "ł": "l", "Ł": "l", "ø": "o", "Ø": "o", "æ": "ae", "Æ": "ae", "œ": "oe", "Œ": "oe", "ı": "i"}


def normalize_text(text: str) -> str:
    """Lower-case, strip diacritics (ë→e, ü→u, ç→c, š→s …) and punctuation so 'Vjenë', 'Wien' or 'München' match."""
    text = "".join(_TRANSLIT.get(ch, ch) for ch in text)
    text = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = re.sub(r"[^a-z0-9]+", " ", text.casefold())
    return text.strip()


@lru_cache
def load_aliases() -> dict[str, list[str]]:
    path = get_settings().data_dir / "airports" / "search-aliases.json"
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return {code.upper(): [normalize_text(a) for a in aliases] for code, aliases in data.get("aliases", {}).items()}


def airport_to_record(airport: Airport, version: MapVersion | None = None) -> AirportRecord:
    version = version if version is not None else airport.published_version
    if version is not None and version.status != "published":
        version = None
    coordinates = (airport.longitude, airport.latitude) if airport.longitude is not None and airport.latitude is not None else None
    sources: list[SourceRef] | None = None
    if version is not None:
        sources = [SourceRef.model_validate(s) for s in (version.package.get("version", {}).get("sources") or [])]
    verification = dict(airport.verification or {})
    if airport.sources:
        # Registry references (Wikipedia, Wikidata, regulators …) are not map data sources; expose them here.
        verification.setdefault("references", airport.sources)
    return AirportRecord(
        id=airport.id,
        iata=airport.iata,
        alternate_iata=list(airport.alternate_iata or []),
        icao=airport.icao,
        name=airport.name,
        local_name=airport.local_name,
        city=airport.city,
        country=airport.country,
        country_code=airport.country_code,
        coordinates=coordinates,
        timezone=airport.timezone or "UTC",
        website=airport.website,
        operator=airport.operator,
        terminals=list(airport.terminals or []),
        terminals_note=airport.terminals_note,
        mapping_status=airport.mapping_status,
        navigation_available=bool(airport.navigation_available and version is not None),
        fictional=airport.fictional,
        operating_status=airport.operating_status,
        size=airport.size,
        annual_passengers=airport.annual_passengers,
        map_version=version.version if version is not None else None,
        last_verified_at=airport.last_verified_at.isoformat() if airport.last_verified_at else None,
        licensing=LicensingInfo(status=airport.licensing_status, summary=airport.licensing_summary),
        notice=airport.notice,
        sources=sources,
        verification=verification or None,
    )


def get_airport(db: Session, ident: str) -> Airport | None:
    """Find an airport by id, IATA code or alternate IATA code (case-insensitive)."""
    ident = (ident or "").strip()
    if not ident:
        return None
    code = ident.upper()
    stmt = select(Airport).where(or_(Airport.id == ident, Airport.id == ident.lower(), Airport.iata == code, Airport.alternate_iata.contains([code])))
    return db.scalars(stmt).first()


def list_airports(db: Session, *, country: str | None = None, status: str | None = None) -> list[Airport]:
    stmt = select(Airport)
    if country:
        stmt = stmt.where(Airport.country_code == country.upper())
    if status:
        stmt = stmt.where(Airport.mapping_status == status)
    return list(db.scalars(stmt.order_by(Airport.name)).all())


def _score(airport: Airport, nq: str, aliases: list[str]) -> int:
    iata = airport.iata.lower()
    alternates = [x.lower() for x in (airport.alternate_iata or [])]
    if nq == iata or nq in alternates:
        return 100
    if airport.icao and nq == airport.icao.lower():
        return 95
    fields = {
        "city": normalize_text(airport.city or ""),
        "name": normalize_text(airport.name or ""),
        "local": normalize_text(airport.local_name or ""),
        "country": normalize_text(airport.country or ""),
    }
    best = 0
    for key, w_start, w_in in (("city", 90, 65), ("name", 85, 60), ("local", 85, 60), ("country", 45, 30)):
        value = fields[key]
        if not value:
            continue
        if value == nq:
            best = max(best, w_start + 5)
        elif value.startswith(nq):
            best = max(best, w_start)
        elif any(word.startswith(nq) for word in value.split()):
            best = max(best, w_start - 5)
        elif nq in value:
            best = max(best, w_in)
    for alias in aliases:
        if alias == nq:
            best = max(best, 88)
        elif alias.startswith(nq):
            best = max(best, 75)
        elif any(word.startswith(nq) for word in alias.split()):
            best = max(best, 70)
        elif nq in alias:
            best = max(best, 50)
    tokens = nq.split()
    if best == 0 and len(tokens) > 1:
        haystack = " ".join([*fields.values(), *aliases, iata])
        if all(token in haystack for token in tokens):
            best = 40
    if best and airport.navigation_available:
        best += 2
    return best


def search_airports(db: Session, query: str, *, limit: int = 20) -> list[Airport]:
    nq = normalize_text(query or "")
    if not nq:
        return []
    aliases = load_aliases()
    scored: list[tuple[int, Airport]] = []
    for airport in db.scalars(select(Airport)).all():
        score = _score(airport, nq, aliases.get(airport.iata.upper(), []))
        if score > 0:
            scored.append((score, airport))
    scored.sort(key=lambda item: (-item[0], item[1].name))
    return [airport for _, airport in scored[: max(1, min(limit, 50))]]
