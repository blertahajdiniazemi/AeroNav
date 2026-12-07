"""Survey OpenStreetMap indoor coverage for the registry airports (mapping research, Phase 2).

For every airport in data/airports/airports.json (or the ones given with --iata) one Overpass query is sent for
the bounding box around the airport (radius by airport size), the answer is converted with the OSM indoor
converter, and the resulting counts are written to data/airports/osm-indoor-coverage.json. The file holds
statistics only (no geometry); the raw answers and converted GeoJSON are kept in --work-dir for provenance.
Queries are sent one at a time with a pause (Overpass usage policy). ODbL: the file carries the attribution.

  python backend/scripts/survey_osm_indoor.py                      # all registry airports
  python backend/scripts/survey_osm_indoor.py --iata TIA PRN SKP   # a few
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.gis.osm_indoor import (  # noqa: E402
    DEFAULT_ENDPOINT,
    OSM_ATTRIBUTION,
    RADIUS_BY_SIZE_M,
    airport_coordinates,
    bbox_around,
    convert_overpass,
    fetch_overpass,
    overpass_query,
    registry_airports,
)

REPO_DIR = BACKEND_DIR.parent
DEFAULT_OUT = REPO_DIR / "data" / "airports" / "osm-indoor-coverage.json"
SCHEMA = "aeronav.osm-indoor-coverage/1"


def survey_entry(airport: dict[str, Any], data: dict[str, Any], bbox: tuple[float, float, float, float], radius_m: float) -> dict[str, Any]:
    result = convert_overpass(data)
    gates = [c for c in result.candidates if c["properties"]["candidate"] == "gate"]
    summary = result.summary
    return {
        "iata": airport["iata"],
        "fetchedAt": datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "bbox": [round(v, 6) for v in bbox],
        "radiusM": radius_m,
        "osmElements": len(data.get("elements", [])),
        "features": summary["features"],
        "featuresByKind": summary["featuresByKind"],
        "levels": list(summary["featuresByLevel"].keys()),
        "featuresByLevel": summary["featuresByLevel"],
        "candidates": summary["candidates"],
        "gatesWithCode": sum(1 for g in gates if g["properties"].get("code")),
        "gateCodes": sorted({g["properties"]["code"] for g in gates if g["properties"].get("code")})[:80],
        "suggestedOsmIndoorCoverage": summary["suggestedOsmIndoorCoverage"],
        "warningCount": len(result.warnings),
    }


def run_survey(airports: list[dict[str, Any]], fetcher: Callable[[str], dict[str, Any]], *, existing: dict[str, Any] | None = None, work_dir: Path | None = None, pause_s: float = 0.0, radius_override: float | None = None, sleep: Callable[[float], None] = time.sleep, log: Callable[[str], None] = lambda msg: None) -> dict[str, Any]:
    doc = existing or {}
    entries: dict[str, Any] = dict(doc.get("airports", {}))
    failures: dict[str, str] = dict(doc.get("failures", {}))
    for index, airport in enumerate(airports):
        iata = str(airport["iata"]).upper()
        try:
            lat, lon = airport_coordinates(airport)
        except ValueError as exc:
            failures[iata] = str(exc)
            continue
        radius = radius_override or RADIUS_BY_SIZE_M.get(str(airport.get("size")), 1200.0)
        bbox = bbox_around(lat, lon, radius)
        if index and pause_s:
            sleep(pause_s)
        log(f"{iata}: querying {radius:.0f} m around {lat:.4f}, {lon:.4f}")
        try:
            data = fetcher(overpass_query(*bbox))
        except Exception as exc:  # noqa: BLE001 - one failed airport must not stop the survey
            failures[iata] = f"{type(exc).__name__}: {exc}"[:300]
            log(f"{iata}: FAILED {failures[iata]}")
            continue
        if work_dir is not None:
            work_dir.mkdir(parents=True, exist_ok=True)
            (work_dir / f"{iata}.overpass.json").write_text(json.dumps(data), encoding="utf-8")
            result = convert_overpass(data)
            (work_dir / f"{iata}.geojson").write_text(json.dumps(result.collection, ensure_ascii=False), encoding="utf-8")
            (work_dir / f"{iata}.candidates.geojson").write_text(json.dumps({"type": "FeatureCollection", "attribution": OSM_ATTRIBUTION, "features": result.candidates}, ensure_ascii=False), encoding="utf-8")
        entries[iata] = survey_entry(airport, data, bbox, radius)
        failures.pop(iata, None)
        log(f"{iata}: {entries[iata]['features']} indoor features on {len(entries[iata]['levels'])} level(s), {entries[iata]['gatesWithCode']} gates with code → {entries[iata]['suggestedOsmIndoorCoverage']}")
    return {
        "schema": SCHEMA,
        "generatedAt": datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "attribution": OSM_ATTRIBUTION,
        "method": "One Overpass query per airport (indoor=*, aeroway=gate/terminal, door, entrance, level+amenity/shop/tourism, elevators, steps) for a square bounding box around the registry coordinates; converted with backend/app/gis/osm_indoor.py. Counts only; no geometry is stored here. The coverage value is a suggestion that a data reviewer confirms in the research dashboard.",
        "coverageRule": "none = no indoor polygons; good = at least 25 indoor polygons on at least 2 levels; otherwise partial",
        "airports": dict(sorted(entries.items())),
        "failures": dict(sorted(failures.items())),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--iata", nargs="*", help="only these airports (default: every registry airport)")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--work-dir", type=Path, default=None, help="keep raw Overpass answers and converted GeoJSON here (not committed)")
    parser.add_argument("--pause", type=float, default=5.0, help="seconds between two queries (default 5)")
    parser.add_argument("--radius-m", type=float, default=None, help="override the size-based radius for every airport")
    parser.add_argument("--endpoint", default=DEFAULT_ENDPOINT)
    args = parser.parse_args(argv)

    airports = registry_airports()
    if args.iata:
        wanted = {code.upper() for code in args.iata}
        airports = [a for a in airports if str(a["iata"]).upper() in wanted]
        missing = wanted - {str(a["iata"]).upper() for a in airports}
        if missing:
            raise SystemExit(f"not in the registry: {', '.join(sorted(missing))}")
    existing = json.loads(args.out.read_text(encoding="utf-8")) if args.out.exists() else None
    doc = run_survey(airports, lambda q: fetch_overpass(q, args.endpoint), existing=existing, work_dir=args.work_dir, pause_s=args.pause, radius_override=args.radius_m, log=lambda msg: print(msg, file=sys.stderr))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"out": str(args.out), "surveyed": len(doc["airports"]), "failed": doc["failures"]}, indent=2))
    return 1 if doc["failures"] and not doc["airports"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
