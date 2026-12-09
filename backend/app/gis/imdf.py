"""IMDF archives (Indoor Mapping Data Format 1.0.0) → the AeroNav import format.

IMDF is the OGC Community Standard 20-094, first published by Apple for its Indoor Maps Program. Airport
operators and their indoor-map providers can export it. An archive is a ZIP file with ``manifest.json`` and
one GeoJSON FeatureCollection per feature type (``venue.geojson``, ``level.geojson``, ``unit.geojson`` …).
The category values below follow the IMDF 1.0.0 category lists (Apple's published copy, 2021-07-28).

The archive carries no licence. Whoever supplies it (operator or provider) sets the terms; a data reviewer
registers and approves that source before anything is imported, exactly as for every other import.

Output, the same contract as the OpenStreetMap converter (``app.gis.osm_indoor``):

* ``collection`` – features for ``import_geojson``: a ``building`` outline per indoor level, ``corridor`` for
  public walkable units (``exterior`` on outdoor levels), ``room``, ``restricted`` (non-public units and
  restricted sections), ``void`` (open to below, obstructions), ``wall`` (structural units, wall fixtures)
  and ``checkpoint_area`` (security and immigration sections). The ``floors`` foreign member names the
  floors after the IMDF levels; the ``zones`` foreign member carries landside / airside polygons from the
  pre- and post-security sections and geofences.
* ``candidates`` – points for the map editor and the graph generator: gates (boarding gates), facilities
  (amenities, occupants, check-in and baggage areas, baggage belts), entrances, doors (openings) and
  vertical connectors (relationships, multi-level amenities or units stacked on top of each other).
  Nothing becomes routable until a GIS administrator places it and the draft passes validation.
* ``summary`` and ``warnings`` – what was converted, what was skipped and why, and ``review`` codes for what
  IMDF cannot express and a reviewer must decide: which airside areas are international, where customs is,
  whether a gate is in service.
"""
from __future__ import annotations

import io
import json
import math
import re
import zipfile
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import PurePosixPath
from typing import Any

from shapely.geometry import LineString, MultiPolygon, Point, Polygon, mapping, shape
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union
from shapely.validation import make_valid

IMDF_VERSION = "1.0.0"
FEATURE_TYPES: tuple[str, ...] = (
    "address", "amenity", "anchor", "building", "detail", "fixture", "footprint", "geofence",
    "kiosk", "level", "occupant", "opening", "relationship", "section", "unit", "venue",
)
MAX_MEMBERS = 256
MAX_MEMBER_BYTES = 128 * 1024 * 1024
MAX_UNCOMPRESSED_BYTES = 256 * 1024 * 1024
MAX_FEATURES = 250_000

# ---- units ----------------------------------------------------------------------------------------
# Public walkable space: the graph generator walks these (``exterior`` on outdoor levels).
UNIT_WALKABLE = frozenset({"walkway", "lobby", "waitingroom", "unenclosedarea", "footbridge", "ramp", "movingwalkway", "platform", "terrace"})
# Structural units are walls drawn as polygons.
UNIT_STRUCTURAL = frozenset({"brick", "column", "concrete", "drywall", "glass", "structure", "wood"})
UNIT_CONNECTOR = {"elevator": "elevator", "escalator": "escalator", "stairs": "stairs"}
# Enclosed spaces (obstacles for routing; facilities inside them are reached through their doors).
UNIT_ROOM = frozenset({
    "auditorium", "classroom", "conferenceroom", "elevator", "escalator", "fieldofplay", "firstaid", "fitnessroom", "foodservice",
    "huddleroom", "kitchen", "laboratory", "library", "lounge", "mailroom", "mothersroom", "movietheater", "office", "phoneroom",
    "privatelounge", "recreation", "restroom", "restroom.family", "restroom.female", "restroom.female.wheelchair", "restroom.male",
    "restroom.male.wheelchair", "restroom.transgender", "restroom.transgender.wheelchair", "restroom.unisex", "restroom.unisex.wheelchair",
    "restroom.wheelchair", "room", "serverroom", "shower", "smokingarea", "stairs", "steps", "storage", "theater", "unspecified", "walkway.island",
})
UNIT_SKIPPED = frozenset({"road", "parking", "vegetation"})  # outside the passenger network of a terminal
UNIT_FACILITY = {
    "foodservice": "restaurant", "lounge": "lounge", "privatelounge": "lounge", "mothersroom": "baby_care", "firstaid": "medical",
    "smokingarea": "smoking_area",
}
RESTRICTIONS = frozenset({"employeesonly", "restricted"})

# ---- sections and geofences -------------------------------------------------------------------------
SECTION_CHECKPOINT = {"security": "security", "immigration": "passport", "immigration.schengen": "passport"}
ZONE_FOR = {"presecurity": "landside", "postsecurity": "airside"}
SECTION_WALKABLE = frozenset({"gatearea", "gatearea.holding", "walkway"})
SECTION_RESTRICTED = frozenset({"private"})
SECTION_FACILITY = {
    "checkin": "check_in", "baggageclaim": "baggage_claim", "baggageclaim.intl": "baggage_claim", "dutyfree": "duty_free",
    "carrental": "car_rental", "information": "information",
}
GEOFENCE_NAMED = frozenset({"terminal", "concourse"})

# ---- amenities -----------------------------------------------------------------------------------------
AMENITY_GATE = frozenset({"boardinggate", "boardinggate.aircraft", "boardinggate.bus"})
AMENITY_CONNECTOR = {"elevator": "elevator", "escalator": "escalator", "stairs": "stairs"}
AMENITY_CHECKPOINT = {"security": "security", "security.checkpoint": "security", "security.inspection": "security", "immigration": "passport"}
AMENITY_FACILITY = {
    "atm": "atm", "babychanging": "baby_care", "mothersroom": "baby_care", "childplayarea": "family",
    "baggageclaim": "baggage_claim", "baggageclaim.oversize": "baggage_claim", "baggagecarousel": "baggage_claim", "baggagecarousel.intl": "baggage_claim",
    "baggagestorage": "baggage_services", "baggagerecheck": "baggage_services", "coinlocker": "baggage_services", "lostandfound": "baggage_services",
    "bus": "bus", "bus.muni": "bus", "bus.national": "bus", "shuttle": "bus",
    "carrental": "car_rental", "information.carrental": "car_rental",
    "checkin": "check_in", "checkin.desk": "check_in", "checkin.desk.oversizebaggage": "check_in", "checkin.desk.transfer": "check_in",
    "checkin.selfservice": "self_check_in",
    "eatingdrinking": "restaurant", "foodservice": "restaurant",
    "firstaid": "medical",
    "information": "information", "information.transit": "information", "information.hotel": "information", "guestservices": "information",
    "parking": "parking", "parking.bicycle": "parking", "parking.compact": "parking", "parking.ev": "parking", "parking.longterm": "parking",
    "parking.motorcycle": "parking", "parking.shortterm": "parking", "parking.waitingarea": "parking",
    "powerchargingstation": "charging",
    "privatelounge": "lounge",
    "smokingarea": "smoking_area",
    "taxi": "taxi",
    "rail.muni": "train", "rail.national": "train",
}

