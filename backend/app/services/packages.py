"""Map package helpers: skeleton packages, checksums and the normalized PostGIS content tables."""
from __future__ import annotations

import copy
import hashlib
import json
from datetime import date
from typing import Any

from geoalchemy2.shape import from_shape
from shapely.geometry import LineString, Point, box, shape
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import (
    Airport,
    AirportFacility,
    AirportGate,
    FacilityCategory,
    FacilityTranslation,
    Floor,
    FloorConnection,
    MapGeometry,
    MapVersion,
    NavigationEdge,
    NavigationNode,
    SecurityCheckpoint,
    SecurityZone,
    Terminal,
)
from app.models import MapPackage as MapPackageRow
from app.schemas.common import LOCALES
from app.schemas.map_package import FACILITY_CATEGORIES, VERTICAL_EDGE_TYPES, MapPackage, RoutingDefaults
from app.services.registry import airport_to_record

CONTENT_TABLES = (
    NavigationEdge, NavigationNode, AirportFacility, AirportGate, MapGeometry, FloorConnection,
    SecurityCheckpoint, SecurityZone, Floor, Terminal,
)

CATEGORY_GROUPS = {
    "restaurant": "food", "cafe": "food", "fast_food": "food",
    "duty_free": "shopping", "fashion": "shopping", "electronics": "shopping", "shop": "shopping", "pharmacy": "shopping",
    "toilets": "services", "baby_care": "services", "family": "services", "prayer_room": "services", "smoking_area": "services",
    "lounge": "services", "charging": "services", "atm": "services", "currency_exchange": "services", "medical": "services",
    "information": "services",
    "taxi": "transport", "train": "transport", "bus": "transport", "car_rental": "transport", "parking": "transport",
    "check_in": "airport", "self_check_in": "airport", "baggage_claim": "airport", "baggage_services": "airport",
}


def canonical_json(data: Any) -> bytes:
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def checksum(data: Any) -> str:
    return hashlib.sha256(canonical_json(data)).hexdigest()


def _iso_z(value) -> str | None:
    if value is None:
        return None
    text = value.isoformat() if hasattr(value, "isoformat") else str(value)
    return text.replace("+00:00", "Z")


def refresh_meta(package: dict[str, Any], airport: Airport, *, version: str, status: str, published_at=None, changelog: str | None = None) -> dict[str, Any]:
    """Return a validated copy of `package` whose airport record and version block mirror the registry row."""
    data = copy.deepcopy(package)
    info = dict(data.get("version") or {})
    info.update({
        "id": f"{airport.id}-{version}",
        "version": version,
        "status": status,
        "publishedAt": _iso_z(published_at),
        "changelog": changelog if changelog is not None else info.get("changelog"),
    })
    info.setdefault("attribution", [])
    info.setdefault("sources", [])
    record = airport_to_record(airport, version=None).model_dump(by_alias=True, mode="json")
    record["mapVersion"] = version if status == "published" else record.get("mapVersion")
    record["sources"] = info["sources"]
    record["navigationAvailable"] = bool(data.get("nodes") and data.get("edges")) if status == "published" else record["navigationAvailable"]
    data["airport"] = record
    data["version"] = info
    data.setdefault("schema", "aeronav.map-package/1")
    return MapPackage.model_validate(data).to_json_dict()


def empty_package(airport: Airport, version: str) -> dict[str, Any]:
    skeleton = {
        "schema": "aeronav.map-package/1",
        "airport": airport_to_record(airport, version=None).model_dump(by_alias=True, mode="json"),
        "version": {"id": f"{airport.id}-{version}", "version": version, "status": "draft", "publishedAt": None, "changelog": None, "attribution": [], "sources": []},
        "coordinateSystem": {"crs": "EPSG:4326", "note": None},
        "terminals": [], "floors": [], "zones": [],
        "features": {"type": "FeatureCollection", "features": []},
        "gates": [], "facilities": [], "checkpoints": [], "nodes": [], "edges": [],
        "routingDefaults": RoutingDefaults().model_dump(by_alias=True),
    }
    return MapPackage.model_validate(skeleton).to_json_dict()


def ensure_facility_categories(db: Session) -> None:
    existing = set(db.scalars(select(FacilityCategory.code)).all())
    for code in FACILITY_CATEGORIES:
        if code not in existing:
            db.add(FacilityCategory(code=code, label_key=f"facilities.categories.{code}", icon=code, group=CATEGORY_GROUPS.get(code)))
    db.flush()


def clear_normalized_tables(db: Session, airport_id: str) -> None:
    for model in CONTENT_TABLES:
        db.execute(delete(model).where(model.airport_id == airport_id))


def _point(lonlat) -> Any:
    return from_shape(Point(float(lonlat[0]), float(lonlat[1])), srid=4326)


