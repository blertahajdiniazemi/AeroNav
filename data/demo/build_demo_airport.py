#!/usr/bin/env python3
"""Generate the fictional demonstration airport "AeroNav International – DEMO".

The airport is FICTIONAL. It exists so that the complete navigation system (multi-floor
map, zones, checkpoints, routing graph, instructions, accessibility) can be demonstrated
without using an unlicensed layout of a real airport. It is placed at Null Island
(0° N, 0° E), a well-known placeholder location, to make its fictional nature obvious.

Output: ``aeronav-demo.map-package.json`` next to this script, following the
``aeronav.map-package/1`` schema documented in ``docs/map-package-format.md``.

Run:  python3 data/demo/build_demo_airport.py
"""
from __future__ import annotations

import json
import math
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

try:
    from shapely.geometry import LineString, Polygon
except ImportError:  # pragma: no cover - shapely is only used for validation
    LineString = Polygon = None  # type: ignore

OUT = Path(__file__).with_name("aeronav-demo.map-package.json")

# ----------------------------------------------------------------------------
# Coordinate helpers (local metres -> WGS84 near Null Island)
# ----------------------------------------------------------------------------
M_PER_DEG_LAT = 110_574.0
M_PER_DEG_LON = 111_320.0


def to_lonlat(x: float, y: float) -> list[float]:
    return [round(x / M_PER_DEG_LON, 8), round(y / M_PER_DEG_LAT, 8)]


def ring(x0: float, y0: float, x1: float, y1: float) -> list[list[float]]:
    """Closed rectangle ring in lon/lat."""
    pts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]
    return [to_lonlat(x, y) for x, y in pts]


def poly(x0, y0, x1, y1) -> dict:
    return {"type": "Polygon", "coordinates": [ring(x0, y0, x1, y1)]}


def t3(en: str, sq: str, de: str) -> dict:
    return {"en": en, "sq": sq, "de": de}


def same(name: str) -> dict:
    """Brand/proper names are not translated."""
    return {"en": name, "sq": name, "de": name}


# ----------------------------------------------------------------------------
# Data model
# ----------------------------------------------------------------------------
@dataclass
class Node:
    id: str
    x: float
    y: float
    floor: str
    terminal: str | None
    zone: str
    type: str
    accessible: bool = True
    name: dict | None = None
    ref: str | None = None


@dataclass
class Edge:
    id: str
    frm: str
    to: str
    type: str
    distance: float
    duration: float | None
    direction: str  # both | oneway
    accessible: bool = True
    status: str = "open"
    checkpoint: str | None = None
    zone_transition: bool = False


@dataclass
class Builder:
    nodes: dict[str, Node] = field(default_factory=dict)
    edges: dict[str, Edge] = field(default_factory=dict)
    gates: list[dict] = field(default_factory=list)
    facilities: list[dict] = field(default_factory=list)
    checkpoints: list[dict] = field(default_factory=list)
    features: list[dict] = field(default_factory=list)
    zones: list[dict] = field(default_factory=list)
    walls: dict[str, list[tuple[tuple[float, float], tuple[float, float]]]] = field(
        default_factory=dict
    )

    # -- nodes ---------------------------------------------------------------
    def node(self, x, y, floor, terminal, zone, type_="corridor", accessible=True, name=None, ref=None, key=None) -> Node:
        nid = key or f"n_{terminal or 'X'}_{floor}_{type_}_{int(x)}_{int(y)}"
        if nid in self.nodes:
            return self.nodes[nid]
        n = Node(nid, x, y, floor, terminal, zone, type_, accessible, name, ref)
        self.nodes[nid] = n
        return n

    # -- edges ---------------------------------------------------------------
    def edge(self, a: Node, b: Node, type_="corridor", direction="both", accessible=True, duration=None, distance=None, checkpoint=None, status="open") -> Edge:
        if distance is None:
            distance = math.dist((a.x, a.y), (b.x, b.y))
        eid = f"e_{a.id}__{b.id}"
        if eid in self.edges:
            return self.edges[eid]
        e = Edge(eid, a.id, b.id, type_, round(distance, 2), duration, direction, accessible, status, checkpoint, a.zone != b.zone)
        self.edges[eid] = e
        return e

    def chain(self, nodes: list[Node], type_="corridor", **kw) -> None:
        for a, b in zip(nodes, nodes[1:]):
            self.edge(a, b, type_, **kw)

    # -- walls ---------------------------------------------------------------
    def wall(self, floor: str, x0, y0, x1, y1, gaps: Iterable[tuple[float, float]] = ()):
        """Axis-aligned wall segment with optional gaps (doors/openings) along its axis."""
        segs = []
        if y0 == y1:  # horizontal
            lo, hi = sorted((x0, x1))
            cur = lo
            for g0, g1 in sorted(gaps):
                if g0 > cur:
                    segs.append(((cur, y0), (g0, y0)))
                cur = max(cur, g1)
            if cur < hi:
                segs.append(((cur, y0), (hi, y0)))
        else:  # vertical
            lo, hi = sorted((y0, y1))
            cur = lo
            for g0, g1 in sorted(gaps):
                if g0 > cur:
                    segs.append(((x0, cur), (x0, g0)))
                cur = max(cur, g1)
            if cur < hi:
                segs.append(((x0, cur), (x0, hi)))
        self.walls.setdefault(floor, []).extend(segs)
        for (ax, ay), (bx, by) in segs:
            self.features.append(
                {
                    "type": "Feature",
                    "properties": {"kind": "wall", "floorId": floor},
                    "geometry": {"type": "LineString", "coordinates": [to_lonlat(ax, ay), to_lonlat(bx, by)]},
                }
            )

    def area(self, kind: str, floor: str, x0, y0, x1, y1, terminal=None, zone=None, name=None, extra=None):
        props = {"kind": kind, "floorId": floor}
        if terminal:
            props["terminalId"] = terminal
        if zone:
            props["zone"] = zone
        if name:
            props["name"] = name
        if extra:
            props.update(extra)
        self.features.append({"type": "Feature", "properties": props, "geometry": poly(x0, y0, x1, y1)})

    def zone(self, zid: str, floor: str, terminal: str | None, kind: str, name: dict, x0, y0, x1, y1):
        self.zones.append({"id": zid, "floorId": floor, "terminalId": terminal, "zone": kind, "name": name, "geometry": poly(x0, y0, x1, y1)})

    # -- POIs ----------------------------------------------------------------
    def facility(self, fid, category, name, floor, terminal, zone, x, y, attach: Node, desc=None, hours=None, wheelchair="yes", room=None, extra=None):
        n = self.node(x, y, floor, terminal, zone, "facility", True, name, fid, key=f"n_fac_{fid}")
        self.edge(attach, n, "corridor")
        rec = {
            "id": fid,
            "category": category,
            "name": name,
            "description": desc,
            "terminalId": terminal,
            "floorId": floor,
            "zone": zone,
            "coordinates": to_lonlat(x, y),
            "nodeId": n.id,
            "openingHours": hours,
            "accessibility": {"wheelchair": wheelchair},
            "source": "aeronav-demo",
            "verifiedAt": None,
            "sponsored": False,
        }
        if extra:
            rec.update(extra)
        self.facilities.append(rec)
        if room:
            rx0, ry0, rx1, ry1 = room
            self.area("room", floor, rx0, ry0, rx1, ry1, terminal, zone, name, {"category": category, "facilityId": fid})
        return n

    def gate(self, code, floor, terminal, zone, x, y, attach: Node):
        gid = f"gate_{code}"
        n = self.node(x, y, floor, terminal, zone, "gate", True, same(f"Gate {code}"), gid, key=f"n_{gid}")
        self.edge(attach, n, "corridor")
        self.gates.append({"id": gid, "code": code, "terminalId": terminal, "floorId": floor, "zone": zone, "coordinates": to_lonlat(x, y), "nodeId": n.id, "status": "open"})
        return n

    def vertical(self, kind: str, x, y, terminal, floor_a, floor_b, zone_a, zone_b, attach_a: Node, attach_b: Node, name: dict, oneway=False, level_delta=1):
        """Elevator / escalator / stairs connecting two floors at the same (x, y)."""
        accessible = kind == "elevator"
        key_a = f"n_{terminal}_{floor_a}_{kind}_{int(x)}_{int(y)}"
        key_b = f"n_{terminal}_{floor_b}_{kind}_{int(x)}_{int(y)}"
        na = self.node(x, y, floor_a, terminal, zone_a, kind, accessible, name, key=key_a)
        nb = self.node(x, y, floor_b, terminal, zone_b, kind, accessible, name, key=key_b)
        self.edge(attach_a, na, "corridor")
        self.edge(attach_b, nb, "corridor")
        duration = {"elevator": 60 + 10 * level_delta, "escalator": 30 * level_delta, "stairs": 40 * level_delta}[kind]
        self.edge(na, nb, kind, "oneway" if oneway else "both", accessible, duration, distance=4.0 * level_delta)
        return na, nb

    def checkpoint(self, cid, ctype, name, floor, terminal, a: Node, b: Node, both_ways=False):
        e1 = self.edge(a, b, ctype, "oneway", True, 0, checkpoint=cid)
        edge_ids = [e1.id]
        if both_ways:
            e2 = self.edge(b, a, ctype, "oneway", True, 0, checkpoint=cid)
            edge_ids.append(e2.id)
        self.checkpoints.append({"id": cid, "type": {"security_checkpoint": "security", "passport_control": "passport", "customs": "customs"}[ctype], "name": name, "floorId": floor, "terminalId": terminal, "fromZone": a.zone, "toZone": b.zone, "coordinates": to_lonlat((a.x + b.x) / 2, (a.y + b.y) / 2), "edgeIds": edge_ids})


