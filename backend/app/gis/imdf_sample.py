"""A small, clearly fictional IMDF 1.0.0 archive for tests, the smoke run and trying the import.

"AeroNav IMDF sample terminal (fictional)" has three levels (rail station, check-in and arrivals,
departures), a security checkpoint between pre- and post-security sections, a passport control, gates,
shops, a café, toilets, an elevator, an escalator and stairs. It sits about 200 m east of the fictional
demonstration airport, so that it can be imported into the demo draft without overlapping it. It is not a
real place and must never be imported under the name of a real airport.
"""
from __future__ import annotations

import io
import json
import math
import random
import zipfile
from typing import Any

SAMPLE_FILE_NAME = "aeronav-imdf-sample-fictional.zip"
ORIGIN = (0.0085, -0.0002)  # lon, lat of the sample's south-west corner, east of the demo airport
_M_PER_DEG_LAT = 110_574.0


def _lonlat(x: float, y: float) -> list[float]:
    lon0, lat0 = ORIGIN
    return [round(lon0 + x / (111_320.0 * math.cos(math.radians(lat0))), 9), round(lat0 + y / _M_PER_DEG_LAT, 9)]


def _box(x0: float, y0: float, x1: float, y1: float) -> dict[str, Any]:
    ring = [_lonlat(x0, y0), _lonlat(x1, y0), _lonlat(x1, y1), _lonlat(x0, y1), _lonlat(x0, y0)]
    return {"type": "Polygon", "coordinates": [ring]}


def _box_holes(box: tuple[float, float, float, float], holes: list[tuple[float, float, float, float]]) -> dict[str, Any]:
    """A rectangle with rectangular holes (holes clockwise, RFC 7946)."""
    outer = _box(*box)["coordinates"][0]
    rings = [outer]
    for x0, y0, x1, y1 in holes:
        rings.append([_lonlat(x0, y0), _lonlat(x0, y1), _lonlat(x1, y1), _lonlat(x1, y0), _lonlat(x0, y0)])
    return {"type": "Polygon", "coordinates": rings}


def _point(x: float, y: float) -> dict[str, Any]:
    return {"type": "Point", "coordinates": _lonlat(x, y)}


def _line(x0: float, y0: float, x1: float, y1: float) -> dict[str, Any]:
    return {"type": "LineString", "coordinates": [_lonlat(x0, y0), _lonlat(x1, y1)]}


def _labels(en: str, sq: str | None = None, de: str | None = None) -> dict[str, str]:
    out = {"en": en}
    if sq:
        out["sq"] = sq
    if de:
        out["de"] = de
    return out


class _Builder:
    def __init__(self) -> None:
        self.rng = random.Random(20261209)
        self.collections: dict[str, list[dict[str, Any]]] = {}
        self.ids: dict[str, str] = {}

    def uuid(self, feature_type: str, key: str) -> str:
        """Deterministic v4 UUID per feature (IMDF ids are unique across the whole archive)."""
        key = f"{feature_type}:{key}"
        if key not in self.ids:
            bits = self.rng.getrandbits(128)
            bits = (bits & ~(0xF000 << 64)) | (0x4000 << 64)  # version 4
            bits = (bits & ~(0xC000 << 48)) | (0x8000 << 48)  # RFC 4122 variant
            h = f"{bits:032x}"
            self.ids[key] = f"{h[:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:]}"
        return self.ids[key]

    def add(self, feature_type: str, key: str, geometry: dict[str, Any] | None, **props: Any) -> str:
        fid = self.uuid(feature_type, key)
        self.collections.setdefault(feature_type, []).append({"type": "Feature", "id": fid, "feature_type": feature_type, "geometry": geometry, "properties": props})
        return fid

    def ref(self, key: str, feature_type: str) -> dict[str, str]:
        return {"id": self.uuid(feature_type, key), "feature_type": feature_type}


