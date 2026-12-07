"""Convert OpenStreetMap indoor data to the AeroNav GeoJSON import format (and optionally fetch it).

Examples (run from the repository root or backend/):

  python backend/scripts/osm_indoor_import.py --input overpass.json --out tia-indoor.geojson
  python backend/scripts/osm_indoor_import.py --fetch --iata TIA --radius-m 900 --out tia-indoor.geojson
  python backend/scripts/osm_indoor_import.py --fetch --bbox 41.410,19.710,41.420,19.725 --out out.geojson

The output is imported through the admin dashboard (Data imports) or POST /api/v1/admin/maps/import with
floorProperty=floorId and kindProperty=kind, after a data reviewer has registered and approved the
OpenStreetMap source (the registration payload is printed). OSM data is ODbL: keep the attribution.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.parse
import urllib.request
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.gis.osm_indoor import OSM_SOURCE_REGISTRATION, convert_overpass, overpass_query  # noqa: E402

REPO_DIR = BACKEND_DIR.parent
DEFAULT_ENDPOINT = "https://overpass-api.de/api/interpreter"
USER_AGENT = "AeroNav-osm-indoor-import/0.1 (+https://www.openstreetmap.org/copyright)"


def bbox_for_iata(iata: str, radius_m: float) -> tuple[float, float, float, float]:
    registry = json.loads((REPO_DIR / "data" / "airports" / "airports.json").read_text(encoding="utf-8"))
    airports = registry["airports"] if isinstance(registry, dict) else registry
    for airport in airports:
        if str(airport.get("iata", "")).upper() != iata.upper():
            continue
        coords = airport.get("coordinates")
        if coords and len(coords) == 2:
            lon, lat = float(coords[0]), float(coords[1])
        elif airport.get("latitude") is not None and airport.get("longitude") is not None:
            lon, lat = float(airport["longitude"]), float(airport["latitude"])
        else:
            raise SystemExit(f"{iata}: the registry record has no coordinates; pass --bbox instead")
        dlat = radius_m / 111_320.0
        dlon = radius_m / (111_320.0 * max(math.cos(math.radians(lat)), 0.01))
        return (lat - dlat, lon - dlon, lat + dlat, lon + dlon)
    raise SystemExit(f"{iata}: not in data/airports/airports.json")


def fetch(query: str, endpoint: str) -> dict:
    body = urllib.parse.urlencode({"data": query}).encode()
    request = urllib.request.Request(endpoint, data=body, headers={"User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(request, timeout=240) as response:  # noqa: S310 - fixed https endpoint chosen by the operator
        return json.loads(response.read().decode("utf-8"))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input", type=Path, help="Overpass JSON file to convert")
    parser.add_argument("--fetch", action="store_true", help="download the data from the Overpass API (needs --bbox or --iata)")
    parser.add_argument("--bbox", help="south,west,north,east in degrees")
    parser.add_argument("--iata", help="registry airport whose coordinates define the bounding box")
    parser.add_argument("--radius-m", type=float, default=900.0, help="half size of the bounding box around the airport coordinates (default 900 m)")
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
        data = fetch(query, args.endpoint)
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