# ----------------------------------------------------------------------------
# Terminal construction
# ----------------------------------------------------------------------------
L0, L1, L2 = "L0", "L1", "L2"
LAND, AIR, INTL, ARR, ARR_INTL = "landside", "airside", "airside_international", "arrivals", "arrivals_international"

T_NAMES = {"A": t3("Terminal A", "Terminali A", "Terminal A"), "B": t3("Terminal B", "Terminali B", "Terminal B")}


def build_terminal(b: Builder, T: str, ox: float, international: bool) -> dict[str, Node]:
    """Build one terminal. ``ox`` is the x offset. Returns key nodes used for connectors."""
    air_zone = INTL if international else AIR
    arr_corr_zone = ARR_INTL if international else ARR
    X = lambda x: ox + x  # noqa: E731
    out: dict[str, Node] = {}

    # ---------------- building footprints & zones ----------------
    for fl in (L0, L1):
        b.area("building", fl, X(0), 0, X(300), 150, T)
    b.area("building", L2, X(60), 76, X(240), 150, T)
    b.area("exterior", L0, X(-20), -50, X(320), 0, T, LAND, t3("Forecourt", "Sheshi para terminalit", "Vorplatz"))
    b.area("exterior", L1, X(100), -24, X(200), 0, T, LAND, t3("Departures drop-off", "Zbritja për nisjet", "Vorfahrt Abflug"))

    b.zone(f"z_{T}_L0_landside", L0, T, LAND, t3("Arrivals hall (public)", "Salla e mbërritjeve (publike)", "Ankunftshalle (öffentlich)"), X(0), 0, X(300), 60)
    b.zone(f"z_{T}_L0_baggage", L0, T, ARR, t3("Baggage reclaim", "Marrja e bagazheve", "Gepäckausgabe"), X(0), 60, X(300), 118)
    b.zone(f"z_{T}_L0_arrcorr", L0, T, arr_corr_zone, t3("Arrivals corridor", "Korridori i mbërritjeve", "Ankunftskorridor"), X(0), 118, X(300), 150)
    b.zone(f"z_{T}_L1_landside", L1, T, LAND, t3("Check-in hall (public)", "Salla e check-in (publike)", "Check-in-Halle (öffentlich)"), X(0), 0, X(300), 60)
    b.zone(f"z_{T}_L1_airside", L1, T, air_zone, t3("Departures concourse", "Salla e nisjeve", "Abflugbereich"), X(0), 76 if not international else 94, X(300), 150)
    b.zone(f"z_{T}_L2_airside", L2, T, air_zone, t3("Upper level", "Kati i sipërm", "Obere Ebene"), X(60), 76, X(240), 150)
    if international:
        b.zone(f"z_{T}_L1_transit", L1, T, AIR, t3("Transit area (before passport control)", "Zona e tranzitit (para kontrollit të pasaportave)", "Transitbereich (vor der Passkontrolle)"), X(120), 76, X(180), 94)

    # restricted staff areas behind the screening zone
    cut = 94 if international else 76
    b.area("restricted", L1, X(0), 60, X(120), cut, T, "restricted", t3("Staff only", "Vetëm për stafin", "Nur für Personal"))
    b.area("restricted", L1, X(180), 60, X(300), cut, T, "restricted", t3("Staff only", "Vetëm për stafin", "Nur für Personal"))
    b.area("checkpoint_area", L1, X(120), 60, X(180), 76, T, None, t3(f"Security control {T}", f"Kontrolli i sigurisë {T}", f"Sicherheitskontrolle {T}"))
    if international:
        b.area("checkpoint_area", L1, X(120), 76, X(180), 94, T, None, t3(f"Passport control {T}", f"Kontrolli i pasaportave {T}", f"Passkontrolle {T}"))
        b.area("checkpoint_area", L0, X(140), 118, X(160), 130, T, None, t3(f"Passport control (arrivals) {T}", f"Kontrolli i pasaportave (mbërritje) {T}", f"Passkontrolle (Ankunft) {T}"))
    b.area("checkpoint_area", L0, X(140), 54, X(160), 66, T, None, t3(f"Customs exit {T}", f"Dalja e doganës {T}", f"Zollausgang {T}"))

    # ---------------- walls ----------------
    for fl in (L0, L1):
        b.wall(fl, X(0), 0, X(300), 0, gaps=[(X(140), X(160))])  # south wall with main entrance
        b.wall(fl, X(0), 150, X(300), 150)  # north wall (apron side)
    # L0 side walls: gap for the landside walkway (y 12..28) on the connector side
    b.wall(L0, X(0), 0, X(0), 150, gaps=[(12, 28)] if T == "B" else [])
    b.wall(L0, X(300), 0, X(300), 150, gaps=[(12, 28)] if T == "A" else [])
    # L1 side walls: gap for the airside skybridge (y 95..107)
    b.wall(L1, X(0), 0, X(0), 150, gaps=[(95, 107)] if T == "B" else [])
    b.wall(L1, X(300), 0, X(300), 150, gaps=[(95, 107)] if T == "A" else [])
    # L0 interior: landside | baggage (customs exit gap), baggage | arrivals corridor (passage gap)
    b.wall(L0, X(0), 60, X(300), 60, gaps=[(X(140), X(160))])
    b.wall(L0, X(0), 118, X(300), 118, gaps=[(X(140), X(160))])
    # L1 interior: landside | security
    b.wall(L1, X(0), 60, X(300), 60, gaps=[(X(120), X(180))])
    b.wall(L1, X(120), 60, X(120), cut)
    b.wall(L1, X(180), 60, X(180), cut)
    b.wall(L1, X(0), cut, X(300), cut, gaps=[(X(120), X(180))])
    # L2 boundary
    b.wall(L2, X(60), 76, X(240), 76)
    b.wall(L2, X(60), 150, X(240), 150)
    b.wall(L2, X(60), 76, X(60), 150)
    b.wall(L2, X(240), 76, X(240), 150)

    # ---------------- L0 landside ----------------
    xs = [20, 60, 100, 150, 200, 240, 280]
    l0c = [b.node(X(x), 30, L0, T, LAND, "corridor") for x in xs]
    b.chain(l0c)
    b.area("corridor", L0, X(10), 24, X(290), 36, T, LAND)
    out["l0_corridor_east"] = l0c[-1]
    out["l0_corridor_west"] = l0c[0]
    ent0 = b.node(X(150), 0, L0, T, LAND, "entrance", True, t3(f"Main entrance {T}", f"Hyrja kryesore {T}", f"Haupteingang {T}"))
    b.edge(l0c[3], ent0, "door")
    fore = b.node(X(150), -14, L0, T, LAND, "junction")
    b.edge(ent0, fore, "corridor")
    b.facility(f"fac_{T}_taxi", "taxi", t3(f"Taxi rank {T}", f"Vendqëndrimi i taksive {T}", f"Taxistand {T}"), L0, T, LAND, X(195), -14, fore)
    b.facility(f"fac_{T}_bus", "bus", t3(f"Bus stop {T}", f"Stacioni i autobusit {T}", f"Bushaltestelle {T}"), L0, T, LAND, X(105), -14, fore)
    park = b.node(X(60), -14, L0, T, LAND, "junction")
    b.edge(fore, park, "corridor")
    b.facility(f"fac_{T}_parking", "parking", t3(f"Parking P{1 if T == 'A' else 2}", f"Parkingu P{1 if T == 'A' else 2}", f"Parkhaus P{1 if T == 'A' else 2}"), L0, T, LAND, X(60), -40, park)

    b.facility(f"fac_{T}_L0_info", "information", t3("Information desk", "Sporteli i informacionit", "Informationsschalter"), L0, T, LAND, X(165), 18, l0c[3], hours={"text": "24/7"})
    b.facility(f"fac_{T}_L0_toilets_w", "toilets", t3("Toilets", "Tualetet", "Toiletten"), L0, T, LAND, X(14), 50, l0c[0], room=(X(2), 44, X(26), 58))
    if T == "A":
        b.facility("fac_A_L0_carrental", "car_rental", same("AeroNav Car Rental Centre"), L0, T, LAND, X(40), 14, l0c[1], room=(X(28), 2, X(56), 20), hours={"text": "06:00–23:00"})
        b.facility("fac_A_L0_cafe", "cafe", same("Gate Zero Café"), L0, T, LAND, X(240), 14, l0c[5], room=(X(222), 2, X(258), 20), hours={"text": "05:00–22:00"})
        b.facility("fac_A_L0_atm", "atm", t3("ATM", "Bankomat", "Geldautomat"), L0, T, LAND, X(284), 14, l0c[6])
        b.facility("fac_A_L0_exchange", "currency_exchange", t3("Currency exchange", "Këmbimi valutor", "Geldwechsel"), L0, T, LAND, X(200), 50, l0c[4], room=(X(190), 46, X(210), 58))
    else:
        b.facility("fac_B_L0_tourist", "information", t3("Tourist information", "Informacioni turistik", "Touristeninformation"), L0, T, LAND, X(40), 14, l0c[1], room=(X(28), 2, X(56), 20))
        b.facility("fac_B_L0_bakery", "cafe", same("Terminal B Bakery"), L0, T, LAND, X(240), 14, l0c[5], room=(X(222), 2, X(258), 20), hours={"text": "05:30–21:00"})
        b.facility("fac_B_L0_hotelshuttle", "bus", t3("Hotel shuttle stop", "Stacioni i autobusit të hotelit", "Hotelshuttle-Haltestelle"), L0, T, LAND, X(284), 14, l0c[6])
        b.facility("fac_B_L0_baby", "baby_care", t3("Baby changing room", "Dhoma për ndërrimin e bebeve", "Wickelraum"), L0, T, LAND, X(200), 50, l0c[4], room=(X(192), 46, X(208), 58))

    # ---------------- L0 arrivals (baggage) ----------------
    bxs = [40, 100, 150, 200, 260]
    bag = [b.node(X(x), 90, L0, T, ARR, "corridor") for x in bxs]
    b.chain(bag)
    b.area("corridor", L0, X(10), 84, X(290), 96, T, ARR)
    for i, x in enumerate([60, 120, 180, 240], start=1):
        attach = min(bag, key=lambda n: abs(n.x - X(x)))
        b.facility(f"fac_{T}_belt{i}", "baggage_claim", t3(f"Baggage belt {T}{i}", f"Shiriti i bagazheve {T}{i}", f"Gepäckband {T}{i}"), L0, T, ARR, X(x), 106, attach, room=(X(x - 12), 100, X(x + 12), 114))
    b.facility(f"fac_{T}_L0_bagservice", "baggage_services", t3("Baggage services / Lost & found", "Shërbimi i bagazheve / Sendet e gjetura", "Gepäckservice / Fundbüro"), L0, T, ARR, X(284), 76, bag[-1], room=(X(272), 66, X(298), 84))
    b.facility(f"fac_{T}_L0_toilets_arr", "toilets", t3("Toilets", "Tualetet", "Toiletten"), L0, T, ARR, X(16), 76, bag[0], room=(X(2), 66, X(28), 84))

    # customs exit (one-way arrivals -> landside)
    cx_in = b.node(X(150), 66, L0, T, ARR, "checkpoint", True, t3(f"Customs exit {T}", f"Dalja e doganës {T}", f"Zollausgang {T}"))
    cx_out = b.node(X(150), 54, L0, T, LAND, "checkpoint", True, t3(f"Customs exit {T}", f"Dalja e doganës {T}", f"Zollausgang {T}"))
    b.edge(bag[2], cx_in, "corridor")
    b.edge(cx_out, l0c[3], "corridor")
    b.checkpoint(f"cp_{T}_customs", "customs", t3(f"Customs exit {T}", f"Dalja e doganës {T}", f"Zollausgang {T}"), L0, T, cx_in, cx_out)

    # arrivals corridor L0 (from gates); passport control for international terminal
    axs = [95, 125, 155]
    arrc = [b.node(X(x), 135, L0, T, arr_corr_zone, "corridor") for x in axs]
    b.chain(arrc)
    b.area("corridor", L0, X(85), 129, X(165), 141, T, arr_corr_zone)
    if international:
        pc_a = b.node(X(150), 126, L0, T, ARR_INTL, "checkpoint", True, t3(f"Passport control (arrivals) {T}", f"Kontrolli i pasaportave (mbërritje) {T}", f"Passkontrolle (Ankunft) {T}"))
        pc_b = b.node(X(150), 112, L0, T, ARR, "checkpoint", True, t3(f"Passport control (arrivals) {T}", f"Kontrolli i pasaportave (mbërritje) {T}", f"Passkontrolle (Ankunft) {T}"))
        b.edge(arrc[2], pc_a, "corridor")
        b.checkpoint(f"cp_{T}_passport_arrivals", "passport_control", t3(f"Passport control (arrivals) {T}", f"Kontrolli i pasaportave (mbërritje) {T}", f"Passkontrolle (Ankunft) {T}"), L0, T, pc_a, pc_b)
        b.edge(pc_b, bag[2], "corridor")
    else:
        passage = b.node(X(150), 118, L0, T, ARR, "junction")
        b.edge(arrc[2], passage, "door", "oneway")
        b.edge(passage, bag[2], "corridor")

    # ---------------- L1 landside (check-in) ----------------
    l1c = [b.node(X(x), 30, L1, T, LAND, "corridor") for x in xs]
    b.chain(l1c)
    b.area("corridor", L1, X(10), 24, X(290), 36, T, LAND)
    ent1 = b.node(X(150), 0, L1, T, LAND, "entrance", True, t3(f"Departures entrance {T}", f"Hyrja e nisjeve {T}", f"Abflug-Eingang {T}"))
    b.edge(l1c[3], ent1, "door")
    drop = b.facility(f"fac_{T}_dropoff", "taxi", t3(f"Departures drop-off {T}", f"Zbritja për nisjet {T}", f"Vorfahrt Abflug {T}"), L1, T, LAND, X(150), -14, ent1)
    first = 1 if T == "A" else 25
    b.facility(f"fac_{T}_checkin_1", "check_in", t3(f"Check-in {T} {first:02d}–{first + 11:02d}", f"Check-in {T} {first:02d}–{first + 11:02d}", f"Check-in {T} {first:02d}–{first + 11:02d}"), L1, T, LAND, X(85), 48, l1c[1], room=(X(70), 44, X(100), 58))
    b.facility(f"fac_{T}_checkin_2", "check_in", t3(f"Check-in {T} {first + 12:02d}–{first + 23:02d}", f"Check-in {T} {first + 12:02d}–{first + 23:02d}", f"Check-in {T} {first + 12:02d}–{first + 23:02d}"), L1, T, LAND, X(205), 48, l1c[5], room=(X(190), 44, X(220), 58))
    b.facility(f"fac_{T}_kiosks", "self_check_in", t3("Self-service check-in", "Check-in vetëshërbyes", "Self-Service-Check-in"), L1, T, LAND, X(150), 44, l1c[3])
    b.facility(f"fac_{T}_L1_info", "information", t3("Information desk", "Sporteli i informacionit", "Informationsschalter"), L1, T, LAND, X(165), 18, l1c[3], hours={"text": "24/7"})
    b.facility(f"fac_{T}_L1_toilets_land", "toilets", t3("Toilets", "Tualetet", "Toiletten"), L1, T, LAND, X(14), 50, l1c[0], room=(X(2), 44, X(26), 58))
    if T == "A":
        b.facility("fac_A_L1_pharmacy", "pharmacy", same("AeroNav Pharmacy"), L1, T, LAND, X(30), 14, l1c[0], room=(X(14), 2, X(46), 20), hours={"text": "07:00–21:00"})
        b.facility("fac_A_L1_cafe_land", "cafe", same("Cloud Nine Coffee"), L1, T, LAND, X(270), 14, l1c[6], room=(X(252), 2, X(288), 20), hours={"text": "05:00–22:00"})
        b.facility("fac_A_L1_atm", "atm", t3("ATM", "Bankomat", "Geldautomat"), L1, T, LAND, X(285), 48, l1c[6])
    else:
        b.facility("fac_B_L1_medical", "medical", t3("Medical assistance point", "Pika e ndihmës mjekësore", "Sanitätsstation"), L1, T, LAND, X(30), 14, l1c[0], room=(X(14), 2, X(46), 20), hours={"text": "24/7"})
        b.facility("fac_B_L1_restaurant_land", "restaurant", same("Brasserie 420"), L1, T, LAND, X(270), 14, l1c[6], room=(X(252), 2, X(288), 20), hours={"text": "06:00–23:00"})
        b.facility("fac_B_L1_wrap", "baggage_services", t3("Baggage wrapping", "Ambalazhimi i bagazheve", "Gepäckverpackung"), L1, T, LAND, X(285), 48, l1c[6])

    # vertical landside L0 <-> L1 (both directions)
    b.vertical("escalator", X(60), 48, T, L0, L1, LAND, LAND, l0c[1], l1c[1], t3(f"Escalator {T} (landside)", f"Shkallët lëvizëse {T} (zona publike)", f"Rolltreppe {T} (öffentlicher Bereich)"))
    b.vertical("elevator", X(120), 48, T, L0, L1, LAND, LAND, l0c[2], l1c[2], t3(f"Elevator {T}1 (landside)", f"Ashensori {T}1 (zona publike)", f"Aufzug {T}1 (öffentlicher Bereich)"))
    b.vertical("stairs", X(240), 48, T, L0, L1, LAND, LAND, l0c[5], l1c[5], t3(f"Stairs {T} (landside)", f"Shkallët {T} (zona publike)", f"Treppe {T} (öffentlicher Bereich)"))
    b.vertical("elevator", X(260), 48, T, L0, L1, LAND, LAND, l0c[5], l1c[5], t3(f"Elevator {T}2 (landside)", f"Ashensori {T}2 (zona publike)", f"Aufzug {T}2 (öffentlicher Bereich)"))

    # ---------------- L1 security (+ passport for international) ----------------
    sec_in = b.node(X(150), 60, L1, T, LAND, "checkpoint", True, t3(f"Security control {T}", f"Kontrolli i sigurisë {T}", f"Sicherheitskontrolle {T}"))
    sec_out = b.node(X(150), 76, L1, T, AIR, "checkpoint", True, t3(f"Security control {T}", f"Kontrolli i sigurisë {T}", f"Sicherheitskontrolle {T}"))
    b.edge(l1c[3], sec_in, "corridor")
    b.checkpoint(f"cp_{T}_security", "security_checkpoint", t3(f"Security control {T}", f"Kontrolli i sigurisë {T}", f"Sicherheitskontrolle {T}"), L1, T, sec_in, sec_out)

    # ---------------- L1 airside concourse ----------------
    gxs = [20 + 30 * k for k in range(10)]
    conc = [b.node(X(x), 110, L1, T, air_zone, "corridor") for x in gxs]
    junction = b.node(X(150), 110, L1, T, air_zone, "junction")
    ordered = sorted(conc + [junction], key=lambda n: n.x)
    b.chain(ordered)
    b.area("corridor", L1, X(10), 104, X(290), 116, T, air_zone)
    out["l1_concourse_west"] = ordered[0]
    out["l1_concourse_east"] = ordered[-1]
    if international:
        pc_in = b.node(X(150), 80, L1, T, AIR, "checkpoint", True, t3(f"Passport control {T}", f"Kontrolli i pasaportave {T}", f"Passkontrolle {T}"))
        pc_out = b.node(X(150), 94, L1, T, INTL, "checkpoint", True, t3(f"Passport control {T}", f"Kontrolli i pasaportave {T}", f"Passkontrolle {T}"))
        b.edge(sec_out, pc_in, "corridor")
        b.checkpoint(f"cp_{T}_passport", "passport_control", t3(f"Passport control {T}", f"Kontrolli i pasaportave {T}", f"Passkontrolle {T}"), L1, T, pc_in, pc_out)
        b.edge(pc_out, junction, "corridor")
    else:
        b.edge(sec_out, junction, "corridor")

    gate_prefix = T
    gate_start = 1
    for k, x in enumerate(gxs):
        code = f"{gate_prefix}{gate_start + k}"
        b.gate(code, L1, T, air_zone, X(x), 142, conc[k])

    fy = 92 if not international else 103  # facility row south of the concourse
    near = lambda x: min(ordered, key=lambda n: abs(n.x - X(x)))  # noqa: E731
    if T == "A":
        b.facility("fac_A_L1_dutyfree", "duty_free", same("AeroNav Duty Free"), L1, T, air_zone, X(110), fy, near(110), room=(X(90), 78, X(130), 90), hours={"text": "05:00–22:00"})
        b.facility("fac_A_L1_cafe_air", "cafe", same("Cloud Nine Coffee – Gates A"), L1, T, air_zone, X(50), fy, near(50), room=(X(36), 78, X(64), 90), hours={"text": "05:00–22:00"})
        b.facility("fac_A_L1_restaurant", "restaurant", same("Runway Grill"), L1, T, air_zone, X(200), fy, near(200), room=(X(182), 78, X(218), 90), hours={"text": "06:00–22:00"})
        b.facility("fac_A_L1_bookshop", "shop", same("Departure Books & News"), L1, T, air_zone, X(80), fy, near(80), room=(X(68), 78, X(88), 90))
        b.facility("fac_A_L1_toilets_w", "toilets", t3("Toilets", "Tualetet", "Toiletten"), L1, T, air_zone, X(20), fy, near(20), room=(X(6), 78, X(34), 90))
        b.facility("fac_A_L1_toilets_e", "toilets", t3("Toilets", "Tualetet", "Toiletten"), L1, T, air_zone, X(275), fy, near(275), room=(X(262), 78, X(290), 90))
        b.facility("fac_A_L1_charging", "charging", t3("Charging station", "Stacioni i karikimit", "Ladestation"), L1, T, air_zone, X(240), fy, near(240))
        b.facility("fac_A_L1_electronics", "electronics", same("SkyTech Electronics"), L1, T, air_zone, X(245), 126, near(245), room=(X(238), 122, X(252), 134))
    else:
        b.facility("fac_B_L1_dutyfree", "duty_free", same("AeroNav Duty Free – Terminal B"), L1, T, air_zone, X(205), fy, near(205), room=(X(185), 95, X(225), 102), hours={"text": "05:00–23:00"})
        b.facility("fac_B_L1_restaurant", "restaurant", same("Meridian Kitchen"), L1, T, air_zone, X(75), fy, near(75), room=(X(58), 95, X(92), 102), hours={"text": "06:00–23:00"})
        b.facility("fac_B_L1_cafe", "cafe", same("Espresso 1 Bar"), L1, T, air_zone, X(265), fy, near(265), room=(X(254), 95, X(276), 102), hours={"text": "05:00–23:00"})
        b.facility("fac_B_L1_toilets_w", "toilets", t3("Toilets", "Tualetet", "Toiletten"), L1, T, air_zone, X(14), fy, near(14), room=(X(4), 95, X(24), 102))
        b.facility("fac_B_L1_toilets_e", "toilets", t3("Toilets", "Tualetet", "Toiletten"), L1, T, air_zone, X(290), fy, near(290), room=(X(282), 95, X(298), 102))
        b.facility("fac_B_L1_fashion", "fashion", same("Altitude Fashion"), L1, T, air_zone, X(240), fy, near(240), room=(X(230), 95, X(250), 102))
        b.facility("fac_B_L1_charging", "charging", t3("Charging station", "Stacioni i karikimit", "Ladestation"), L1, T, air_zone, X(185), 126, near(185))
        b.facility("fac_B_L1_pharmacy", "pharmacy", t3("Pharmacy", "Farmacia", "Apotheke"), L1, T, air_zone, X(40), fy, near(40), room=(X(28), 95, X(52), 102), hours={"text": "07:00–21:00"})

    # vertical airside L1 <-> L2 (both directions)
    vx = {"stairs": 135, "elevator": 150, "escalator": 165} if T == "A" else {"stairs": 100, "elevator": 115, "escalator": 130}
    vy = 92 if T == "A" else 98
    # ---------------- L2 upper level ----------------
    uxs = [90 + 30 * k for k in range(6)]
    up = [b.node(X(x), 110, L2, T, air_zone, "corridor") for x in uxs]
    b.chain(up)
    b.area("corridor", L2, X(80), 104, X(230), 116, T, air_zone)
    near2 = lambda x: min(up, key=lambda n: abs(n.x - X(x)))  # noqa: E731
    for kind, x in vx.items():
        label = {"stairs": t3(f"Stairs {T} (airside)", f"Shkallët {T} (zona e nisjeve)", f"Treppe {T} (Abflugbereich)"), "elevator": t3(f"Elevator {T}3 (airside)", f"Ashensori {T}3 (zona e nisjeve)", f"Aufzug {T}3 (Abflugbereich)"), "escalator": t3(f"Escalator {T} (airside)", f"Shkallët lëvizëse {T} (zona e nisjeve)", f"Rolltreppe {T} (Abflugbereich)")}[kind]
        b.vertical(kind, X(x), vy, T, L1, L2, air_zone, air_zone, near(x), near2(x), label)
    for k, x in enumerate(uxs):
        code = f"{gate_prefix}{11 + k}"
        b.gate(code, L2, T, air_zone, X(x), 142, up[k])
    if T == "A":
        b.facility("fac_A_L2_lounge", "lounge", same("Horizon Lounge"), L2, T, air_zone, X(95), 92, near2(95), room=(X(64), 78, X(126), 90), hours={"text": "05:00–22:00"}, desc=t3("Pay-per-use lounge with showers and workspaces.", "Sallë pritjeje me pagesë, me dushe dhe vende pune.", "Lounge gegen Gebühr mit Duschen und Arbeitsplätzen."))
        b.facility("fac_A_L2_restaurant", "restaurant", same("Altitude Restaurant"), L2, T, air_zone, X(220), 92, near2(220), room=(X(198), 78, X(238), 90), hours={"text": "11:00–22:00"})
        b.facility("fac_A_L2_prayer", "prayer_room", t3("Prayer room", "Dhoma e lutjeve", "Gebetsraum"), L2, T, air_zone, X(185), 92, near2(185), room=(X(176), 78, X(194), 90), hours={"text": "24/7"})
        b.facility("fac_A_L2_toilets", "toilets", t3("Toilets", "Tualetet", "Toiletten"), L2, T, air_zone, X(235), 125, near2(235))
        b.facility("fac_A_L2_smoking", "smoking_area", t3("Smoking terrace", "Tarraca për duhanpirës", "Raucherterrasse"), L2, T, air_zone, X(66), 130, near2(90), wheelchair="yes")
        b.facility("fac_A_L2_kids", "family", t3("Children's play area", "Këndi i lojërave për fëmijë", "Kinderspielbereich"), L2, T, air_zone, X(120), 126, near2(120))
    else:
        b.facility("fac_B_L2_lounge", "lounge", same("Skyline Lounge"), L2, T, air_zone, X(165), 92, near2(165), room=(X(140), 78, X(190), 90), hours={"text": "05:00–23:00"})
        b.facility("fac_B_L2_foodcourt", "fast_food", same("Runway Food Court"), L2, T, air_zone, X(215), 92, near2(215), room=(X(196), 78, X(236), 90), hours={"text": "06:00–23:00"})
        b.facility("fac_B_L2_toilets", "toilets", t3("Toilets", "Tualetet", "Toiletten"), L2, T, air_zone, X(70), 92, near2(90), room=(X(62), 78, X(80), 90))
        b.facility("fac_B_L2_baby", "baby_care", t3("Baby changing room", "Dhoma për ndërrimin e bebeve", "Wickelraum"), L2, T, air_zone, X(235), 125, near2(235))
        b.facility("fac_B_L2_medical", "medical", t3("Medical assistance point", "Pika e ndihmës mjekësore", "Sanitätsstation"), L2, T, air_zone, X(66), 128, near2(90), hours={"text": "24/7"})
        b.facility("fac_B_L2_prayer", "prayer_room", t3("Prayer room", "Dhoma e lutjeve", "Gebetsraum"), L2, T, air_zone, X(150), 126, near2(150), hours={"text": "24/7"})

    # arrivals descents L1 airside -> L0 arrivals (one-way)
    dx = {"escalator": 95, "stairs": 125, "elevator": 155}
    for kind, x in dx.items():
        label = t3(f"{kind.capitalize()} to arrivals {T}", {"escalator": "Shkallët lëvizëse për mbërritjet", "stairs": "Shkallët për mbërritjet", "elevator": "Ashensori për mbërritjet"}[kind] + f" {T}", {"escalator": "Rolltreppe zur Ankunft", "stairs": "Treppe zur Ankunft", "elevator": "Aufzug zur Ankunft"}[kind] + f" {T}")
        attach_l0 = min(arrc, key=lambda n: abs(n.x - X(x)))
        attach_l1 = near(x)
        b.vertical(kind, X(x), 135, T, L1, L0, air_zone, arr_corr_zone, attach_l1, attach_l0, label, oneway=True)
    b.area("corridor", L1, X(85), 129, X(165), 141, T, air_zone)
    return out