def build_sample() -> dict[str, list[dict[str, Any]]]:
    """The sample's feature collections by feature type (deterministic ids)."""
    b = _Builder()
    address = b.add("address", "address", None, address="1 Sample Way (fictional)", unit=None, locality="Fictional City", province=None, country="XX", postal_code=None)
    b.add(
        "venue", "venue", _box(-10, -10, 110, 85), category="airport.intl", restriction=None,
        name=_labels("AeroNav IMDF sample terminal (fictional)", "Terminal shembull IMDF i AeroNav (fiktiv)", "AeroNav-IMDF-Beispielterminal (fiktiv)"),
        alt_name=None, hours=None, phone=None, website=None, display_point=_point(50, 40), address_id=address,
    )
    building = b.add("building", "building", None, name=_labels("Sample terminal (fictional)", "Terminal shembull (fiktiv)", "Beispielterminal (fiktiv)"), alt_name=None, category="unspecified", restriction=None, display_point=_point(50, 40), address_id=None)
    b.add("footprint", "footprint", _box(0, 0, 100, 75), category="ground", name=None, building_ids=[building])
    b.add("geofence", "geofence-terminal", _box(0, 0, 100, 75), category="terminal", restriction=None, name=_labels("Sample terminal (fictional)"), alt_name=None, correlation_id=None, display_point=_point(50, 40), building_ids=[building], level_ids=None, parents=None)

    levels = {
        -1: (_labels("Rail station", "Stacioni i trenit", "Bahnhof"), "-1", "transit", _box(0, 0, 100, 60)),
        0: (_labels("Arrivals and check-in", "Mbërritjet dhe check-in", "Ankunft und Check-in"), "0", "unspecified", _box(0, 0, 100, 60)),
        1: (_labels("Departures", "Nisjet", "Abflug"), "1", "departures", _box(0, 30, 100, 75)),
    }
    for ordinal, (name, short, category, geom) in levels.items():
        b.add("level", f"level{ordinal}", geom, category=category, restriction=None, outdoor=False, ordinal=ordinal, name=name, short_name={"en": short}, display_point=None, address_id=None, building_ids=[building])
    lv = {o: b.uuid("level", f"level{o}") for o in levels}

    def unit(key: str, ordinal: int, box: tuple[float, float, float, float], category: str, name: dict[str, str] | None = None, *, holes: list[tuple[float, float, float, float]] | None = None, **extra: Any) -> str:
        x0, y0, x1, y1 = box
        point = extra.pop("point", ((x0 + x1) / 2, (y0 + y1) / 2))
        return b.add("unit", key, _box_holes(box, holes) if holes else _box(*box), category=category, restriction=extra.pop("restriction", None), accessibility=extra.pop("accessibility", None), name=name, alt_name=None, level_id=lv[ordinal], display_point=_point(*point))

    def opening(key: str, ordinal: int, line: tuple[float, float, float, float], category: str = "pedestrian", name: dict[str, str] | None = None, **extra: Any) -> str:
        x0, y0, x1, y1 = line
        return b.add("opening", key, _line(*line), category=category, accessibility=extra.get("accessibility"), access_control=extra.get("access_control"), door=extra.get("door"), name=name, alt_name=None, display_point=_point((x0 + x1) / 2, (y0 + y1) / 2), level_id=lv[ordinal])

    def amenity(key: str, xy: tuple[float, float], category: str, units: list[str], name: dict[str, str] | None = None, **extra: Any) -> str:
        return b.add("amenity", key, _point(*xy), category=category, accessibility=extra.get("accessibility"), name=name, alt_name=extra.get("alt_name"), hours=extra.get("hours"), phone=None, website=extra.get("website"), unit_ids=units, address_id=None, correlation_id=None)

    def section(key: str, ordinal: int, box: tuple[float, float, float, float], category: str, name: dict[str, str] | None = None) -> str:
        x0, y0, x1, y1 = box
        return b.add("section", key, _box(*box), category=category, restriction=None, accessibility=None, name=name, alt_name=None, display_point=_point((x0 + x1) / 2, (y0 + y1) / 2), level_id=lv[ordinal], address_id=None, correlation_id=None, parents=None)

    def occupant(key: str, unit_key: str, xy: tuple[float, float], category: str, name: dict[str, str], **extra: Any) -> None:
        anchor = b.add("anchor", f"anchor-{key}", _point(*xy), address_id=None, unit_id=b.uuid("unit", unit_key))
        b.add("occupant", f"occupant-{key}", None, name=name, category=category, anchor_id=anchor, hours=extra.get("hours"), phone=None, website=extra.get("website"), validity=None, correlation_id=None)

    # geometry shared between levels (local metres, x east, y north)
    station_lift = (90, 20, 94, 24)  # landside elevator: rail station ↔ check-in hall
    airside_lift = (70, 55, 74, 59)  # airside elevator: airside hall ↔ departures
    escalator = (60, 38, 64, 48)
    stairs = (20, 38, 26, 46)

    # rail station (level -1): landside
    platform = unit("platform", -1, (0, 0, 100, 15), "platform", _labels("Platform 1", "Platforma 1", "Gleis 1"))
    unit("station-hall", -1, (60, 15, 100, 30), "walkway", _labels("Station hall", "Salla e stacionit", "Bahnhofshalle"), holes=[station_lift], point=(70, 25))
    unit("station-staff-w", -1, (0, 15, 60, 60), "nonpublic")
    unit("station-staff-n", -1, (60, 30, 100, 60), "nonpublic")
    unit("station-lift--1", -1, station_lift, "elevator")
    section("presecurity--1", -1, (0, 0, 100, 60), "presecurity")
    amenity("trains", (50, 8), "rail.national", [platform], _labels("Trains (fictional line)", "Trenat (linjë fiktive)", "Züge (fiktive Linie)"))
    opening("station-lift--1-door", -1, (91, 20, 93, 20), accessibility=["wheelchair"])

    # check-in and arrivals (level 0): landside in the south, airside in the north
    hall = unit("hall", 0, (0, 0, 100, 25), "walkway", _labels("Check-in hall", "Salla e check-in", "Check-in-Halle"), holes=[(49, 10, 50, 11), station_lift], point=(30, 8))
    unit("column-0", 0, (49, 10, 50, 11), "column")
    unit("station-lift-0", 0, station_lift, "elevator")
    security_lane = unit("security-lane", 0, (40, 25, 60, 35), "walkway", _labels("Security", "Kontrolli i sigurisë", "Sicherheitskontrolle"))
    unit("staff-0-w", 0, (0, 25, 40, 35), "nonpublic", _labels("Staff area"))
    unit("staff-0-e", 0, (60, 25, 100, 35), "nonpublic", _labels("Staff area"))
    airside0 = unit("airside-0", 0, (0, 35, 100, 50), "walkway", _labels("Airside hall", "Salla pas kontrollit", "Luftseitige Halle"), holes=[stairs, escalator, (45, 44, 47, 46)], point=(80, 42))
    unit("bookshop", 0, (0, 50, 15, 60), "room", _labels("Bookshop", "Libraria", "Buchhandlung"))
    unit("between-shops", 0, (15, 50, 20, 60), "walkway")
    unit("cafe", 0, (20, 50, 35, 60), "foodservice")
    unit("corridor-0-n", 0, (35, 50, 85, 60), "walkway", holes=[airside_lift], point=(50, 52))
    toilets0 = unit("toilets-0", 0, (85, 50, 100, 60), "restroom.unisex", _labels("Toilets", "Tualetet", "Toiletten"))
    unit("airside-lift-0", 0, airside_lift, "elevator")
    unit("escalator-0", 0, escalator, "escalator")
    unit("stairs-0", 0, stairs, "stairs")
    b.add("kiosk", "kiosk-news", _box(45, 44, 47, 46), name=_labels("Newsstand"), alt_name=None, anchor_id=None, level_id=lv[0], display_point=_point(46, 45))
    occupant("books", "bookshop", (7, 55), "books", _labels("Fictional Books"), hours="Mo-Su 06:00-22:00")
    occupant("cafe", "cafe", (27, 55), "coffee", _labels("Sample Café"))
    occupant("news", "airside-0", (46, 45), "newspapersandmagazines", _labels("Sample Newsstand"))
    occupant("lawyer", "hall", (90, 15), "lawyer", _labels("Fictional Law Office"))
    section("presecurity-0", 0, (0, 0, 100, 27), "presecurity")
    section("security-0", 0, (40, 25, 60, 35), "security", _labels("Security checkpoint", "Kontrolli i sigurisë", "Sicherheitskontrolle"))
    section("postsecurity-0", 0, (0, 33, 100, 60), "postsecurity")
    section("checkin-a", 0, (5, 5, 35, 20), "checkin", _labels("Check-in A", "Check-in A", "Check-in A"))
    section("baggage", 0, (65, 0, 100, 18), "baggageclaim", _labels("Baggage claim", "Marrja e bagazheve", "Gepäckausgabe"))
    b.add("fixture", "belt-1", _box(70, 6, 80, 12), category="baggagecarousel", name=_labels("Belt 1", "Shiriti 1", "Band 1"), alt_name=None, anchor_id=None, level_id=lv[0], display_point=_point(75, 9))
    b.add("fixture", "desk-row", _box(10, 10, 30, 11), category="checkin.desk", name=None, alt_name=None, anchor_id=None, level_id=lv[0], display_point=None)
    amenity("checkin-desk", (20, 12), "checkin.desk", [hall], _labels("Check-in desk"))
    amenity("kiosks", (38, 12), "checkin.selfservice", [hall], _labels("Self check-in", "Check-in automatik", "Self-Check-in"))
    amenity("security", (50, 30), "security.checkpoint", [security_lane])
    amenity("info", (30, 22), "information", [hall], _labels("Information", "Informacion", "Information"))
    amenity("atm", (36, 22), "atm", [hall])
    amenity("toilets-0", (92, 55), "restroom.unisex", [toilets0], accessibility=["wheelchair"])
    amenity("wifi", (50, 42), "wifi", [airside0])
    opening("main-entrance", 0, (48, 0, 52, 0), "pedestrian.principal", _labels("Main entrance", "Hyrja kryesore", "Haupteingang"), accessibility=["wheelchair"], door={"type": "sliding", "automatic": True, "material": "glass"})
    opening("station-lift-0-door", 0, (91, 20, 93, 20), accessibility=["wheelchair"])
    opening("bookshop-door", 0, (15, 53, 15, 56))
    opening("cafe-door", 0, (35, 53, 35, 56))
    opening("toilets-door", 0, (85, 53, 85, 56), accessibility=["wheelchair"])
    opening("airside-lift-0-door", 0, (71, 55, 73, 55), accessibility=["wheelchair"])
    opening("escalator-0-foot", 0, (61, 38, 63, 38))
    opening("emergency-0", 0, (100, 40, 100, 43), "emergencyexit")
    opening("staff-door", 0, (20, 25, 23, 25), "pedestrian", access_control=["badgereader"])

    # departures (level 1): airside
    pier = unit("pier", 1, (0, 35, 85, 60), "walkway", _labels("Gate pier", "Kalata e portave", "Flugsteig"), holes=[stairs, escalator, (45, 40, 55, 50), airside_lift], point=(35, 56))
    unit("corridor-1-ne", 1, (85, 55, 100, 60), "walkway")
    unit("plant-1", 1, (0, 30, 100, 35), "nonpublic")
    holdroom_a = unit("holdroom-a", 1, (0, 60, 30, 75), "waitingroom", _labels("Gates S1–S2", "Portat S1–S2", "Flugsteige S1–S2"))
    unit("passport", 1, (40, 60, 60, 68), "walkway", _labels("Passport control", "Kontrolli i pasaportave", "Passkontrolle"))
    holdroom_b = unit("holdroom-b", 1, (35, 68, 65, 75), "waitingroom", _labels("Gate S3 (non-Schengen)", "Porta S3 (jashtë Shengenit)", "Flugsteig S3 (Nicht-Schengen)"))
    holdroom_c = unit("holdroom-c", 1, (70, 60, 100, 75), "waitingroom", _labels("Gate S4", "Porta S4", "Flugsteig S4"))
    unit("void-1", 1, (45, 40, 55, 50), "opentobelow")
    lounge = unit("lounge", 1, (85, 35, 100, 55), "lounge", _labels("Sample Lounge (fictional)"))
    unit("airside-lift-1", 1, airside_lift, "elevator")
    unit("escalator-1", 1, escalator, "escalator")
    unit("stairs-1", 1, stairs, "stairs")
    section("postsecurity-1", 1, (0, 30, 100, 75), "postsecurity")
    section("gates-ab", 1, (0, 60, 30, 75), "gatearea", _labels("Gates S1–S2"))
    section("immigration-1", 1, (40, 60, 60, 68), "immigration", _labels("Passport control", "Kontrolli i pasaportave", "Passkontrolle"))
    amenity("gate-s1", (8, 70), "boardinggate.aircraft", [holdroom_a], _labels("Gate S1", "Porta S1", "Flugsteig S1"))
    amenity("gate-s2", (22, 70), "boardinggate.aircraft", [holdroom_a], _labels("S2"))
    amenity("gate-s3", (50, 72), "boardinggate.aircraft", [holdroom_b], _labels("Gate S3"))
    amenity("gate-s4", (85, 70), "boardinggate.aircraft", [holdroom_c], _labels("Departure lounge"), alt_name=_labels("S4"))
    amenity("arrival-gate", (92, 62), "arrivalgate", [holdroom_c])
    amenity("lounge", (92, 45), "privatelounge", [lounge], _labels("Sample Lounge (fictional)"))
    amenity("charging", (40, 55), "powerchargingstation", [pier])
    opening("lounge-door", 1, (85, 44, 85, 47))
    opening("airside-lift-1-door", 1, (71, 55, 73, 55), accessibility=["wheelchair"])
    opening("escalator-1-top", 1, (61, 48, 63, 48))
    opening("holdroom-a-door", 1, (10, 60, 20, 60))
    opening("passport-in", 1, (45, 60, 55, 60))
    opening("passport-out", 1, (45, 68, 55, 68))
    opening("holdroom-c-door", 1, (80, 60, 90, 60))
    b.add("fixture", "holdroom-wall", _box(30, 60, 30.3, 75), category="wall", name=None, alt_name=None, anchor_id=None, level_id=lv[1], display_point=None)
    b.add("fixture", "planter", _box(10, 40, 12, 42), category="obstruction", name=_labels("Planter"), alt_name=None, anchor_id=None, level_id=lv[1], display_point=None)
    b.add("fixture", "seats", _box(5, 64, 15, 66), category="furniture", name=None, alt_name=None, anchor_id=None, level_id=lv[1], display_point=None)

    # vertical connections
    b.add("relationship", "rel-station-lift", None, category="elevator", direction="undirected", origin=None, destination=None, hours=None,
          intermediary=[b.ref("station-lift--1", "unit"), b.ref("station-lift-0", "unit")])
    b.add("relationship", "rel-airside-lift", None, category="elevator", direction="undirected", origin=None, destination=None, hours=None,
          intermediary=[b.ref("airside-lift-0", "unit"), b.ref("airside-lift-1", "unit")])
    b.add("relationship", "rel-escalator", None, category="escalator", direction="directed", origin=b.ref("escalator-0-foot", "opening"),
          intermediary=[b.ref("escalator-0", "unit"), b.ref("escalator-1", "unit")], destination=b.ref("escalator-1-top", "opening"), hours=None)
    # no way back once through passport control (IMDF traversal; flagged for review, not converted)
    b.add("relationship", "rel-oneway", None, category="traversal", direction="directed", origin=b.ref("passport", "unit"),
          intermediary=[b.ref("passport-out", "opening")], destination=b.ref("holdroom-b", "unit"), hours=None)
    return b.collections


def sample_manifest() -> dict[str, Any]:
    return {"version": "1.0.0", "created": "2026-12-09T00:00:00Z", "generated_by": "AeroNav IMDF sample builder (fictional data)", "language": "en", "extensions": None}


def build_sample_archive() -> bytes:
    """The sample as a ZIP archive with reproducible bytes."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        def write(name: str, doc: Any) -> None:
            info = zipfile.ZipInfo(f"aeronav-imdf-sample/{name}", date_time=(2026, 12, 9, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, json.dumps(doc, ensure_ascii=False, indent=1).encode("utf-8"))

        write("manifest.json", sample_manifest())
        for feature_type, features in sorted(build_sample().items()):
            write(f"{feature_type}.geojson", {"type": "FeatureCollection", "features": features})
    return buffer.getvalue()


__all__ = ["ORIGIN", "SAMPLE_FILE_NAME", "build_sample", "build_sample_archive", "sample_manifest"]
