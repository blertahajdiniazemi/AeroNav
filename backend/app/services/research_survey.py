"""OpenStreetMap indoor coverage survey (data/airports/osm-indoor-coverage.json) for the research dashboard.

The file is written by backend/scripts/survey_osm_indoor.py and holds counts only: how many indoor features,
levels, gates with a code and facility candidates OpenStreetMap has around each registry airport, plus the
coverage value the counts suggest. A data reviewer confirms or overrides that value in the dashboard; the
survey never overwrites a reviewer's own entry.
"""
from __future__ import annotations

import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any

SURVEY_SCHEMA = "aeronav.osm-indoor-coverage/1"
COVERAGE_VALUES = ("none", "partial", "good")
log = logging.getLogger(__name__)


def survey_path(data_dir: Path) -> Path:
    return data_dir / "airports" / "osm-indoor-coverage.json"


@lru_cache(maxsize=4)
def _load(path: str, mtime_ns: int) -> dict[str, dict[str, Any]]:
    _ = mtime_ns  # part of the cache key: a rewritten file is read again
    try:
        doc = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        log.warning("cannot read %s: %s", path, exc)
        return {}
    if not isinstance(doc, dict) or doc.get("schema") != SURVEY_SCHEMA:
        log.warning("%s has an unexpected schema; ignored", path)
        return {}
    return {str(k).upper(): v for k, v in (doc.get("airports") or {}).items() if isinstance(v, dict)}


def load_osm_coverage_survey(data_dir: Path) -> dict[str, dict[str, Any]]:
    """Survey entries by IATA code; empty when the file is missing, unreadable or not yet surveyed."""
    path = survey_path(data_dir)
    if not path.exists():
        return {}
    return _load(str(path), path.stat().st_mtime_ns)


def survey_summary(entry: dict[str, Any] | None) -> dict[str, Any] | None:
    """The part of a survey entry the dashboard shows (camelCase, no geometry)."""
    if not entry:
        return None
    suggested = entry.get("suggestedOsmIndoorCoverage")
    return {
        "fetchedAt": entry.get("fetchedAt"),
        "radiusM": entry.get("radiusM"),
        "features": entry.get("features"),
        "levels": entry.get("levels") or [],
        "gatesWithCode": entry.get("gatesWithCode"),
        "candidates": entry.get("candidates"),
        "suggestedCoverage": suggested if suggested in COVERAGE_VALUES else None,
    }


__all__ = ["COVERAGE_VALUES", "SURVEY_SCHEMA", "load_osm_coverage_survey", "survey_path", "survey_summary"]