# ---- occupants (businesses) -------------------------------------------------------------------------
OCCUPANT_FACILITY: dict[str, str] = {}
for _cat in ("cafe", "coffee", "coffee.tea", "coffeeroaster", "tea", "bubbletea", "juicebar", "hongkong.cafe", "themedcafe", "kopitiam", "milkbar",
             "bakedgoods", "bagels", "donuts", "cupcakes", "cakes", "customcakes", "desserts", "gelato", "icecream", "macaron", "crepes", "waffles",
             "churros", "chimneycakes", "milkshakes", "shavedice", "shavedsnow", "taiyaki", "japanesesweets",
             "bar", "beerbar", "cocktailbar", "winebar", "champagnebar", "whiskeybar", "sakebar", "pub", "irishpub", "sportsbar", "loungebar",
             "airportloungebar", "hotelbar", "divebar", "pianobar", "tikibar", "brewpub", "beergarden", "beerhall", "oxygenbar"):
    OCCUPANT_FACILITY[_cat] = "cafe"
for _cat in ("fastfood", "burgers", "hotdogs", "sandwiches", "delicatessen.sandwiches", "wraps", "kebab", "donair", "falafel", "chickenshop",
             "chickenwings", "foodstand", "kiosk.food", "pizza", "arabian.pizza", "pretzels", "popcorn", "potatoes", "fishandchips", "empanadas",
             "brazilian.empanadas", "tacos", "pita", "streetvendor", "foodtruck", "cheesesteaks", "poutineries", "meatballs"):
    OCCUPANT_FACILITY[_cat] = "fast_food"
for _cat in ("restaurant", "foodcourt", "buffet", "bistro", "diner", "familyrestaurant", "breakfastandbrunch", "cafeteria", "canteen", "eatertainment",
             "gastropubs", "trattoria", "taberna", "izakaya", "steak", "seafood", "sushi", "conveyorsushi", "noodles", "dumplings", "soup", "salad",
             "barbecue", "buffet", "hotpot", "fondue", "rotisseriechicken", "comfortfood", "healthyfoods", "vegan", "vegetarian", "glutenfree", "halal",
             "kosher", "internationalfood", "asianfusion", "barfood", "nightfood", "supperclub", "rodizio", "robatayaki", "kaiseki", "paella", "pasta",
             "piadina", "opensandwiches", "rawfood", "riceshop", "congee", "biryani", "tapas", "tapas.smallplate", "wok", "poke", "tamales", "tofu",
             "flatbread", "freiduria", "friterie", "giblets", "beisl", "nasilemak", "mamak", "nyonya", "venison", "fish", "dinnertheater"):
    OCCUPANT_FACILITY[_cat] = "restaurant"
for _cat in ("accessories", "clothing", "clothing.bespoke", "clothing.childrens", "clothing.mens", "clothing.plussize", "clothing.womens", "fashion",
             "fashionaccessories", "formalwear", "furclothing", "hats", "jewelry", "leathergoods", "lingerie", "luggage", "maternitywear", "shoes",
             "shoestore", "sleepwear", "sportswear", "stockings", "swimwear", "vintageclothing", "watches", "bridalstore", "dancewear",
             "babyclothesandsupplies", "uniforms", "kimonos", "motorcyclingclothing"):
    OCCUPANT_FACILITY[_cat] = "fashion"
for _cat in ("audiovideoequipment", "batteries", "cellphoneaccessories", "computersandaccessories", "electronicappliances", "electronicparts",
             "mobilephones", "photographyequipment", "photographystore", "videogamesandconsoles", "telecommunications"):
    OCCUPANT_FACILITY[_cat] = "electronics"
for _cat in ("antiques", "artsupplies", "books", "booksmagazinesmusicvideo", "candy", "candy.dagashi", "cards.stationery", "chocolate", "comicbooks",
             "conceptshop", "conveniencestore", "cosmetics", "custommerchandise", "departmentstore", "deptartmentstore", "discountstore", "florist",
             "florists", "flowers", "giftshops", "gourmetfood", "gourmetmarket", "grocery", "grocerystore", "hypermarket", "importedfood", "kiosk",
             "musicalinstruments", "newspapersandmagazines", "oliveoil", "outletstore", "perfume", "popup", "popupshops", "printmedia",
             "religiousitems", "shopping", "souvenirs", "specialtyfood", "sportinggoods", "sportsgoods", "stationery", "supermarket", "tableware",
             "tobaccoshop", "toys", "toystore", "usedbooks", "vapeshops", "vinylrecords", "beerwineandspirits", "beerwinespirits", "beveragestore",
             "cheese", "honey", "herbsandspices", "coffeeteasupplies", "skincare", "outdoorgear", "golfequipment", "golfshop", "hobbyshop",
             "artsandcrafts", "eyewear.opticians", "opticians", "homedecor", "linens", "vitaminssupplements", "organicfood", "healthyfoods"):
    OCCUPANT_FACILITY.setdefault(_cat, "shop")