def build() -> dict:
    b = Builder()
    a = build_terminal(b, "A", 0, international=False)
    bb = build_terminal(b, "B", 420, international=True)

    # ---------------- connectors ----------------
    # L0 landside covered walkway between the terminals (public)
    b.area("building", L0, 300, 8, 420, 32, None)
    b.zone("z_walkway_L0", L0, None, LAND, t3("Covered walkway (public)", "Kalimi i mbuluar (publik)", "Überdachter Gang (öffentlich)"), 300, 8, 420, 32)
    b.area("corridor", L0, 300, 14, 420, 26, None, LAND)
    b.wall(L0, 300, 8, 420, 8, gaps=[(354, 366)])  # gap towards the railway station
    b.wall(L0, 300, 32, 420, 32)
    w = [b.node(x, 20, L0, None, LAND, "corridor") for x in (310, 360, 410)]
    b.edge(a["l0_corridor_east"], w[0], "corridor")  # (280,30) -> (310,20)
    b.chain(w)
    b.edge(w[2], bb["l0_corridor_west"], "corridor")  # (410,20) -> (440,30)
    station_door = b.node(360, 8, L0, None, LAND, "entrance", True, t3("Railway station entrance", "Hyrja e stacionit hekurudhor", "Eingang Bahnhof"))
    b.edge(w[1], station_door, "door")
    b.facility("fac_station", "train", same("AeroNav Airport Station"), L0, None, LAND, 360, -20, station_door, desc=t3("Regional and airport express trains. Platforms are reached by stairs and elevator from the station entrance.", "Trena rajonalë dhe ekspres të aeroportit. Platformat arrihen me shkallë dhe ashensor nga hyrja e stacionit.", "Regional- und Flughafen-Expresszüge. Die Bahnsteige erreichen Sie über Treppe und Aufzug vom Bahnhofseingang."))
    b.area("exterior", L0, 330, -40, 390, 8, None, LAND, t3("Railway station", "Stacioni hekurudhor", "Bahnhof"))

    # L1 airside skybridge with passport control at the Terminal A end
    b.area("building", L1, 300, 95, 420, 107, None)
    b.zone("z_skybridge_L1", L1, None, INTL, t3("Skybridge (international airside)", "Ura lidhëse (zona ndërkombëtare)", "Verbindungsbrücke (internationaler Bereich)"), 316, 95, 420, 107)
    b.area("checkpoint_area", L1, 300, 95, 316, 107, None, None, t3("Passport control (Terminal A ↔ B)", "Kontrolli i pasaportave (Terminali A ↔ B)", "Passkontrolle (Terminal A ↔ B)"))
    b.area("corridor", L1, 316, 97, 420, 105, None, INTL)
    b.wall(L1, 300, 95, 420, 95)
    b.wall(L1, 300, 107, 420, 107)
    pc_a = b.node(300, 101, L1, None, AIR, "checkpoint", True, t3("Passport control A ↔ B", "Kontrolli i pasaportave A ↔ B", "Passkontrolle A ↔ B"))
    pc_b = b.node(316, 101, L1, None, INTL, "checkpoint", True, t3("Passport control A ↔ B", "Kontrolli i pasaportave A ↔ B", "Passkontrolle A ↔ B"))
    b.edge(a["l1_concourse_east"], pc_a, "corridor")
    b.checkpoint("cp_skybridge_passport", "passport_control", t3("Passport control (Terminal A ↔ B)", "Kontrolli i pasaportave (Terminali A ↔ B)", "Passkontrolle (Terminal A ↔ B)"), L1, None, pc_a, pc_b, both_ways=True)
    s = [b.node(x, 101, L1, None, INTL, "corridor") for x in (330, 404)]
    b.edge(pc_b, s[0], "corridor")
    b.edge(s[0], s[1], "moving_walkway")
    b.edge(s[1], bb["l1_concourse_west"], "corridor")

    # ---------------- assemble ----------------
    terminals = [
        {"id": "A", "code": "A", "name": T_NAMES["A"], "floorIds": [L0, L1, L2], "description": t3("Domestic and Schengen-type flights. Security control only.", "Fluturime vendase dhe të tipit Schengen. Vetëm kontrolli i sigurisë.", "Inlands- und Schengen-Flüge. Nur Sicherheitskontrolle."), "bounds": [to_lonlat(-20, -50), to_lonlat(320, 150)]},
        {"id": "B", "code": "B", "name": T_NAMES["B"], "floorIds": [L0, L1, L2], "description": t3("International flights. Security control followed by passport control.", "Fluturime ndërkombëtare. Kontrolli i sigurisë i pasuar nga kontrolli i pasaportave.", "Internationale Flüge. Sicherheitskontrolle, danach Passkontrolle."), "bounds": [to_lonlat(400, -50), to_lonlat(740, 150)]},
    ]
    floors = [
        {"id": L0, "level": 0, "code": "L0", "shortLabel": "0", "name": t3("Ground floor – Arrivals", "Kati përdhes – Mbërritjet", "Erdgeschoss – Ankunft"), "ordinal": 0},
        {"id": L1, "level": 1, "code": "L1", "shortLabel": "1", "name": t3("Level 1 – Departures", "Kati 1 – Nisjet", "Ebene 1 – Abflug"), "ordinal": 1},
        {"id": L2, "level": 2, "code": "L2", "shortLabel": "2", "name": t3("Level 2 – Lounges & dining", "Kati 2 – Sallat e pritjes & restorantet", "Ebene 2 – Lounges & Gastronomie"), "ordinal": 2},
    ]
    nodes = [
        {"id": n.id, "floorId": n.floor, "terminalId": n.terminal, "zone": n.zone, "coordinates": to_lonlat(n.x, n.y), "type": n.type, "accessible": n.accessible, "name": n.name, "refId": n.ref}
        for n in b.nodes.values()
    ]
    node_floor = {n.id: n.floor for n in b.nodes.values()}
    edges = [
        {"id": e.id, "from": e.frm, "to": e.to, "type": e.type, "distanceM": e.distance, "durationS": e.duration, "direction": e.direction, "accessible": e.accessible, "status": e.status, "floorIds": sorted({node_floor[e.frm], node_floor[e.to]}, key=lambda f: int(f[1:])), "checkpointId": e.checkpoint, "zoneTransition": e.zone_transition}
        for e in b.edges.values()
    ]
    # draw walls etc. last so they render on top: order features by kind priority
    prio = {"exterior": 0, "building": 1, "restricted": 2, "corridor": 3, "checkpoint_area": 4, "room": 5, "wall": 6}
    features = sorted(b.features, key=lambda f: prio.get(f["properties"]["kind"], 9))

    package = {
        "schema": "aeronav.map-package/1",
        "airport": {
            "id": "demo",
            "iata": "DMO",
            "alternateIata": [],
            "icao": None,
            "name": "AeroNav International – DEMO",
            "localName": None,
            "city": "Null Island",
            "country": "Fictional",
            "countryCode": "XX",
            "coordinates": to_lonlat(360, 60),
            "timezone": "UTC",
            "website": None,
            "terminals": ["Terminal A", "Terminal B"],
            "mappingStatus": "fully_mapped_verified",
            "navigationAvailable": True,
            "fictional": True,
            "operatingStatus": "fictional",
            "size": "medium",
            "mapVersion": "1.0.0",
            "lastVerifiedAt": "2026-12-07",
            "licensing": {"status": "cleared", "summary": "First-party fictional demonstration data; no third-party rights involved."},
            "notice": t3(
                "This airport is fictional. It demonstrates AeroNav's navigation system and does not represent any real airport.",
                "Ky aeroport është fiktiv. Ai demonstron sistemin e navigimit të AeroNav dhe nuk përfaqëson asnjë aeroport real.",
                "Dieser Flughafen ist fiktiv. Er demonstriert das Navigationssystem von AeroNav und stellt keinen realen Flughafen dar.",
            ),
        },
        "version": {
            "id": "demo-1.0.0",
            "version": "1.0.0",
            "status": "published",
            "publishedAt": "2026-12-07T00:00:00Z",
            "changelog": "Initial fictional demonstration dataset.",
            "attribution": ["AeroNav demonstration dataset (fictional, first-party)"],
            "sources": [
                {
                    "id": "src_demo",
                    "name": "AeroNav demonstration dataset",
                    "url": None,
                    "license": "CC0-1.0",
                    "commercialUse": True,
                    "redistribution": True,
                    "modification": True,
                    "attributionRequired": False,
                    "acquiredAt": "2026-12-07",
                    "verifiedAt": "2026-12-07",
                    "coverage": "Entire fictional airport",
                    "notes": "Generated by data/demo/build_demo_airport.py. Fictional geometry, not derived from any real airport.",
                }
            ],
        },
        "coordinateSystem": {"crs": "EPSG:4326", "note": "Fictional geometry placed at Null Island (0°, 0°). Local metres: x/111320 = lon, y/110574 = lat."},
        "terminals": terminals,
        "floors": floors,
        "zones": b.zones,
        "features": {"type": "FeatureCollection", "features": features},
        "gates": sorted(b.gates, key=lambda g: (g["code"][0], int(g["code"][1:]))),
        "facilities": b.facilities,
        "checkpoints": b.checkpoints,
        "nodes": nodes,
        "edges": edges,
        "routingDefaults": {"walkingSpeedMps": 1.25, "checkpointPenaltyM": 300, "movingWalkwayFactor": 1.6, "floorChangeNominalM": 4.0},
    }
    return package, b


