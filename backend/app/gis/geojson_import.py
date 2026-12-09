"""GeoJSON ingestion into a draft map package (spec §16).

Besides plain features, a collection may carry two foreign members. The IMDF converter (``app.gis.imdf``)
writes them; hand-made files may use them too:

* ``floors`` – ``[{id, level, ordinal?, code?, shortLabel?, name?}]``: the floors the features refer to. A
  declared floor is matched to the draft's floor on the same level; missing floors are created with the
  declared id, code, label and name.
* ``zones`` – ``[{floorId, zone, geometry, name?, terminalId?}]``: security zone polygons (landside, airside …).
  They are appended to the draft's zones (replace mode replaces the zones when the file carries any).

IMDF archives are converted by ``app.gis.imdf`` first; other formats are planned.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from shapely.geometry import MultiPolygon, Polygon, mapping, shape
from shapely.validation import make_valid

from app.core.i18n import localized
from app.schemas.map_package import FeatureKind, ZoneKind

FEATURE_KINDS: tuple[str, ...] = FeatureKind.__args__  # type: ignore[attr-defined]
ZONE_KINDS: tuple[str, ...] = ZoneKind.__args__  # type: ignore[attr-defined]


@dataclass
class ImportResult:
    package: dict[str, Any]
    imported: int = 0
    skipped: int = 0
    warnings: list[str] = field(default_factory=list)
    floors_created: list[str] = field(default_factory=list)
    zones_imported: int = 0
    floor_map: dict[str, str] = field(default_factory=dict)  # floor ids declared by the file → the draft's floor ids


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


def _attach_to_terminal(package: dict[str, Any], floor_id: str, terminal_id: str | None) -> None:
    """A created floor joins the import's terminal (or the only terminal) so that it is listed with it."""
    terminals = package.get("terminals") or []
    target = next((t for t in terminals if t.get("id") == terminal_id), None) if terminal_id else (terminals[0] if len(terminals) == 1 else None)
    if target is not None and floor_id not in target.setdefault("floorIds", []):
        levels = {f["id"]: f.get("level", 0) for f in package.get("floors", [])}
        target["floorIds"] = sorted([*target["floorIds"], floor_id], key=lambda fid: levels.get(fid, 0))


def _free_floor_id(floors: list[dict[str, Any]], wanted: str, level: int) -> str:
    taken = {f["id"] for f in floors}
    for candidate in (wanted, f"L{level}"):
        if candidate and candidate not in taken:
            return candidate
    n = 2
    while f"L{level}_{n}" in taken:
        n += 1
    return f"L{level}_{n}"


def _add_floor(package: dict[str, Any], result: ImportResult, level: int, *, floor_id: str | None = None, code: str | None = None, short_label: str | None = None, name: dict[str, str] | None = None, terminal_id: str | None = None) -> str:
    floors = package.setdefault("floors", [])
    fid = _free_floor_id(floors, floor_id or f"L{level}", level)
    floors.append({
        "id": fid, "level": level, "code": (code or fid)[:16], "shortLabel": (short_label or str(level))[:8],
        "name": name or localized("common.labels.level", level=level), "ordinal": level,
    })
    floors.sort(key=lambda f: f["level"])
    result.floors_created.append(fid)
    _attach_to_terminal(package, fid, terminal_id)
    return fid


def _resolve_floor(package: dict[str, Any], raw: Any, result: ImportResult, terminal_id: str | None = None) -> str | None:
    if raw is None:
        return None
    text = str(raw).strip()
    if text in result.floor_map:
        return result.floor_map[text]
    floors = package.setdefault("floors", [])
    for f in floors:
        if text in (f["id"], f.get("code"), str(f.get("level"))):
            return f["id"]
    try:
        level = int(float(text.replace("L", "").replace("l", "")))
    except ValueError:
        return None
    existing = next((f for f in floors if f.get("level") == level), None)
    if existing is not None:
        return existing["id"]
    return _add_floor(package, result, level, terminal_id=terminal_id)


def _text(value: Any) -> dict[str, str] | None:
    if isinstance(value, dict) and isinstance(value.get("en"), str) and value["en"].strip():
        return {k: v.strip() for k, v in value.items() if k in ("en", "sq", "de") and isinstance(v, str) and v.strip()}
    if isinstance(value, str) and value.strip():
        return {"en": value.strip()}
    return None