OCCUPANT_FACILITY.update({
    "dutyfree": "duty_free", "pharmacy": "pharmacy", "pharmacystore": "pharmacy", "currencyexchange": "currency_exchange", "bank": "atm", "atm": "atm",
    "transitlounge": "lounge", "carrental": "car_rental", "clinic": "medical", "medicalcenter": "medical", "urgentcare": "medical",
    "walkinclinic": "medical", "emergencymedicine": "medical", "healthcarecenter": "medical", "physician": "medical", "familymedicine": "medical",
    "laboratorytesting": "medical", "visitorcenter": "information", "taxi": "taxi", "taxistand": "taxi", "busstop": "bus", "airportshuttle": "bus",
    "privateshuttlebus": "bus", "terminal.bus": "bus", "trainstation": "train", "subwaystation": "train", "parking": "parking",
    "placeofworship": "prayer_room", "placeofworship.church": "prayer_room", "placeofworship.mosque": "prayer_room",
    "placeofworship.synagogue": "prayer_room", "placeofworship.unitarian": "prayer_room", "phonechargingstation": "charging",
    "luggagestorage": "baggage_services", "playcenter": "family", "playground": "family",
})
# Cuisines: an occupant whose category starts with one of these (``italian``, ``italian.roman`` …) is a restaurant.
CUISINES = frozenset({
    "afghani", "african", "american", "arabian", "argentine", "armenian", "asturian", "australian", "austrian", "bangladeshi", "belgian", "bengali",
    "blacksea", "brazilian", "british", "bulgarian", "burmese", "cajun", "cambodian", "canadian", "caribbean", "chilean", "chinese", "colombian",
    "corsican", "cuban", "cypriot", "czech", "danish", "dominican", "easterneuropean", "egyptian", "ethiopian", "european", "filipino", "french",
    "georgian", "german", "greek", "haitian", "hawaiian", "himalayan", "hungarian", "iberian", "indian", "indonesian", "irish", "israeli", "italian",
    "japanese", "jewish", "kashmiri", "korean", "kurdish", "laotian", "latinamerican", "lebanese", "ligurian", "malaysian", "mauritian",
    "mediterranean", "mexican", "middleeastern", "mongolian", "moroccan", "mughlai", "naga", "nepalese", "newzealand", "nicaraguan", "northamerican",
    "norwegian", "okinawan", "oriental", "ottoman", "pakistani", "parma", "parsi", "persian", "peruvian", "polish", "portuguese", "puertorican",
    "punjabi", "reunionnese", "romanian", "russian", "salvadoran", "scandinavian", "scottish", "senegalese", "serbianandcroatian", "singaporean",
    "slovakian", "soulfood", "southafrican", "southernunitedstates", "southwestunitedstates", "spanish", "srilankan", "swedish", "swiss", "syrian",
    "taiwanese", "texmex", "thai", "tibetan", "trinidadian", "turkish", "ukrainian", "uzbek", "venezuelan", "vietnamese", "welsh", "yugoslav",
})

# ---- fixtures, openings, relationships ---------------------------------------------------------------
FIXTURE_FACILITY = {"baggagecarousel": "baggage_claim"}
FIXTURE_WALL = frozenset({"wall"})
FIXTURE_BLOCKING = frozenset({"obstruction", "water", "vegetation", "stage"})
OPENING_CANDIDATE = {"pedestrian": "door", "pedestrian.transit": "door", "pedestrian.principal": "entrance"}
RELATIONSHIP_CONNECTOR = {"elevator": "elevator", "escalator": "escalator", "stairs": "stairs"}
STACK_OVERLAP = 0.25  # share of the smaller unit that must overlap for stacked connector units to count as one shaft
DUPLICATE_M = 2.0

_GATE_WORDS = re.compile(r"^(?:gate|gates|boarding gate|tor|flugsteig|gate nr\.?|porta|portë|porte|puerta|kapija|gejt)\s*[:#.-]?\s*", re.IGNORECASE)
_GATE_CODE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{0,7}$")


class ImdfError(ValueError):
    """The upload is not a readable IMDF archive."""


@dataclass
class ImdfArchive:
    manifest: dict[str, Any]
    features: dict[str, list[dict[str, Any]]]
    files: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


