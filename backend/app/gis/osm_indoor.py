"""OpenStreetMap indoor data (Simple Indoor Tagging) → the AeroNav GeoJSON import format.

OSM data is licensed under the ODbL (spec: "Comply with OpenStreetMap attribution and applicable ODbL
obligations"). This module only converts; it stamps the attribution on the output and the CLI prints
the source registration that a data reviewer must approve before anything can be imported.

Input: the JSON answer of the Overpass API (``[out:json]`` with ``out body geom;`` or plain ``out body;``).
Output: a FeatureCollection for ``import_geojson`` (polygons for building / corridor / room /
checkpoint_area, lines for walls, one feature per level) plus *candidates*: gates, facilities and
entrances as points, which the GeoJSON importer does not place automatically and which the map editor
offers to the GIS administrator instead.
"""
from __future__ import annotations

import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from shapely.geometry import LineString, MultiPolygon, Polygon, mapping
from shapely.ops import unary_union

OSM_ATTRIBUTION = "© OpenStreetMap contributors (ODbL 1.0) – https://www.openstreetmap.org/copyright"
DEFAULT_ENDPOINT = "https://overpass-api.de/api/interpreter"
USER_AGENT = "AeroNav-osm-indoor-import/0.2 (+https://www.openstreetmap.org/copyright)"
# half size of the bounding box around the registry coordinates, by airport size
RADIUS_BY_SIZE_M = {"small": 800.0, "medium": 1200.0, "large": 1800.0, "hub": 3000.0}
_CONNECTOR_ROOMS = {"stairs": "stairs", "staircase": "stairs", "steps": "stairs", "elevator": "elevator", "lift": "elevator", "escalator": "escalator"}
OSM_SOURCE_REGISTRATION: dict[str, Any] = {
    "name": "OpenStreetMap contributors",
    "url": "https://www.openstreetmap.org/copyright",
    "licenseId": "ODbL-1.0",
    "license": "ODbL-1.0",
    "commercialUse": True,
    "redistribution": True,
    "modification": True,
    "attributionRequired": True,
    "attributionText": "© OpenStreetMap contributors",
    "notes": "Open Database License: derived databases that are publicly used must be offered under the ODbL as well (share-alike). Check with legal before mixing with proprietary floor plans.",
}

# Simple Indoor Tagging → AeroNav feature kinds (polygons unless noted).
_INDOOR_KIND = {"corridor": "corridor", "area": "corridor", "room": "room", "level": "building", "wall": "wall"}
_CHECKPOINT_ROOMS = {"security_check", "security", "passport_control", "border_control", "customs", "immigration"}

# Facility candidates: OSM tag=value → AeroNav facility category (spec §5 facility list).
_FACILITY_TAGS: dict[tuple[str, str], str] = {
    ("amenity", "restaurant"): "restaurant", ("amenity", "cafe"): "cafe", ("amenity", "fast_food"): "fast_food", ("amenity", "bar"): "cafe",
    ("amenity", "toilets"): "toilets", ("amenity", "pharmacy"): "pharmacy", ("amenity", "atm"): "atm", ("amenity", "bank"): "atm",
    ("amenity", "bureau_de_change"): "currency_exchange", ("amenity", "place_of_worship"): "prayer_room", ("amenity", "smoking_area"): "smoking_area",
    ("amenity", "device_charging_station"): "charging", ("amenity", "lounge"): "lounge", ("amenity", "taxi"): "taxi", ("amenity", "car_rental"): "car_rental",
    ("amenity", "parking"): "parking", ("amenity", "bus_station"): "bus", ("amenity", "hospital"): "medical", ("amenity", "clinic"): "medical",
    ("amenity", "doctors"): "medical", ("amenity", "first_aid"): "medical", ("amenity", "baby_hatch"): "baby_care", ("amenity", "baggage_storage"): "baggage_services",
    ("amenity", "luggage_locker"): "baggage_services", ("amenity", "left_luggage"): "baggage_services",
    ("shop", "duty_free"): "duty_free", ("shop", "clothes"): "fashion", ("shop", "fashion"): "fashion", ("shop", "shoes"): "fashion", ("shop", "bag"): "fashion",
    ("shop", "jewelry"): "fashion", ("shop", "electronics"): "electronics", ("shop", "mobile_phone"): "electronics", ("shop", "computer"): "electronics",
    ("shop", "chemist"): "pharmacy", ("shop", "pharmacy"): "pharmacy",
    ("tourism", "information"): "information", ("information", "office"): "information", ("information", "desk"): "information",
    ("highway", "bus_stop"): "bus", ("railway", "station"): "train", ("railway", "halt"): "train", ("public_transport", "station"): "train",
    ("aeroway", "lounge"): "lounge", ("aeroway", "check-in"): "check_in", ("aeroway", "check_in"): "check_in", ("aeroway", "baggage_claim"): "baggage_claim",
    ("room", "toilets"): "toilets", ("room", "toilet"): "toilets", ("room", "prayer"): "prayer_room", ("room", "restaurant"): "restaurant", ("room", "cafe"): "cafe",
    ("room", "shop"): "shop", ("room", "lounge"): "lounge", ("room", "nursery"): "baby_care", ("room", "medical"): "medical", ("room", "information"): "information",
    ("room", "luggage"): "baggage_services", ("room", "baggage_claim"): "baggage_claim", ("room", "check_in"): "check_in", ("room", "smoking"): "smoking_area",
    ("baggage_claim", "yes"): "baggage_claim", ("duty_free", "yes"): "duty_free", ("baby_feeding", "yes"): "baby_care", ("changing_table", "yes"): "baby_care",
}
_LEVEL_TOKEN = re.compile(r"^\s*(-?\d+)\s*$")
_LEVEL_RANGE = re.compile(r"^\s*(-?\d+)\s*-\s*(-?\d+)\s*$")


