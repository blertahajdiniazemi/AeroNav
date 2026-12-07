"""GeoJSON ingestion into a draft map package (spec §16). Other formats are planned."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from shapely.geometry import mapping, shape
from shapely.validation import make_valid

from app.core.i18n import localized
from app.schemas.map_package import FeatureKind

FEATURE_KINDS: tuple[str, ...] = FeatureKind.__args__  # type: ignore[attr-defined]


@dataclass
class ImportResult:
    package: dict[str, Any]
    imported: int = 0
    skipped: int = 0
    warnings: list[str] = field(default_factory=list)
    floors_created: list[str] = field(default_factory=list)


def _infer_kind(props: dict[str, Any], geom_type: str, kind_property: str) -> str | None:
    explicit = props.get(kind_property)
    if isinstance(explicit, str) and explicit in FEATURE_KINDS:
        return explicit
    indoor = str(props.get("indoor", "")).lower()
    if indoor in ("corridor", "area"):
        return "corridor"
    if indoor == "room":
        return "room"
    if indoor == "wall" or str(props.get("barrier", "")).lower() == "wall":
        return "wall"
    if props.get("building") or props.get("building:part"):
        return "building"
    if geom_type == "LineString" and props.get("wall"):
        return "wall"
    return None


def _resolve_floor(package: dict[str, Any], raw: Any, result: ImportResult) -> str | None:
    if raw is None:
        return None
    floors = package.setdefault("floors", [])
    text = str(raw).strip()
    for f in floors:
        if text in (f["id"], f.get("code"), str(f.get("level"))):
            return f["id"]
    try:
        level = int(float(text.replace("L", "").replace("l", "")))
    except ValueError:
        return None
    floor_id = f"L{level}"
    floors.append({
        "id": floor_id, "level": level, "code": floor_id, "shortLabel": str(level),
        "name": localized("common.labels.level", level=level), "ordinal": level,
    })
    floors.sort(key=lambda f: f["level"])
    result.floors_created.append(floor_id)
    return floor_id


def _name(props: dict[str, Any]) -> dict[str, str] | None:
    name = props.get("name")
    if isinstance(name, dict) and name.get("en"):
        return {k: v for k, v in name.items() if k in ("en", "sq", "de") and isinstance(v, str)}
    if isinstance(name, str) and name.strip():
        base = {"en": name.strip(), "sq": name.strip(), "de": name.strip()}
        for loc in ("en", "sq", "de"):
            v = props.get(f"name:{loc}")
            if isinstance(v, str) and v.strip():
                base[loc] = v.strip()
        return base
    return None


def import_geojson(package: dict[str, Any], collection: dict[str, Any], *, floor_property: str = "floorId", kind_property: str = "kind", mode: str = "merge", terminal_id: str | None = None) -> ImportResult:
    if collection.get("type") != "FeatureCollection" or not isinstance(collection.get("features"), list):
        raise ValueError("expected a GeoJSON FeatureCollection")
    result = ImportResult(package=package)
    features_out: list[dict[str, Any]] = [] if mode == "replace" else list(package.get("features", {}).get("features", []))
    if mode == "replace" and package.get("features", {}).get("features"):
        result.warnings.append("replace mode removed existing features")
    for idx, feat in enumerate(collection["features"]):
        props = dict(feat.get("properties") or {})
        geometry = feat.get("geometry")
        if not geometry:
            result.skipped += 1
            result.warnings.append(f"feature #{idx}: missing geometry")
            continue
        try:
            geom = shape(geometry)
        except Exception:
            result.skipped += 1
            result.warnings.append(f"feature #{idx}: unreadable geometry")
            continue
        if geom.is_empty:
            result.skipped += 1
            result.warnings.append(f"feature #{idx}: empty geometry")
            continue
        if not geom.is_valid:
            repaired = make_valid(geom)
            if repaired.is_empty or repaired.geom_type not in ("Polygon", "MultiPolygon", "LineString", "MultiLineString"):
                result.skipped += 1
                result.warnings.append(f"feature #{idx}: invalid geometry could not be repaired")
                continue
            geom = repaired
            result.warnings.append(f"feature #{idx}: invalid geometry was repaired")
        kind = _infer_kind(props, geom.geom_type, kind_property)
        if kind is None:
            result.skipped += 1
            result.warnings.append(f"feature #{idx}: unknown feature kind (set '{kind_property}' to one of {', '.join(FEATURE_KINDS)})")
            continue
        if kind == "wall" and geom.geom_type not in ("LineString", "MultiLineString"):
            geom = geom.boundary
        if kind != "wall" and geom.geom_type not in ("Polygon", "MultiPolygon"):
            result.skipped += 1
            result.warnings.append(f"feature #{idx}: {kind} requires a polygon geometry")
            continue
        floor_id = _resolve_floor(package, props.get(floor_property, props.get("level")), result)
        if floor_id is None:
            result.skipped += 1
            result.warnings.append(f"feature #{idx}: could not determine floor from property '{floor_property}'")
            continue
        out_props: dict[str, Any] = {"kind": kind, "floorId": floor_id}
        if terminal_id or props.get("terminalId"):
            out_props["terminalId"] = props.get("terminalId") or terminal_id
        if props.get("zone"):
            out_props["zone"] = props["zone"]
        name = _name(props)
        if name:
            out_props["name"] = name
        if props.get("category"):
            out_props["category"] = props["category"]
        if geom.geom_type == "MultiLineString":
            for line in geom.geoms:
                features_out.append({"type": "Feature", "properties": dict(out_props), "geometry": mapping(line)})
                result.imported += 1
            continue
        features_out.append({"type": "Feature", "properties": out_props, "geometry": mapping(geom)})
        result.imported += 1
    package["features"] = {"type": "FeatureCollection", "features": features_out}
    return result