# ----------------------------------------------------------------------------
# Validation
# ----------------------------------------------------------------------------

def validate(package: dict, b: Builder) -> list[str]:
    problems: list[str] = []
    nodes = {n["id"]: n for n in package["nodes"]}
    # every edge references existing nodes
    for e in package["edges"]:
        for k in ("from", "to"):
            if e[k] not in nodes:
                problems.append(f"edge {e['id']} references missing node {e[k]}")
    # zone transitions only through checkpoints or declared one-way flow edges
    for e in package["edges"]:
        a, c = nodes[e["from"]], nodes[e["to"]]
        if a["zone"] != c["zone"]:
            if e["type"] in ("security_checkpoint", "passport_control", "customs"):
                continue
            if e["direction"] == "oneway" and e["type"] in ("elevator", "escalator", "stairs", "door"):
                continue  # arrivals flow
            problems.append(f"edge {e['id']} crosses zones {a['zone']}->{c['zone']} without a checkpoint")
    # planar edges must not cross walls on their floor
    if LineString is not None:
        by_floor = {}
        for e in package["edges"]:
            a, c = nodes[e["from"]], nodes[e["to"]]
            if a["floorId"] != c["floorId"]:
                continue
            seg = LineString([a["coordinates"], c["coordinates"]])
            walls = b.walls.get(a["floorId"], [])
            for (x0, y0), (x1, y1) in walls:
                wl = LineString([to_lonlat(x0, y0), to_lonlat(x1, y1)])
                if seg.crosses(wl):
                    problems.append(f"edge {e['id']} crosses a wall on {a['floorId']}")
                    break
    # connectivity: from the Terminal A main entrance, every gate must be reachable (directed)
    adj: dict[str, list[str]] = {}
    for e in package["edges"]:
        adj.setdefault(e["from"], []).append(e["to"])
        if e["direction"] == "both":
            adj.setdefault(e["to"], []).append(e["from"])
    start = "n_A_L0_entrance_150_0"
    seen = {start}
    stack = [start]
    while stack:
        cur = stack.pop()
        for nxt in adj.get(cur, []):
            if nxt not in seen:
                seen.add(nxt)
                stack.append(nxt)
    for g in package["gates"]:
        if g["nodeId"] not in seen:
            problems.append(f"gate {g['code']} not reachable from main entrance A")
    for f in package["facilities"]:
        if f["nodeId"] not in seen:
            problems.append(f"facility {f['id']} not reachable from main entrance A")
    # every gate must be able to get back out to the landside (via arrivals)
    radj: dict[str, list[str]] = {}
    for e in package["edges"]:
        radj.setdefault(e["to"], []).append(e["from"])
        if e["direction"] == "both":
            radj.setdefault(e["from"], []).append(e["to"])
    seen_r = {start}
    stack = [start]
    while stack:
        cur = stack.pop()
        for prv in radj.get(cur, []):
            if prv not in seen_r:
                seen_r.add(prv)
                stack.append(prv)
    for g in package["gates"]:
        if g["nodeId"] not in seen_r:
            problems.append(f"gate {g['code']} cannot reach the exit (main entrance A)")
    return problems


def main() -> int:
    package, b = build()
    problems = validate(package, b)
    stats = {
        "terminals": len(package["terminals"]),
        "floors": len(package["floors"]),
        "gates": len(package["gates"]),
        "facilities": len(package["facilities"]),
        "checkpoints": len(package["checkpoints"]),
        "nodes": len(package["nodes"]),
        "edges": len(package["edges"]),
        "features": len(package["features"]["features"]),
        "zones": len(package["zones"]),
    }
    print(json.dumps(stats, indent=2))
    if problems:
        print("VALIDATION PROBLEMS:")
        for p in problems:
            print(" -", p)
        return 1
    OUT.write_text(json.dumps(package, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