@dataclass
class ConversionResult:
    collection: dict[str, Any]
    candidates: list[dict[str, Any]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    summary: dict[str, Any] = field(default_factory=dict)


def parse_levels(value: Any) -> tuple[list[int], str | None]:
    """OSM ``level=*``: ``0``, ``-1``, ``0;1``, ``0-2``. Half levels (``0.5``) are not representable and are skipped."""
    if value is None:
        return [], None
    text = str(value).strip()
    if not text:
        return [], None
    levels: list[int] = []
    for token in re.split(r"[;,]", text):
        if m := _LEVEL_TOKEN.match(token):
            levels.append(int(m.group(1)))
            continue
        if m := _LEVEL_RANGE.match(token):
            lo, hi = sorted((int(m.group(1)), int(m.group(2))))
            if hi - lo > 50:
                return [], f"level range '{token.strip()}' is implausible"
            levels.extend(range(lo, hi + 1))
            continue
        return [], f"level '{text}' is not a whole number (half levels are not supported)"
    return sorted(set(levels)), None


def facility_category(tags: dict[str, str]) -> str | None:
    for key in ("room", "amenity", "shop", "aeroway", "tourism", "information", "highway", "railway", "public_transport", "baggage_claim", "duty_free", "baby_feeding", "changing_table"):
        value = tags.get(key)
        if value is None:
            continue
        category = _FACILITY_TAGS.get((key, value.lower()))
        if category:
            return category
        if key == "shop":
            return "shop"
    return None


def kind_for(tags: dict[str, str]) -> str | None:
    indoor = tags.get("indoor", "").lower()
    if indoor == "room" and (tags.get("room", "").lower() in _CHECKPOINT_ROOMS or tags.get("aeroway", "").lower() in ("security", "security_check")):
        return "checkpoint_area"
    if indoor in _INDOOR_KIND:
        return _INDOOR_KIND[indoor]
    if indoor == "yes" and tags.get("area") == "yes":
        return "corridor"
    if tags.get("barrier", "").lower() == "wall" and tags.get("level") is not None:
        return "wall"
    if tags.get("aeroway", "").lower() == "terminal" and (tags.get("building") or tags.get("building:part")):
        return "building"
    return None


def connector_type(tags: dict[str, str]) -> tuple[str, str | None] | None:
    """(connector type, escalator direction up|down|None) for elevators, stairs and escalators; None otherwise."""
    highway = tags.get("highway", "").lower()
    if highway == "elevator" or tags.get("elevator", "").lower() == "yes" or tags.get("room", "").lower() in ("elevator", "lift"):
        return ("elevator", None)
    conveying = tags.get("conveying", "").lower()
    if highway == "steps" or tags.get("room", "").lower() in _CONNECTOR_ROOMS or tags.get("stairs", "").lower() == "yes":
        if highway == "steps" and conveying in ("yes", "forward", "backward", "reversible") or tags.get("room", "").lower() == "escalator":
            incline = tags.get("incline", "").lower()
            direction = None
            if conveying in ("forward", "backward") and incline in ("up", "down"):
                direction = incline if conveying == "forward" else ("down" if incline == "up" else "up")
            return ("escalator", direction)
        return ("stairs", None)
    return None


def _names(tags: dict[str, str]) -> dict[str, str]:
    out: dict[str, str] = {}
    if tags.get("name"):
        out["name"] = tags["name"]
    for loc in ("en", "sq", "de"):
        if tags.get(f"name:{loc}"):
            out[f"name:{loc}"] = tags[f"name:{loc}"]
    return out


def _ring(coords: list[tuple[float, float]]) -> list[tuple[float, float]] | None:
    if len(coords) < 3:
        return None
    if coords[0] != coords[-1]:
        coords = [*coords, coords[0]]
    return coords if len(coords) >= 4 else None


class _Geometry:
    """Resolves way / relation geometries from an Overpass answer (``out geom`` or node references)."""

    def __init__(self, elements: list[dict[str, Any]]) -> None:
        self.nodes: dict[int, tuple[float, float]] = {}
        self.ways: dict[int, dict[str, Any]] = {}
        for el in elements:
            if el.get("type") == "node" and "lon" in el and "lat" in el:
                self.nodes[int(el["id"])] = (float(el["lon"]), float(el["lat"]))
            elif el.get("type") == "way":
                self.ways[int(el["id"])] = el

    def way_coords(self, way: dict[str, Any]) -> list[tuple[float, float]]:
        if isinstance(way.get("geometry"), list):
            return [(float(p["lon"]), float(p["lat"])) for p in way["geometry"] if p and "lon" in p and "lat" in p]
        return [self.nodes[n] for n in way.get("nodes", []) if n in self.nodes]

    def polygon_from_way(self, way: dict[str, Any]) -> Polygon | None:
        ring = _ring(self.way_coords(way))
        if ring is None:
            return None
        poly = Polygon(ring)
        return poly if not poly.is_empty else None

    def line_from_way(self, way: dict[str, Any]) -> LineString | None:
        coords = self.way_coords(way)
        return LineString(coords) if len(coords) >= 2 else None

    def polygon_from_relation(self, rel: dict[str, Any]) -> Polygon | MultiPolygon | None:
        outers: list[Polygon] = []
        inners: list[Polygon] = []
        for member in rel.get("members", []):
            if member.get("type") != "way":
                continue
            way = {"geometry": member["geometry"]} if isinstance(member.get("geometry"), list) else self.ways.get(int(member.get("ref", -1)))
            if not way:
                continue
            ring = _ring(self.way_coords(way))
            if ring is None:
                continue
            (inners if member.get("role") == "inner" else outers).append(Polygon(ring))
        if not outers:
            return None
        shell = unary_union(outers)
        if inners:
            shell = shell.difference(unary_union(inners))
        if shell.is_empty or shell.geom_type not in ("Polygon", "MultiPolygon"):
            return None
        return shell


def _point_of(el: dict[str, Any], geometry: _Geometry) -> tuple[float, float] | None:
    if el.get("type") == "node":
        if "lon" in el and "lat" in el:
            return (float(el["lon"]), float(el["lat"]))
        return None
    if el.get("type") == "way":
        poly = geometry.polygon_from_way(el)
        if poly is not None:
            c = poly.representative_point()
            return (c.x, c.y)
        line = geometry.line_from_way(el)
        if line is not None:
            c = line.interpolate(0.5, normalized=True)
            return (c.x, c.y)
        return None
    if el.get("type") == "relation":
        poly = geometry.polygon_from_relation(el)
        if poly is not None:
            c = poly.representative_point()
            return (c.x, c.y)
    return None


def convert_overpass(data: dict[str, Any]) -> ConversionResult:
    elements = data.get("elements")
    if not isinstance(elements, list):
        raise ValueError("expected an Overpass JSON answer with an 'elements' list")
    geometry = _Geometry(elements)
    result = ConversionResult(collection={"type": "FeatureCollection", "attribution": OSM_ATTRIBUTION, "features": []})
    by_kind: Counter[str] = Counter()
    by_level: Counter[str] = Counter()
    for el in elements:
        tags: dict[str, str] = {k: str(v) for k, v in (el.get("tags") or {}).items()}
        if not tags:
            continue
        osm_id = f"{el.get('type')}/{el.get('id')}"
        levels, level_warning = parse_levels(tags.get("level"))
        if not levels and tags.get("min_level") is not None and tags.get("max_level") is not None:
            levels, level_warning = parse_levels(f"{tags['min_level']}-{tags['max_level']}")
        if level_warning:
            result.warnings.append(f"{osm_id}: {level_warning}")
        kind = kind_for(tags)
        category = facility_category(tags)
        names = _names(tags)

        # Candidates (points): gates, entrances, facilities and vertical connectors. They are never placed automatically.
        candidate_kind = None
        connector = connector_type(tags)
        if tags.get("aeroway", "").lower() == "gate":
            candidate_kind = "gate"
        elif connector is not None:
            candidate_kind = "connector"
        elif tags.get("entrance") or tags.get("door") and el.get("type") == "node" and tags.get("indoor") != "wall":
            candidate_kind = "entrance" if tags.get("entrance") else "door"
        elif category and kind != "checkpoint_area":
            candidate_kind = "facility"
        if candidate_kind:
            point = _point_of(el, geometry)
            if point is not None:
                candidate: dict[str, Any] = {"type": "Feature", "geometry": {"type": "Point", "coordinates": list(point)}, "properties": {"candidate": candidate_kind, "osmId": osm_id, **names}}
                if levels:
                    candidate["properties"]["levels"] = levels
                if candidate_kind == "gate":
                    candidate["properties"]["code"] = tags.get("ref") or tags.get("name") or ""
                if candidate_kind == "facility":
                    candidate["properties"]["category"] = category
                if candidate_kind == "connector" and connector is not None:
                    candidate["properties"]["connectorType"] = connector[0]
                    if connector[1]:
                        candidate["properties"]["direction"] = connector[1]
                    if len(levels) < 2:
                        result.warnings.append(f"{osm_id}: {connector[0]} with a single level tag; the editor needs to know which floors it connects")
                for key in ("wheelchair", "opening_hours", "operator", "brand", "website", "phone"):
                    if tags.get(key):
                        candidate["properties"][key] = tags[key]
                result.candidates.append(candidate)

        if kind is None or el.get("type") == "node":
            continue
        if not levels:
            if not level_warning:
                result.warnings.append(f"{osm_id}: {kind} without a 'level' tag was skipped")
            continue
        if kind == "wall":
            geom = geometry.line_from_way(el) if el.get("type") == "way" else None
        elif el.get("type") == "way":
            geom = geometry.polygon_from_way(el)
        else:
            geom = geometry.polygon_from_relation(el)
        if geom is None:
            result.warnings.append(f"{osm_id}: geometry could not be built")
            continue
        for level in levels:
            props: dict[str, Any] = {"kind": kind, "floorId": f"L{level}", "osmId": osm_id, **names}
            if category and kind in ("room", "corridor"):
                props["category"] = category
            if tags.get("wheelchair"):
                props["wheelchair"] = tags["wheelchair"]
            result.collection["features"].append({"type": "Feature", "properties": props, "geometry": mapping(geom)})
            by_kind[kind] += 1
            by_level[f"L{level}"] += 1

    polygons = sum(v for k, v in by_kind.items() if k != "wall")
    levels_found = sorted(by_level, key=lambda s: int(s[1:]))
    if polygons == 0:
        hint = "none"
    elif polygons >= 25 and len(levels_found) >= 2:
        hint = "good"
    else:
        hint = "partial"
    result.summary = {
        "features": len(result.collection["features"]),
        "featuresByKind": dict(sorted(by_kind.items())),
        "featuresByLevel": {k: by_level[k] for k in levels_found},
        "candidates": dict(Counter(c["properties"]["candidate"] for c in result.candidates)),
        "suggestedOsmIndoorCoverage": hint,
        "coverageRule": "none = no indoor polygons; good = at least 25 indoor polygons on at least 2 levels; otherwise partial. A human confirms this in the research dashboard.",
        "attribution": OSM_ATTRIBUTION,
    }
    return result


def overpass_query(south: float, west: float, north: float, east: float, timeout_s: int = 180) -> str:
    bbox = f"{south:.6f},{west:.6f},{north:.6f},{east:.6f}"
    return (
        f"[out:json][timeout:{timeout_s}];\n(\n"
        f'  nwr["indoor"]({bbox});\n  nwr["aeroway"="gate"]({bbox});\n  nwr["aeroway"="terminal"]({bbox});\n'
        f'  nwr["door"]({bbox});\n  nwr["entrance"]({bbox});\n  nwr["level"]["amenity"]({bbox});\n  nwr["level"]["shop"]({bbox});\n'
        f'  nwr["level"]["tourism"="information"]({bbox});\n  nwr["highway"="elevator"]({bbox});\n  nwr["highway"="steps"]["level"]({bbox});\n);\nout body geom;\n'
    )


def bbox_around(lat: float, lon: float, radius_m: float) -> tuple[float, float, float, float]:
    """(south, west, north, east) of the square with half size ``radius_m`` around a point."""
    dlat = radius_m / 110_574.0
    dlon = radius_m / (111_320.0 * max(math.cos(math.radians(lat)), 0.01))
    return (lat - dlat, lon - dlon, lat + dlat, lon + dlon)


def registry_airports(registry_path: Path | None = None) -> list[dict[str, Any]]:
    from app.config import REPO_DIR  # local import: keep this module importable without settings

    path = registry_path or (REPO_DIR / "data" / "airports" / "airports.json")
    data = json.loads(path.read_text(encoding="utf-8"))
    airports = data.get("airports", data) if isinstance(data, dict) else data
    return [a for a in airports if isinstance(a, dict) and a.get("iata")]


def registry_airport(iata: str, registry_path: Path | None = None) -> dict[str, Any]:
    for airport in registry_airports(registry_path):
        if str(airport.get("iata", "")).upper() == iata.upper():
            return airport
    raise KeyError(iata)


def airport_coordinates(airport: dict[str, Any]) -> tuple[float, float]:
    """(lat, lon) from a registry record (``latitude``/``longitude`` or ``coordinates`` [lon, lat])."""
    if airport.get("latitude") is not None and airport.get("longitude") is not None:
        return float(airport["latitude"]), float(airport["longitude"])
    coords = airport.get("coordinates")
    if coords and len(coords) == 2:
        return float(coords[1]), float(coords[0])
    raise ValueError(f"{airport.get('iata')}: the registry record has no coordinates")


def fetch_overpass(query: str, endpoint: str = DEFAULT_ENDPOINT, *, retries: int = 3, timeout_s: int = 240, sleep: Callable[[float], None] = time.sleep) -> dict[str, Any]:
    """POST a query to an Overpass API instance; retries on 429/504 honouring Retry-After (Overpass usage policy)."""
    body = urllib.parse.urlencode({"data": query}).encode()
    last: Exception | None = None
    for attempt in range(retries):
        request = urllib.request.Request(endpoint, data=body, headers={"User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded"})
        try:
            with urllib.request.urlopen(request, timeout=timeout_s) as response:  # noqa: S310 - fixed https endpoint chosen by the operator
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            last = exc
            if exc.code in (429, 504) and attempt < retries - 1:
                wait = exc.headers.get("Retry-After")
                sleep(float(wait) if wait and wait.isdigit() else 30.0 * (attempt + 1))
                continue
            raise
        except urllib.error.URLError as exc:
            last = exc
            if attempt < retries - 1:
                sleep(10.0 * (attempt + 1))
                continue
            raise
    raise RuntimeError(f"Overpass request failed: {last}")


__all__ = [
    "DEFAULT_ENDPOINT", "OSM_ATTRIBUTION", "OSM_SOURCE_REGISTRATION", "RADIUS_BY_SIZE_M", "USER_AGENT", "ConversionResult", "airport_coordinates", "bbox_around",
    "connector_type", "convert_overpass", "facility_category", "fetch_overpass", "kind_for", "overpass_query", "parse_levels", "registry_airport", "registry_airports",
]