@dataclass
class ImdfConversion:
    collection: dict[str, Any]
    candidates: list[dict[str, Any]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    summary: dict[str, Any] = field(default_factory=dict)


# ---- archive ------------------------------------------------------------------------------------------
def read_archive(data: bytes) -> ImdfArchive:
    """Reads an IMDF ZIP archive (files may sit in one sub-folder). Size limits guard against ZIP bombs."""
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise ImdfError("The file is not a ZIP archive.") from exc
    manifest: dict[str, Any] | None = None
    features: dict[str, list[dict[str, Any]]] = defaultdict(list)
    seen: dict[str, str] = {}
    files: list[str] = []
    warnings: list[str] = []
    read_total = 0
    with zf:
        infos = [i for i in zf.infolist() if not i.is_dir()]
        if len(infos) > MAX_MEMBERS:
            raise ImdfError(f"The archive has {len(infos)} files; an IMDF archive has at most {len(FEATURE_TYPES) + 1}.")
        if sum(i.file_size for i in infos) > MAX_UNCOMPRESSED_BYTES:
            raise ImdfError("The archive expands to more than 256 MiB.")
        for info in infos:
            path = PurePosixPath(info.filename)
            if any(part.startswith(".") or part == "__MACOSX" for part in path.parts):
                continue
            name = path.name.lower()
            if name == "manifest.json":
                key = "manifest"
            elif name.endswith(".geojson") and name[: -len(".geojson")] in FEATURE_TYPES:
                key = name[: -len(".geojson")]
            else:
                warnings.append(f"{info.filename}: not an IMDF file, ignored")
                continue
            if key in seen:
                raise ImdfError(f"The archive holds two {key} files ({seen[key]}, {info.filename}); upload one IMDF dataset per archive.")
            seen[key] = info.filename
            if info.file_size > MAX_MEMBER_BYTES:
                raise ImdfError(f"{info.filename} expands to more than 128 MiB.")
            with zf.open(info) as fh:
                raw = fh.read(MAX_MEMBER_BYTES + 1)
            read_total += len(raw)
            if len(raw) > MAX_MEMBER_BYTES or read_total > MAX_UNCOMPRESSED_BYTES:
                raise ImdfError("The archive expands to more than its declared size.")
            try:
                doc = json.loads(raw.decode("utf-8-sig"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise ImdfError(f"{info.filename} is not valid JSON.") from exc
            files.append(info.filename)
            if key == "manifest":
                manifest = doc if isinstance(doc, dict) else {}
                continue
            if not isinstance(doc, dict) or doc.get("type") != "FeatureCollection" or not isinstance(doc.get("features"), list):
                raise ImdfError(f"{info.filename} is not a GeoJSON FeatureCollection.")
            for feat in doc["features"]:
                if not isinstance(feat, dict):
                    continue
                declared = feat.get("feature_type") or (feat.get("properties") or {}).get("feature_type") or key
                if declared != key:
                    warnings.append(f"{info.filename}: a feature declares feature_type '{declared}'; it was read as {declared}")
                if declared in FEATURE_TYPES:
                    features[declared].append(feat)
    if sum(len(v) for v in features.values()) > MAX_FEATURES:
        raise ImdfError(f"The archive holds more than {MAX_FEATURES} features.")
    if manifest is None:
        warnings.append("manifest.json is missing (IMDF requires it); English is assumed as the default language")
        manifest = {}
    elif str(manifest.get("version")) != IMDF_VERSION:
        warnings.append(f"manifest version {manifest.get('version')!r}: this converter implements IMDF {IMDF_VERSION}; the archive was read on a best-effort basis")
    if not features.get("level"):
        raise ImdfError("The archive has no levels (level.geojson): nothing can be placed on floors.")
    return ImdfArchive(manifest=manifest, features=dict(features), files=files, warnings=warnings)


# ---- helpers ------------------------------------------------------------------------------------------
def _language(tag: Any) -> str:
    return re.split(r"[-_]", str(tag or "en"))[0].lower() or "en"


def labels_text(labels: Any, default_language: str = "en") -> dict[str, str] | None:
    """IMDF LABELS ({"en": "...", "de-DE": "..."}) → AeroNav localized text (English always present)."""
    if isinstance(labels, str):
        text = labels.strip()
        return {"en": text} if text else None
    if not isinstance(labels, dict):
        return None
    by_language: dict[str, str] = {}
    for tag, value in labels.items():
        if isinstance(value, str) and value.strip():
            by_language.setdefault(_language(tag), value.strip())
    if not by_language:
        return None
    default = _language(default_language)
    out = {"en": by_language.get("en") or by_language.get(default) or next(iter(by_language.values()))}
    for locale in ("sq", "de"):
        if by_language.get(locale):
            out[locale] = by_language[locale]
    return out


def _label(labels: Any, default_language: str) -> str | None:
    """One label, preferring the archive's default language (codes and short names are language-neutral)."""
    if isinstance(labels, str):
        return labels.strip() or None
    if not isinstance(labels, dict):
        return None
    default = _language(default_language)
    ordered = sorted(labels.items(), key=lambda kv: 0 if _language(kv[0]) == default else 1 if _language(kv[0]) == "en" else 2)
    for _, value in ordered:
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def gate_code(name: Any, alt_name: Any, default_language: str) -> str | None:
    """'A12' from {"en": "Gate A12"} / {"en": "A12"} or the alternative name; None when nothing looks like a gate code."""
    for labels in (alt_name, name):
        text = _label(labels, default_language)
        if not text:
            continue
        code = _GATE_WORDS.sub("", text).strip().upper().replace(" ", "")
        if _GATE_CODE.match(code):
            return code
    return None


def occupant_facility(category: Any) -> str | None:
    cat = str(category or "").strip().lower()
    if not cat:
        return None
    if cat in OCCUPANT_FACILITY:
        return OCCUPANT_FACILITY[cat]
    head = cat.split(".")[0]
    if head in CUISINES:
        return "restaurant"
    if head in OCCUPANT_FACILITY and OCCUPANT_FACILITY[head] in ("restaurant", "fast_food", "cafe"):
        return OCCUPANT_FACILITY[head]
    return None


def _geometry(feature: dict[str, Any]) -> BaseGeometry | None:
    raw = feature.get("geometry")
    if not isinstance(raw, dict):
        return None
    try:
        geom = shape(raw)
    except Exception:  # noqa: BLE001 - malformed geometry is reported by the caller
        return None
    if geom.is_empty:
        return None
    if not geom.is_valid:
        geom = make_valid(geom)
    return geom if not geom.is_empty else None


def _polygonal(geom: BaseGeometry | None) -> Polygon | MultiPolygon | None:
    if geom is None:
        return None
    if isinstance(geom, Polygon | MultiPolygon):
        return geom
    parts = [g for g in getattr(geom, "geoms", []) if isinstance(g, Polygon | MultiPolygon)]
    if not parts:
        return None
    merged = unary_union(parts)
    return merged if isinstance(merged, Polygon | MultiPolygon) and not merged.is_empty else None


def _anchor_point(props: dict[str, Any], geom: BaseGeometry | None) -> tuple[float, float] | None:
    dp = props.get("display_point")
    if isinstance(dp, dict) and dp.get("type") == "Point":
        coords = dp.get("coordinates") or []
        if len(coords) >= 2 and all(isinstance(c, int | float) for c in coords[:2]):
            return (float(coords[0]), float(coords[1]))
    if geom is None:
        return None
    if isinstance(geom, Point):
        return (geom.x, geom.y)
    if isinstance(geom, LineString):
        p = geom.interpolate(0.5, normalized=True)
        return (p.x, p.y)
    p = geom.representative_point()
    return (p.x, p.y)


def _metres(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat = math.radians((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * 111_320.0 * math.cos(lat), (a[1] - b[1]) * 110_574.0)


def _accessible(props: dict[str, Any]) -> bool:
    access = props.get("accessibility")
    if isinstance(access, str):
        access = [access]
    return isinstance(access, list) and "wheelchair" in access


def _props(feature: dict[str, Any]) -> dict[str, Any]:
    props = feature.get("properties")
    return props if isinstance(props, dict) else {}


@dataclass
class _Level:
    id: str
    ordinal: int
    outdoor: bool
    floor_id: str
    geom: Polygon | MultiPolygon | None
    props: dict[str, Any]


# ---- conversion ---------------------------------------------------------------------------------------
class _Converter:
    def __init__(self, archive: ImdfArchive) -> None:
        self.archive = archive
        self.language = _language(archive.manifest.get("language"))
        self.warnings: list[str] = list(archive.warnings)
        self.features: list[dict[str, Any]] = []
        self.zones: list[dict[str, Any]] = []
        self.candidates: list[dict[str, Any]] = []
        self.by_kind: Counter[str] = Counter()
        self.cand_kind: Counter[str] = Counter()
        self.skipped: dict[str, Counter[str]] = defaultdict(Counter)
        self.review: list[str] = []
        self.levels: dict[str, _Level] = {}
        self.units: dict[str, dict[str, Any]] = {}
        self.unit_level: dict[str, _Level] = {}
        self.unit_geom: dict[str, Polygon | MultiPolygon] = {}
        self.checkpoint_areas: dict[str, list[tuple[str, BaseGeometry]]] = defaultdict(list)  # floor → (type, polygon)
        self.unit_checkpoint: dict[str, str] = {}
        self.connector_units: set[str] = set()
        self.facility_points: dict[tuple[str, str], list[tuple[float, float]]] = defaultdict(list)  # (floor, category) → points

    def get(self, feature_type: str) -> list[dict[str, Any]]:
        return self.archive.features.get(feature_type, [])

    def text(self, labels: Any) -> dict[str, str] | None:
        return labels_text(labels, self.language)

    # -- output helpers --
    def add_feature(self, kind: str, level: _Level, geom: BaseGeometry, *, name: dict[str, str] | None = None, category: str | None = None, imdf_id: Any = None, imdf_category: str | None = None) -> None:
        props: dict[str, Any] = {"kind": kind, "floorId": level.floor_id}
        if name:
            props["name"] = name
        if category:
            props["category"] = category
        if imdf_id:
            props["imdfId"] = str(imdf_id)
        if imdf_category:
            props["imdfCategory"] = imdf_category
        self.features.append({"type": "Feature", "properties": props, "geometry": mapping(geom)})
        self.by_kind[kind] += 1

    def add_candidate(self, kind: str, point: tuple[float, float], levels: list[int], *, name: dict[str, str] | None = None, imdf_id: Any = None, **extra: Any) -> None:
        props: dict[str, Any] = {"candidate": kind, "levels": sorted(set(levels))}
        if name:
            props["name"] = name["en"]
            for locale, value in name.items():
                props[f"name:{locale}"] = value
        if imdf_id:
            props["imdfId"] = str(imdf_id)
        props.update({k: v for k, v in extra.items() if v not in (None, "")})
        self.candidates.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(point[0], 8), round(point[1], 8)]}, "properties": props})
        self.cand_kind[kind] += 1

    def add_facility(self, category: str, point: tuple[float, float], level: _Level, *, name: dict[str, str] | None, imdf_id: Any, props: dict[str, Any] | None = None) -> None:
        key = (level.floor_id, category)
        if any(_metres(point, p) <= DUPLICATE_M for p in self.facility_points[key]):
            self.skipped["duplicate"][category] += 1
            return
        self.facility_points[key].append(point)
        extra: dict[str, Any] = {"category": category}
        if props:
            if isinstance(props.get("hours"), str):
                extra["opening_hours"] = props["hours"].strip()
            if isinstance(props.get("phone"), str):
                extra["phone"] = props["phone"].strip()
            if isinstance(props.get("website"), str) and props["website"].strip().lower().startswith(("http://", "https://")):
                extra["website"] = props["website"].strip()
            if _accessible(props):
                extra["wheelchair"] = "yes"
        self.add_candidate("facility", point, [level.ordinal], name=name, imdf_id=imdf_id, **extra)

    # -- steps --
    def read_levels(self) -> list[dict[str, Any]]:
        floors: dict[str, dict[str, Any]] = {}
        for feat in self.get("level"):
            props = _props(feat)
            try:
                ordinal = int(props.get("ordinal"))
            except (TypeError, ValueError):
                self.skipped["level"]["no ordinal"] += 1
                continue
            geom = _polygonal(_geometry(feat))
            level = _Level(id=str(feat.get("id")), ordinal=ordinal, outdoor=props.get("outdoor") is True, floor_id=f"L{ordinal}", geom=geom, props=props)
            self.levels[level.id] = level
            name = self.text(props.get("name"))
            short = _label(props.get("short_name"), self.language)
            entry = floors.get(level.floor_id)
            if entry is None:
                floors[level.floor_id] = {
                    "id": level.floor_id, "level": ordinal, "ordinal": ordinal, "code": level.floor_id,
                    "shortLabel": (short or str(ordinal))[:8], "name": name, "imdfCategory": props.get("category"), "buildings": 1,
                }
            else:
                entry["buildings"] += 1
                if name and entry.get("name") and name.get("en") != entry["name"].get("en"):
                    self.warnings.append(f"levels with ordinal {ordinal} have different names ('{entry['name']['en']}', '{name['en']}'); the floor keeps the first")
            if geom is not None and not level.outdoor:
                building_name = None
                for bid in props.get("building_ids") or []:
                    building = next((b for b in self.get("building") if str(b.get("id")) == str(bid)), None)
                    if building is not None:
                        building_name = self.text(_props(building).get("name"))
                        break
                self.add_feature("building", level, geom, name=building_name, imdf_id=level.id)
        return sorted(floors.values(), key=lambda f: f["level"])

    def index_units(self) -> None:
        for feat in self.get("unit"):
            uid = str(feat.get("id"))
            props = _props(feat)
            level = self.levels.get(str(props.get("level_id")))
            if level is None:
                self.skipped["unit"]["no level"] += 1
                continue
            geom = _polygonal(_geometry(feat))
            if geom is None:
                self.skipped["unit"]["no polygon"] += 1
                continue
            self.units[uid] = feat
            self.unit_level[uid] = level
            self.unit_geom[uid] = geom

    def read_sections(self) -> None:
        for feat in self.get("section"):
            props = _props(feat)
            category = str(props.get("category") or "")
            level = self.levels.get(str(props.get("level_id")))
            geom = _polygonal(_geometry(feat))
            if level is None or geom is None:
                self.skipped["section"][category or "?"] += 1
                continue
            name = self.text(props.get("name"))
            if category in SECTION_CHECKPOINT:
                cp = SECTION_CHECKPOINT[category]
                self.add_feature("checkpoint_area", level, geom, name=name, category=cp, imdf_id=feat.get("id"), imdf_category=category)
                self.checkpoint_areas[level.floor_id].append((cp, geom))
            elif category in ZONE_FOR:
                self.add_zone(ZONE_FOR[category], level, geom, name)
            elif category in SECTION_RESTRICTED or props.get("restriction") in RESTRICTIONS:
                self.add_feature("restricted", level, geom, name=name, imdf_id=feat.get("id"), imdf_category=category)
            elif category in SECTION_WALKABLE:
                self.add_feature("exterior" if level.outdoor else "corridor", level, geom, name=name, imdf_id=feat.get("id"), imdf_category=category)
            elif category in SECTION_FACILITY:
                pass  # placed after belts and amenities (see facility_sections) so that they do not duplicate them
            else:
                self.skipped["section"][category or "?"] += 1

    def add_zone(self, zone: str, level: _Level, geom: BaseGeometry, name: dict[str, str] | None) -> None:
        entry: dict[str, Any] = {"floorId": level.floor_id, "zone": zone, "geometry": mapping(geom)}
        if name:
            entry["name"] = name
        self.zones.append(entry)

    def read_geofences(self) -> list[str]:
        named: list[str] = []
        by_building: dict[str, list[_Level]] = defaultdict(list)
        for level in self.levels.values():
            for bid in level.props.get("building_ids") or []:
                by_building[str(bid)].append(level)
        for feat in self.get("geofence"):
            props = _props(feat)
            category = str(props.get("category") or "")
            if category in GEOFENCE_NAMED:
                label = _label(props.get("name"), self.language)
                if label:
                    named.append(label)
                continue
            if category not in ZONE_FOR:
                self.skipped["geofence"][category or "?"] += 1
                continue
            geom = _polygonal(_geometry(feat))
            if geom is None:
                self.skipped["geofence"][category] += 1
                continue
            if props.get("level_ids"):
                levels = [self.levels[str(i)] for i in props["level_ids"] if str(i) in self.levels]
            elif props.get("building_ids"):
                levels = [lv for bid in props["building_ids"] for lv in by_building.get(str(bid), [])]
            else:
                levels = [lv for lv in self.levels.values() if not lv.outdoor]
            done: set[str] = set()
            for level in levels:
                if level.floor_id in done:
                    continue
                done.add(level.floor_id)
                self.add_zone(ZONE_FOR[category], level, geom, self.text(props.get("name")))
        return named

    def read_amenities(self) -> list[tuple[dict[str, Any], str, list[str]]]:
        """First pass: checkpoint amenities mark their units; returns the remaining amenities with their unit ids."""
        rest: list[tuple[dict[str, Any], str, list[str]]] = []
        for feat in self.get("amenity"):
            props = _props(feat)
            category = str(props.get("category") or "")
            unit_ids = [str(u) for u in props.get("unit_ids") or [] if str(u) in self.units]
            if not unit_ids:
                self.skipped["amenity"]["no unit"] += 1
                continue
            if category in AMENITY_CHECKPOINT:
                cp = AMENITY_CHECKPOINT[category]
                point = _anchor_point(props, _geometry(feat))
                for uid in unit_ids:
                    level = self.unit_level[uid]
                    covered = point is not None and any(t == cp and g.buffer(1e-6).contains(Point(point)) for t, g in self.checkpoint_areas[level.floor_id])
                    if not covered:
                        self.unit_checkpoint[uid] = cp
                continue
            rest.append((feat, category, unit_ids))
        return rest

    def read_units(self) -> None:
        unspecified = 0
        for uid, feat in self.units.items():
            props = _props(feat)
            category = str(props.get("category") or "")
            level = self.unit_level[uid]
            geom = self.unit_geom[uid]
            name = self.text(props.get("name"))
            if category in UNIT_STRUCTURAL:
                self.add_feature("wall", level, geom, imdf_id=uid, imdf_category=category)
            elif category == "opentobelow":
                self.add_feature("void", level, geom, name=name, imdf_id=uid, imdf_category=category)
            elif category == "nonpublic" or props.get("restriction") in RESTRICTIONS:
                self.add_feature("restricted", level, geom, name=name, imdf_id=uid, imdf_category=category)
            elif uid in self.unit_checkpoint and (category in UNIT_WALKABLE or category in UNIT_ROOM):
                cp = self.unit_checkpoint[uid]
                self.add_feature("checkpoint_area", level, geom, name=name, category=cp, imdf_id=uid, imdf_category=category)
                self.checkpoint_areas[level.floor_id].append((cp, geom))
            elif category in UNIT_WALKABLE:
                self.add_feature("exterior" if level.outdoor else "corridor", level, geom, name=name, imdf_id=uid, imdf_category=category)
            elif category in UNIT_ROOM:
                facility = "toilets" if category.startswith("restroom") else UNIT_FACILITY.get(category)
                self.add_feature("room", level, geom, name=name, category=facility, imdf_id=uid, imdf_category=category)
                if category == "unspecified":
                    unspecified += 1
                if category in UNIT_CONNECTOR:
                    self.connector_units.add(uid)
            elif category in UNIT_SKIPPED:
                self.skipped["unit"][category] += 1
            else:
                self.skipped["unit"][category or "?"] += 1
        if unspecified:
            self.warnings.append(f"{unspecified} unit(s) of category 'unspecified' were imported as rooms (not walkable); check them in the editor")

    def read_relationships(self) -> set[str]:
        """Vertical connectors from elevator / escalator / stairs relationships. Returns the unit ids they cover."""
        covered: set[str] = set()
        openings = {str(o.get("id")): o for o in self.get("opening")}
        traversals = 0
        for feat in self.get("relationship"):
            props = _props(feat)
            category = str(props.get("category") or "")
            if category in ("traversal", "traversal.path"):
                traversals += 1
                continue
            if category not in RELATIONSHIP_CONNECTOR:
                self.skipped["relationship"][category or "?"] += 1
                continue
            refs = [props.get("origin"), *(props.get("intermediary") or []), props.get("destination")]
            stops: list[tuple[int, tuple[float, float], str]] = []  # (ordinal, point, role)
            for role, ref in zip(["origin", *["intermediary"] * len(props.get("intermediary") or []), "destination"], refs, strict=True):
                if not isinstance(ref, dict):
                    continue
                rid, rtype = str(ref.get("id")), ref.get("feature_type")
                if rtype == "unit" and rid in self.units:
                    unit_props = _props(self.units[rid])
                    point = _anchor_point(unit_props, self.unit_geom[rid])
                    if point is not None:
                        stops.append((self.unit_level[rid].ordinal, point, role))
                    covered.add(rid)
                elif rtype == "opening" and rid in openings:
                    oprops = _props(openings[rid])
                    level = self.levels.get(str(oprops.get("level_id")))
                    point = _anchor_point(oprops, _geometry(openings[rid]))
                    if level is not None and point is not None:
                        stops.append((level.ordinal, point, role))
            ordinals = sorted({s[0] for s in stops})
            if len(ordinals) < 2:
                self.skipped["relationship"][f"{category} on one level"] += 1
                continue
            connector = RELATIONSHIP_CONNECTOR[category]
            direction = None
            if connector == "escalator" and props.get("direction") == "directed":
                start = next((s for s in stops if s[2] == "origin"), None)
                end = next((s for s in stops if s[2] == "destination"), None)
                if start and end and start[0] != end[0]:
                    direction = "up" if end[0] > start[0] else "down"
            point = (sum(s[1][0] for s in stops) / len(stops), sum(s[1][1] for s in stops) / len(stops))
            self.add_candidate("connector", point, ordinals, name=self.text(props.get("name")), imdf_id=feat.get("id"), connectorType=connector, direction=direction, wheelchair="yes" if connector == "elevator" else None)
            if connector == "escalator" and direction is None:
                self.review_once("escalator_direction_unknown")
        if traversals:
            self.warnings.append(f"{traversals} one-way passage(s) (IMDF traversal relationships) are not converted; set one-way edges in the editor")
            self.review_once("one_way_passages")
        return covered

    def review_once(self, code: str) -> None:
        if code not in self.review:
            self.review.append(code)

    def place_amenities(self, amenities: list[tuple[dict[str, Any], str, list[str]]], covered_units: set[str]) -> None:
        for feat, category, unit_ids in amenities:
            props = _props(feat)
            point = _anchor_point(props, _geometry(feat))
            if point is None:
                self.skipped["amenity"]["no point"] += 1
                continue
            levels = sorted({self.unit_level[u].ordinal for u in unit_ids})
            first = self.unit_level[unit_ids[0]]
            name = self.text(props.get("name"))
            if category in AMENITY_GATE:
                code = gate_code(props.get("name"), props.get("alt_name"), self.language)
                if not code:
                    self.skipped["amenity"][f"{category} without a gate code"] += 1
                    continue
                self.add_candidate("gate", point, [first.ordinal], name=name, imdf_id=feat.get("id"), code=code)
            elif category in AMENITY_CONNECTOR:
                if all(u in covered_units for u in unit_ids):
                    continue
                covered_units.update(unit_ids)
                if len(levels) < 2:
                    self.connector_units.update(u for u in unit_ids)  # single-level amenity: the stacked-units pass decides
                    continue
                connector = AMENITY_CONNECTOR[category]
                self.add_candidate("connector", point, levels, name=name, imdf_id=feat.get("id"), connectorType=connector, wheelchair="yes" if connector == "elevator" else None)
                if connector == "escalator":
                    self.review_once("escalator_direction_unknown")
            elif category == "entry":
                self.add_candidate("entrance", point, [first.ordinal], name=name, imdf_id=feat.get("id"), wheelchair="yes" if _accessible(props) else None)
            elif category in AMENITY_FACILITY:
                facility = AMENITY_FACILITY[category]
                if facility == "check_in" and any(_inside(point, g) for g in self.facility_sections(first.floor_id, "check_in")):
                    continue  # the check-in area itself becomes the facility
                self.add_facility(facility, point, first, name=name, imdf_id=feat.get("id"), props=props)
            elif category.startswith("restroom"):
                self.add_facility("toilets", point, first, name=name, imdf_id=feat.get("id"), props=props)
            elif category.startswith("prayerroom"):
                self.add_facility("prayer_room", point, first, name=name, imdf_id=feat.get("id"), props=props)
            else:
                self.skipped["amenity"][category or "?"] += 1

    def facility_sections(self, floor_id: str, facility: str) -> list[BaseGeometry]:
        out = []
        for feat in self.get("section"):
            props = _props(feat)
            if SECTION_FACILITY.get(str(props.get("category") or "")) != facility:
                continue
            level = self.levels.get(str(props.get("level_id")))
            geom = _polygonal(_geometry(feat))
            if level is not None and level.floor_id == floor_id and geom is not None:
                out.append(geom)
        return out

    def place_section_facilities(self) -> None:
        for feat in self.get("section"):
            props = _props(feat)
            category = str(props.get("category") or "")
            facility = SECTION_FACILITY.get(category)
            if facility is None:
                continue
            level = self.levels.get(str(props.get("level_id")))
            geom = _polygonal(_geometry(feat))
            if level is None or geom is None:
                continue
            if facility == "baggage_claim" and any(_inside(p, geom) for p in self.facility_points[(level.floor_id, "baggage_claim")]):
                continue  # belts inside the hall are more precise targets
            point = _anchor_point(props, geom)
            if point is not None:
                self.add_facility(facility, point, level, name=self.text(props.get("name")), imdf_id=feat.get("id"))

    def place_occupants(self) -> None:
        anchors = {str(a.get("id")): a for a in self.get("anchor")}
        for feat in self.get("occupant"):
            props = _props(feat)
            category = str(props.get("category") or "")
            facility = occupant_facility(category)
            if facility is None:
                self.skipped["occupant"][category or "?"] += 1
                continue
            anchor = anchors.get(str(props.get("anchor_id")))
            uid = str(_props(anchor).get("unit_id")) if anchor else ""
            level = self.unit_level.get(uid)
            point = _anchor_point({}, _geometry(anchor)) if anchor else None
            if level is None or point is None:
                self.skipped["occupant"]["no anchor"] += 1
                continue
            self.add_facility(facility, point, level, name=self.text(props.get("name")), imdf_id=feat.get("id"), props=props)

    def read_fixtures_and_kiosks(self) -> None:
        for feat in self.get("fixture"):
            props = _props(feat)
            category = str(props.get("category") or "")
            level = self.levels.get(str(props.get("level_id")))
            geom = _polygonal(_geometry(feat))
            if level is None or geom is None:
                self.skipped["fixture"][category or "?"] += 1
                continue
            if category in FIXTURE_WALL:
                self.add_feature("wall", level, geom, imdf_id=feat.get("id"), imdf_category=category)
            elif category in FIXTURE_BLOCKING:
                self.add_feature("void", level, geom, imdf_id=feat.get("id"), imdf_category=category)
            elif category in FIXTURE_FACILITY:
                point = _anchor_point(props, geom)
                if point is not None:
                    self.add_facility(FIXTURE_FACILITY[category], point, level, name=self.text(props.get("name")), imdf_id=feat.get("id"))
            else:
                self.skipped["fixture"][category or "?"] += 1
        for feat in self.get("kiosk"):
            props = _props(feat)
            level = self.levels.get(str(props.get("level_id")))
            geom = _polygonal(_geometry(feat))
            if level is None or geom is None:
                self.skipped["kiosk"]["no level or polygon"] += 1
                continue
            self.add_feature("room", level, geom, name=self.text(props.get("name")), imdf_id=feat.get("id"), imdf_category="kiosk")

    def read_openings(self) -> None:
        for feat in self.get("opening"):
            props = _props(feat)
            category = str(props.get("category") or "")
            kind = OPENING_CANDIDATE.get(category)
            if kind is None:
                self.skipped["opening"][category or "?"] += 1
                continue
            if props.get("access_control"):
                self.skipped["opening"]["access-controlled"] += 1
                continue
            level = self.levels.get(str(props.get("level_id")))
            point = _anchor_point(props, _geometry(feat))
            if level is None or point is None:
                self.skipped["opening"]["no level or geometry"] += 1
                continue
            self.add_candidate(kind, point, [level.ordinal], name=self.text(props.get("name")), imdf_id=feat.get("id"), wheelchair="yes" if _accessible(props) else None)

    def stacked_connectors(self, covered: set[str]) -> None:
        """Connector units that no relationship or amenity describes: units of the same kind stacked on other levels form one connector."""
        pending = [u for u in self.connector_units if u not in covered]
        by_type: dict[str, list[str]] = defaultdict(list)
        for uid in pending:
            by_type[UNIT_CONNECTOR[str(_props(self.units[uid]).get("category"))]].append(uid)
        inferred = 0
        for connector, uids in by_type.items():
            parent = {u: u for u in uids}

            def find(u: str, parent: dict[str, str] = parent) -> str:
                while parent[u] != u:
                    parent[u] = parent[parent[u]]
                    u = parent[u]
                return u

            for i, a in enumerate(uids):
                for b in uids[i + 1:]:
                    if self.unit_level[a].ordinal == self.unit_level[b].ordinal:
                        continue
                    ga, gb = self.unit_geom[a], self.unit_geom[b]
                    if not ga.intersects(gb):
                        continue
                    if ga.intersection(gb).area >= STACK_OVERLAP * min(ga.area, gb.area):
                        parent[find(a)] = find(b)
            groups: dict[str, list[str]] = defaultdict(list)
            for u in uids:
                groups[find(u)].append(u)
            for members in groups.values():
                ordinals = sorted({self.unit_level[u].ordinal for u in members})
                if len(ordinals) < 2:
                    self.skipped["connector"][f"{connector} unit on one level"] += 1
                    continue
                shape_ = unary_union([self.unit_geom[u] for u in members])
                common = self.unit_geom[members[0]]
                for u in members[1:]:
                    inter = common.intersection(self.unit_geom[u])
                    common = inter if not inter.is_empty else common
                p = (common if not common.is_empty else shape_).representative_point()
                self.add_candidate("connector", (p.x, p.y), ordinals, connectorType=connector, imdfId=",".join(sorted(members))[:200], wheelchair="yes" if connector == "elevator" else None)
                inferred += 1
                if connector == "escalator":
                    self.review_once("escalator_direction_unknown")
        if inferred:
            self.warnings.append(f"{inferred} vertical connector(s) were inferred from units stacked on several levels; check the floors they connect")
            self.review_once("connectors_inferred")

    def run(self) -> ImdfConversion:
        venue = next(iter(self.get("venue")), None)
        venue_props = _props(venue) if venue else {}
        venue_category = str(venue_props.get("category") or "")
        if venue is None:
            self.warnings.append("venue.geojson is missing (IMDF requires one venue)")
        elif venue_category not in ("airport", "airport.intl"):
            self.warnings.append(f"the venue category is '{venue_category}', not an airport")
        floors = self.read_levels()
        self.index_units()
        self.read_sections()
        terminals = self.read_geofences()
        amenities = self.read_amenities()
        self.read_units()
        covered = self.read_relationships()
        self.read_fixtures_and_kiosks()  # belts before baggage halls
        self.place_amenities(amenities, covered)
        self.place_section_facilities()
        self.place_occupants()
        self.read_openings()
        self.stacked_connectors(covered)
        for ftype in ("detail", "footprint"):
            if self.get(ftype):
                self.skipped["other"][ftype] += len(self.get(ftype))

        zones = Counter(z["zone"] for z in self.zones)
        if not zones:
            self.review_once("no_security_zones")
        if any(t == "passport" for areas in self.checkpoint_areas.values() for t, _ in areas):
            self.review_once("international_zones")
        if venue_category in ("airport", "airport.intl") or venue is None:
            self.review_once("customs_not_in_imdf")
        if self.cand_kind.get("gate"):
            self.review_once("gate_status_unknown")

        address = next(iter(self.get("address")), None)
        address_props = _props(address) if address else {}
        manifest = self.archive.manifest
        summary: dict[str, Any] = {
            "manifest": {"version": manifest.get("version"), "created": manifest.get("created"), "generatedBy": manifest.get("generated_by"), "language": manifest.get("language")},
            "venue": {"name": self.text(venue_props.get("name")), "category": venue_category or None, "locality": address_props.get("locality"), "country": address_props.get("country")},
            "floors": [{"floorId": f["id"], "ordinal": f["ordinal"], "shortLabel": f["shortLabel"], "name": f["name"], "category": f.get("imdfCategory"), "buildings": f["buildings"]} for f in floors],
            "buildings": [n for n in (_label(_props(b).get("name"), self.language) for b in self.get("building")) if n],
            "terminals": terminals,
            "featureCounts": {ftype: len(items) for ftype, items in sorted(self.archive.features.items())},
            "featuresByKind": dict(sorted(self.by_kind.items())),
            "zones": dict(sorted(zones.items())),
            "candidates": dict(sorted(self.cand_kind.items())),
            "skipped": {group: dict(sorted(counts.items())) for group, counts in sorted(self.skipped.items()) if counts},
            "review": self.review,
        }
        for group, counts in summary["skipped"].items():
            if group == "duplicate":
                continue
            listed = ", ".join(f"{cat} ({n})" for cat, n in list(counts.items())[:12])
            self.warnings.append(f"not converted – {group}: {listed}")
        collection = {
            "type": "FeatureCollection",
            "floors": [{k: v for k, v in f.items() if k in ("id", "level", "ordinal", "code", "shortLabel", "name") and v is not None} for f in floors],
            "zones": self.zones,
            "features": self.features,
        }
        return ImdfConversion(collection=collection, candidates=self.candidates, warnings=self.warnings, summary=summary)


def _inside(point: tuple[float, float], geom: BaseGeometry) -> bool:
    return geom.buffer(1e-6).contains(Point(point))


def convert_archive(archive: ImdfArchive) -> ImdfConversion:
    """Converts a read archive (see module docstring for the output)."""
    return _Converter(archive).run()


def convert_bytes(data: bytes) -> ImdfConversion:
    return convert_archive(read_archive(data))


__all__ = [
    "FEATURE_TYPES", "IMDF_VERSION", "ImdfArchive", "ImdfConversion", "ImdfError", "convert_archive", "convert_bytes", "gate_code",
    "labels_text", "occupant_facility", "read_archive",
]
