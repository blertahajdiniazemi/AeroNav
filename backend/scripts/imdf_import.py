"""Convert an IMDF archive (Indoor Mapping Data Format 1.0.0) to the AeroNav GeoJSON import format.

Examples (run from the repository root or backend/):

  python backend/scripts/imdf_import.py --input venue-imdf.zip --out venue.geojson
  python backend/scripts/imdf_import.py --input ./unzipped-imdf-folder --out venue.geojson
  python backend/scripts/imdf_import.py --write-sample sample.zip      # the fictional test archive

The admin dashboard (Data imports) and POST /api/v1/admin/maps/import also accept the ZIP archive directly;
this script is for checking an export before it is uploaded, or for importing a converted file by hand
(floorProperty=floorId, kindProperty=kind). IMDF archives carry no licence: register the operator or map
provider as the source, with the terms agreed in writing, and let a data reviewer approve it before importing.
"""
from __future__ import annotations

import argparse
import io
import json
import sys
import zipfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.gis.imdf import ImdfError, convert_bytes  # noqa: E402
from app.gis.imdf_sample import build_sample_archive  # noqa: E402

SOURCE_REGISTRATION_TEMPLATE = {
    "name": "<airport operator or map provider> – IMDF export",
    "url": "<where the agreement or data portal can be found>",
    "licenseId": "<SPDX id, or LicenseRef-<agreement>>",
    "license": "<licence or agreement name, as signed>",
    "commercialUse": None,
    "redistribution": None,
    "modification": None,
    "attributionRequired": None,
    "attributionText": "<the attribution the licensor asks for>",
    "notes": "Every permission must be confirmed in writing; unknown permissions keep the source in review.",
}


def archive_bytes(path: Path) -> bytes:
    """Reads a ZIP archive, or zips an unzipped IMDF folder in memory."""
    if path.is_dir():
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
            for item in sorted(path.iterdir()):
                if item.is_file() and (item.suffix.lower() == ".geojson" or item.name.lower() == "manifest.json"):
                    zf.write(item, item.name)
        return buffer.getvalue()
    return path.read_bytes()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input", type=Path, help="IMDF ZIP archive, or a folder holding manifest.json and the *.geojson files")
    parser.add_argument("--out", type=Path, help="GeoJSON file for the admin import")
    parser.add_argument("--candidates", type=Path, help="GeoJSON file with gate / facility / entrance / door / connector candidates (default: <out>.candidates.geojson)")
    parser.add_argument("--write-sample", type=Path, metavar="ZIP", help="write the fictional sample archive (for tests and demos) and exit")
    args = parser.parse_args(argv)

    if args.write_sample:
        args.write_sample.parent.mkdir(parents=True, exist_ok=True)
        args.write_sample.write_bytes(build_sample_archive())
        print(f"Fictional IMDF sample written to {args.write_sample} (not a real airport).", file=sys.stderr)
        return 0
    if not args.input or not args.out:
        parser.error("--input and --out are required (or --write-sample)")

    try:
        result = convert_bytes(archive_bytes(args.input))
    except ImdfError as exc:
        raise SystemExit(f"{args.input}: {exc}") from None
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result.collection, ensure_ascii=False), encoding="utf-8")
    candidates_path = args.candidates or args.out.with_suffix(".candidates.geojson")
    candidates_path.write_text(json.dumps({"type": "FeatureCollection", "features": result.candidates}, ensure_ascii=False), encoding="utf-8")

    print(json.dumps({"out": str(args.out), "candidates": str(candidates_path), "summary": result.summary, "warnings": result.warnings[:50], "warningCount": len(result.warnings)}, indent=2, ensure_ascii=False))
    print("\nIMDF carries no licence. Register the supplier as a source (and let a data reviewer approve it) before importing:", file=sys.stderr)
    print(json.dumps(SOURCE_REGISTRATION_TEMPLATE, indent=2, ensure_ascii=False), file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
