"""Catalogue of real airport maps published on the internet (data/airports/map-sources.json).

The file is compiled from desk research: for every registry airport it lists where the operator (or a third party)
publishes terminal maps, what the site's terms say about reuse, open datasets about the terminals, Wikimedia Commons
diagrams and OpenStreetMap community notes. Nothing in it is imported into a map package: the links are references
for data reviewers (verification, licensing, partnership requests). Every entry carries the date it was checked.
"""
from __future__ import annotations

import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any

SOURCES_SCHEMA = "aeronav.airport-map-sources/1"
MAP_FORMATS = ("interactive", "pdf", "image", "app", "other")
REUSE_VALUES = ("allowed", "forbidden", "unclear")
CONFIDENCE_VALUES = ("high", "medium", "low")
log = logging.getLogger(__name__)


def sources_path(data_dir: Path) -> Path:
    return data_dir / "airports" / "map-sources.json"


@lru_cache(maxsize=4)
def _load(path: str, mtime_ns: int) -> dict[str, dict[str, Any]]:
    _ = mtime_ns  # part of the cache key: a rewritten file is read again
    try:
        doc = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        log.warning("cannot read %s: %s", path, exc)
        return {}
    if not isinstance(doc, dict) or doc.get("schema") != SOURCES_SCHEMA:
        log.warning("%s has an unexpected schema; ignored", path)
        return {}
    return {str(k).upper(): v for k, v in (doc.get("airports") or {}).items() if isinstance(v, dict)}


def load_map_sources(data_dir: Path) -> dict[str, dict[str, Any]]:
    """Catalogue entries by IATA code; empty when the file is missing, unreadable or of another schema."""
    path = sources_path(data_dir)
    if not path.exists():
        return {}
    return _load(str(path), path.stat().st_mtime_ns)


def _links(items: Any, keys: tuple[str, ...]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for item in items or []:
        if isinstance(item, dict) and isinstance(item.get("url"), str) and item["url"].startswith("https://"):
            out.append({key: item.get(key) for key in keys})
    return out


def sources_summary(entry: dict[str, Any] | None) -> dict[str, Any] | None:
    """The part of a catalogue entry the dashboard shows; unknown values are None, invalid enum values are dropped."""
    if not entry:
        return None
    terms = entry.get("termsOfUse") if isinstance(entry.get("termsOfUse"), dict) else None
    reuse = terms.get("reuse") if terms else None
    osm = entry.get("osmNotes") if isinstance(entry.get("osmNotes"), dict) else None
    confidence = entry.get("confidence")
    maps = _links(entry.get("officialMaps"), ("url", "title", "format", "terminals", "levels", "notes"))
    for item in maps:
        if item.get("format") not in MAP_FORMATS:
            item["format"] = "other"
    return {
        "checkedAt": entry.get("checkedAt"),
        "confidence": confidence if confidence in CONFIDENCE_VALUES else None,
        "operator": entry.get("operator"),
        "officialMaps": maps,
        "terms": {"url": terms.get("url"), "quote": terms.get("quote"), "reuse": reuse if reuse in REUSE_VALUES else None} if terms else None,
        "provider": entry.get("thirdPartyMapProvider"),
        "openData": _links(entry.get("openData"), ("url", "title", "licence", "format", "notes")),
        "commons": _links(entry.get("wikimediaCommons"), ("url", "title", "licence")),
        "osmNote": {"url": osm.get("url"), "summary": osm.get("summary")} if osm else None,
        "partnerContactPage": entry.get("partnerContactPage"),
    }


__all__ = ["CONFIDENCE_VALUES", "MAP_FORMATS", "REUSE_VALUES", "SOURCES_SCHEMA", "load_map_sources", "sources_path", "sources_summary"]