def _parse_date(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _lt(text) -> dict | None:
    return text.model_dump(exclude_none=True) if text is not None else None


def populate_normalized_tables(db: Session, airport: Airport, version_row: MapVersion, pkg: MapPackage) -> None:
    """Rebuild every normalized content table for `airport` from a published package (idempotent)."""
    clear_normalized_tables(db, airport.id)
    ensure_facility_categories(db)
    aid, vid = airport.id, version_row.id
    nodes = {n.id: n for n in pkg.nodes}

    for t in pkg.terminals:
        bounds = None
        if t.bounds:
            (x1, y1), (x2, y2) = t.bounds
            bounds = from_shape(box(min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2)), srid=4326)
        db.add(Terminal(airport_id=aid, map_version_id=vid, ref=t.id, code=t.code, name=_lt(t.name), description=_lt(t.description), floor_refs=list(t.floor_ids), bounds=bounds))
    for f in pkg.floors:
        db.add(Floor(airport_id=aid, map_version_id=vid, ref=f.id, level=f.level, code=f.code, short_label=f.short_label, name=_lt(f.name), ordinal=f.ordinal))
    for z in pkg.zones:
        db.add(SecurityZone(airport_id=aid, map_version_id=vid, ref=z.id, floor_ref=z.floor_id, terminal_ref=z.terminal_id, zone=z.zone, name=_lt(z.name), geom=from_shape(shape(z.geometry.model_dump(by_alias=True)), srid=4326)))
    for c in pkg.checkpoints:
        db.add(SecurityCheckpoint(airport_id=aid, map_version_id=vid, ref=c.id, type=c.type, name=_lt(c.name), floor_ref=c.floor_id, terminal_ref=c.terminal_id, from_zone=c.from_zone, to_zone=c.to_zone, location=_point(c.coordinates), edge_refs=list(c.edge_ids)))
    for feat in pkg.features.features:
        props = feat.properties
        db.add(MapGeometry(airport_id=aid, map_version_id=vid, kind=props.kind, floor_ref=props.floor_id, terminal_ref=props.terminal_id, zone=props.zone, name=_lt(props.name), properties=props.model_dump(by_alias=True, exclude_none=True), geom=from_shape(shape(feat.geometry.model_dump(by_alias=True)), srid=4326)))
    for g in pkg.gates:
        db.add(AirportGate(airport_id=aid, map_version_id=vid, ref=g.id, code=g.code, terminal_ref=g.terminal_id, floor_ref=g.floor_id, zone=g.zone, location=_point(g.coordinates), node_ref=g.node_id, status=g.status))
    for fac in pkg.facilities:
        row = AirportFacility(
            airport_id=aid, map_version_id=vid, ref=fac.id, category=fac.category, name=_lt(fac.name), description=_lt(fac.description),
            terminal_ref=fac.terminal_id, floor_ref=fac.floor_id, zone=fac.zone, location=_point(fac.coordinates), node_ref=fac.node_id,
            opening_hours=fac.opening_hours.model_dump() if fac.opening_hours else None, contact=fac.contact, website=fac.website,
            wheelchair=fac.accessibility.wheelchair, source=fac.source or None, verified_at=_parse_date(fac.verified_at), sponsored=fac.sponsored,
        )
        for locale in LOCALES:
            name = getattr(fac.name, locale, None)
            if name:
                row.translations.append(FacilityTranslation(locale=locale, name=name, description=getattr(fac.description, locale, None) if fac.description else None))
        db.add(row)
    for n in pkg.nodes:
        db.add(NavigationNode(airport_id=aid, map_version_id=vid, ref=n.id, floor_ref=n.floor_id, terminal_ref=n.terminal_id, zone=n.zone, location=_point(n.coordinates), type=n.type, accessible=n.accessible, name=_lt(n.name), ref_id=n.ref_id))
    for e in pkg.edges:
        a, b = nodes[e.from_node], nodes[e.to]
        geom = from_shape(LineString([a.coordinates, b.coordinates]), srid=4326)
        db.add(NavigationEdge(airport_id=aid, map_version_id=vid, ref=e.id, from_ref=e.from_node, to_ref=e.to, type=e.type, distance_m=e.distance_m, duration_s=e.duration_s, direction=e.direction, accessible=e.accessible, status=e.status, floor_refs=list(e.floor_ids) or [a.floor_id, b.floor_id], checkpoint_ref=e.checkpoint_id, zone_transition=e.zone_transition, geom=geom))
        if e.type in VERTICAL_EDGE_TYPES:
            db.add(FloorConnection(airport_id=aid, map_version_id=vid, ref=e.id, type=e.type, from_floor_ref=a.floor_id, to_floor_ref=b.floor_id, from_node_ref=e.from_node, to_node_ref=e.to, direction=e.direction, accessible=e.accessible, status=e.status, duration_s=e.duration_s))
    db.flush()


def store_package_row(db: Session, airport: Airport, version_row: MapVersion, content: dict[str, Any]) -> MapPackageRow:
    payload = canonical_json(content)
    row = MapPackageRow(map_version_id=version_row.id, airport_id=airport.id, format="json", schema_version=content.get("schema", "aeronav.map-package/1"), size_bytes=len(payload), checksum=hashlib.sha256(payload).hexdigest(), content=content)
    db.add(row)
    db.flush()
    return row


def get_published_package(db: Session, airport: Airport) -> tuple[dict[str, Any], str, MapVersion] | None:
    """(package JSON, sha256 checksum, version row) for the airport's published version, or None."""
    if airport.published_version_id is None:
        return None
    version = db.get(MapVersion, airport.published_version_id)
    if version is None or version.status != "published":
        return None
    row = db.scalars(select(MapPackageRow).where(MapPackageRow.map_version_id == version.id).order_by(MapPackageRow.created_at.desc())).first()
    if row is not None:
        return row.content, row.checksum, version
    return version.package, checksum(version.package), version