def _declared_floors(package: dict[str, Any], collection: dict[str, Any], result: ImportResult, terminal_id: str | None) -> None:
    """Reads the ``floors`` foreign member: maps each declared floor to the draft's floor on that level."""
    declared = collection.get("floors")
    if declared is None:
        return
    if not isinstance(declared, list):
        result.warnings.append("'floors' is not a list; it was ignored")
        return
    floors = package.setdefault("floors", [])
    for idx, entry in enumerate(declared):
        if not isinstance(entry, dict):
            result.warnings.append(f"floors[{idx}]: not an object, ignored")
            continue
        try:
            level = int(entry.get("level", entry.get("ordinal")))
        except (TypeError, ValueError):
            result.warnings.append(f"floors[{idx}]: no integer level, ignored")
            continue
        declared_id = str(entry.get("id") or f"L{level}").strip()[:32]
        existing = next((f for f in floors if f.get("level") == level), None)
        if existing is not None:
            result.floor_map[declared_id] = existing["id"]
            continue
        result.floor_map[declared_id] = _add_floor(
            package, result, level, floor_id=declared_id, code=str(entry.get("code") or "") or None,
            short_label=str(entry.get("shortLabel") or "") or None, name=_text(entry.get("name")), terminal_id=terminal_id,
        )


def _declared_zones(package: dict[str, Any], collection: dict[str, Any], result: ImportResult, mode: str, terminal_id: str | None) -> None:
    """Reads the ``zones`` foreign member into the draft's security zones."""
    declared = collection.get("zones")
    if declared is None:
        return
    if not isinstance(declared, list):
        result.warnings.append("'zones' is not a list; it was ignored")
        return
    existing = list(package.get("zones") or [])
    if mode == "replace" and declared and existing:
        result.warnings.append("replace mode removed existing zones")
        existing = []
    taken = {z.get("id") for z in existing}
    added: list[dict[str, Any]] = []
    for idx, entry in enumerate(declared):
        if not isinstance(entry, dict):
            result.warnings.append(f"zones[{idx}]: not an object, ignored")
            continue
        zone = entry.get("zone")
        if zone not in ZONE_KINDS:
            result.warnings.append(f"zones[{idx}]: unknown zone '{zone}' (use one of {', '.join(ZONE_KINDS)})")
            continue
        floor_id = _resolve_floor(package, entry.get("floorId"), result, terminal_id)
        if floor_id is None:
            result.warnings.append(f"zones[{idx}]: unknown floor")
            continue
        try:
            geom = shape(entry.get("geometry"))
        except Exception:
            result.warnings.append(f"zones[{idx}]: unreadable geometry")
            continue
        if not geom.is_valid:
            geom = make_valid(geom)
            if geom.geom_type == "GeometryCollection":
                parts = [g for g in geom.geoms if isinstance(g, Polygon | MultiPolygon)]
                geom = MultiPolygon([p for g in parts for p in (g.geoms if isinstance(g, MultiPolygon) else [g])]) if parts else geom
        if geom.is_empty or not isinstance(geom, Polygon | MultiPolygon):
            result.warnings.append(f"zones[{idx}]: a zone needs a polygon")
            continue
        n = len(existing) + len(added) + 1
        zone_id = f"zone_{floor_id}_{zone}_{n}"
        while zone_id in taken:
            n += 1
            zone_id = f"zone_{floor_id}_{zone}_{n}"
        taken.add(zone_id)
        added.append({
            "id": zone_id, "floorId": floor_id, "terminalId": entry.get("terminalId") or terminal_id, "zone": zone,
            "name": _text(entry.get("name")) or localized(f"map.zones.{zone}"), "geometry": mapping(geom),
        })
    package["zones"] = existing + added
    result.zones_imported += len(added)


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
    _declared_floors(package, collection, result, terminal_id)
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
        floor_id = _resolve_floor(package, props.get(floor_property, props.get("level")), result, terminal_id)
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
    _declared_zones(package, collection, result, mode, terminal_id)
    return result
