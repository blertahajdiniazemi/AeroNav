"""Convert OpenStreetMap indoor data to the AeroNav GeoJSON import format (and optionally fetch it).

Examples (run from the repository root or backend/):

  python backend/scripts/osm_indoor_import.py --input overpass.json --out tia-indoor.geojson
  python backend/scripts/osm_indoor_import.py --fetch --iata TIA --out tia-indoor.geojson
  python backend/scripts/osm_indoor_import.py --fetch --bbox 41.410,19.710,41.420,19.725 --out out.geojson

The output is imported through the admin dashboard (Data imports) or POST /api/v1/admin/maps/import with
floorProperty=floorId and kindProperty=kind, after a data reviewer has registered and approved the
OpenStreetMap source (the registration payload is printed). OSM data is ODbL: keep the attribution.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.gis.osm_indoor import (  # noqa: E402
    DEFAULT_ENDPOINT,
    OSM_SOURCE_REGISTRATION,
    RADIUS_BY_SIZE_M,
    airport_coordinates,
    bbox_around,
    convert_overpass,
    fetch_overpass,
    overpass_query,
    registry_airport,
)


def bbox_for_iata(iata: str, radius_m: float | None) -> tuple[float, float, float, float]:
    try:
        airport = registry_airport(iata)
    except KeyError:
        raise SystemExit(f"{iata}: not in data/airports/airports.json") from None
    lat, lon = airport_coordinates(airport)
    return bbox_around(lat, lon, radius_m or RADIUS_BY_SIZE_M.get(str(airport.get("size")), 1200.0))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input", type=Path, help="Overpass JSON file to convert")
    parser.add_argument("--fetch", action="store_true", help="download the data from the Overpass API (needs --bbox or --iata)")
    parser.add_argument("--bbox", help="south,west,north,east in degrees")
    parser.add_argument("--iata", help="registry airport whose coordinates define the bounding box")
    parser.add_argument("--radius-m", type=float, default=None, help="half size of the bounding box around the airport coordinates (default by airport size: 800–3000 m)")
    parser.add_argument("--endpoint", default=DEFAULT_ENDPOINT)
    parser.add_argument("--out", type=Path, required=True, help="GeoJSON file for the admin import")
    parser.add_argument("--candidates", type=Path, help="GeoJSON file with gate / facility / entrance candidates (default: <out>.candidates.geojson)")
    parser.add_argument("--print-query", action="store_true", help="print the Overpass QL query and exit")
    args = parser.parse_args(argv)

    if args.fetch or args.print_query:
        if args.bbox:
            parts = [float(x) for x in args.bbox.split(",")]
            if len(parts) != 4:
                raise SystemExit("--bbox needs four numbers: south,west,north,east")
            bbox = (parts[0], parts[1], parts[2], parts[3])
        elif args.iata:
            bbox = bbox_for_iata(args.iata, args.radius_m)
        else:
            raise SystemExit("--fetch needs --bbox or --iata")
        query = overpass_query(*bbox)
        if args.print_query:
            print(query)
            return 0
        print(f"Fetching OpenStreetMap indoor data for bbox {bbox} from {args.endpoint} …", file=sys.stderr)
        data = fetch_overpass(query, args.endpoint)
        raw_path = args.out.with_suffix(".overpass.json")
        raw_path.write_text(json.dumps(data), encoding="utf-8")
        print(f"Raw Overpass answer kept for provenance: {raw_path}", file=sys.stderr)
    elif args.input:
        data = json.loads(args.input.read_text(encoding="utf-8"))
    else:
        raise SystemExit("pass --input <overpass.json> or --fetch")

    result = convert_overpass(data)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result.collection, ensure_ascii=False), encoding="utf-8")
    candidates_path = args.candidates or args.out.with_suffix(".candidates.geojson")
    candidates_path.write_text(json.dumps({"type": "FeatureCollection", "attribution": result.collection["attribution"], "features": result.candidates}, ensure_ascii=False), encoding="utf-8")

    print(json.dumps({"out": str(args.out), "candidates": str(candidates_path), "summary": result.summary, "warnings": result.warnings[:50], "warningCount": len(result.warnings)}, indent=2, ensure_ascii=False))
    print("\nRegister (and let a data reviewer approve) this source before importing:", file=sys.stderr)
    print(json.dumps(OSM_SOURCE_REGISTRATION, indent=2, ensure_ascii=False), file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
