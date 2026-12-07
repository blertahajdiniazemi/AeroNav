"""Export the aeronav.map-package/1 JSON Schema from the Pydantic models to docs/schema/map-package.schema.json."""
from __future__ import annotations

import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import REPO_DIR  # noqa: E402
from app.schemas.map_package import MapPackage  # noqa: E402

OUTPUT = REPO_DIR / "docs" / "schema" / "map-package.schema.json"


def main() -> int:
    schema = MapPackage.model_json_schema(by_alias=True)
    schema = {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://aeronav.local/schema/map-package.schema.json",
        **schema,
        "title": "AeroNav map package (aeronav.map-package/1)",
        "description": "Generated from backend/app/schemas/map_package.py (mirror of frontend/src/lib/map-package/types.ts). Regenerate with `python backend/scripts/export_schema.py`.",
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(schema, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {OUTPUT} ({len(schema.get('$defs', {}))} definitions)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
