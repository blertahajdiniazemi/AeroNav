"""Admin: airport registry CRUD and draft map content (terminals, floors, gates, facilities, full draft)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from geoalchemy2.shape import from_shape
from shapely.geometry import Point

from app.api.deps import DbSession, airport_or_404, request_id_of, require_role
from app.core.audit import record_audit
from app.core.errors import ConflictError, InvalidRequestError, NotFoundError
from app.core.i18n import localized
from app.models import Airport, AirportResearch, User
from app.routing.graph import haversine_m
from app.schemas.admin import AirportCreate, AirportUpdate, FacilityIn, FloorIn, GateIn, TerminalIn
from app.schemas.map_package import AirportRecord, Facility, Floor, Gate, Terminal
from app.services.packages import get_published_package
from app.services.registry import airport_to_record, get_airport
from app.services.versions import get_draft, get_or_create_draft, mutate_draft, set_draft_package, version_to_dict

router = APIRouter(prefix="/admin/airports", tags=["admin: airports"], dependencies=[Depends(require_role("gis_admin"))])
GisAdmin = Depends(require_role("gis_admin"))


def _apply_location(airport: Airport) -> None:
    if airport.latitude is not None and airport.longitude is not None:
        airport.location = from_shape(Point(airport.longitude, airport.latitude), srid=4326)
    else:
        airport.location = None


@router.get("", response_model=list[AirportRecord])
def list_endpoint(db: DbSession) -> list[AirportRecord]:
    from app.services.registry import list_airports

    return [airport_to_record(a) for a in list_airports(db)]


@router.post("", response_model=AirportRecord, status_code=201)
def create_endpoint(body: AirportCreate, db: DbSession, request: Request, user: User = GisAdmin) -> AirportRecord:
    iata = body.iata.upper()
    if get_airport(db, iata) is not None:
        raise ConflictError("An airport with this IATA code already exists.", details={"iata": iata})
    airport_id = body.id or iata.lower()
    if db.get(Airport, airport_id) is not None:
        raise ConflictError("An airport with this id already exists.", details={"id": airport_id})
    airport = Airport(
        id=airport_id, iata=iata, alternate_iata=[x.upper() for x in body.alternate_iata], icao=body.icao.upper() if body.icao else None,
        name=body.name, local_name=body.local_name, city=body.city, country=body.country, country_code=body.country_code.upper(),
        latitude=body.latitude, longitude=body.longitude, timezone=body.timezone, website=body.website, operator=body.operator,
        terminals=body.terminals, mapping_status=body.mapping_status, navigation_available=False, fictional=body.fictional,
        operating_status=body.operating_status, size=body.size, notice=body.notice.model_dump(exclude_none=True) if body.notice else None,
        licensing_status="not_applicable", sources=[],
    )
    _apply_location(airport)
    db.add(airport)
    db.add(AirportResearch(airport_id=airport_id))
    record_audit(db, user_id=user.id, action="airport.create", target_type="airport", target_id=airport_id, details={"iata": iata}, request_id=request_id_of(request))
    db.commit()
    return airport_to_record(airport)


@router.get("/{ident}", response_model=AirportRecord)
def get_endpoint(ident: str, db: DbSession) -> AirportRecord:
    return airport_to_record(airport_or_404(db, ident))


@router.put("/{ident}", response_model=AirportRecord)
def update_endpoint(ident: str, body: AirportUpdate, db: DbSession, request: Request, user: User = GisAdmin) -> AirportRecord:
    airport = airport_or_404(db, ident)
    changes = body.model_dump(exclude_unset=True)
    if "iata" in changes and changes["iata"]:
        new_iata = changes["iata"].upper()
        other = get_airport(db, new_iata)
        if other is not None and other.id != airport.id:
            raise ConflictError("Another airport uses this IATA code.", details={"iata": new_iata})
        changes["iata"] = new_iata
    if "alternate_iata" in changes and changes["alternate_iata"] is not None:
        changes["alternate_iata"] = [x.upper() for x in changes["alternate_iata"]]
    if "country_code" in changes and changes["country_code"]:
        changes["country_code"] = changes["country_code"].upper()
    if "notice" in changes:
        changes["notice"] = body.notice.model_dump(exclude_none=True) if body.notice else None
    for key, value in changes.items():
        setattr(airport, key, value)
    _apply_location(airport)
    record_audit(db, user_id=user.id, action="airport.update", target_type="airport", target_id=airport.id, details={"fields": sorted(changes)}, request_id=request_id_of(request))
    db.commit()
    return airport_to_record(airport)


@router.delete("/{ident}", status_code=204)
def delete_endpoint(ident: str, db: DbSession, request: Request, user: User = GisAdmin) -> Response:
    airport = airport_or_404(db, ident)
    airport.published_version_id = None
    db.flush()
    record_audit(db, user_id=user.id, action="airport.delete", target_type="airport", target_id=airport.id, details={"iata": airport.iata}, request_id=request_id_of(request))
    db.delete(airport)
    db.commit()
    return Response(status_code=204)


# ---- draft package -----------------------------------------------------------------------------

@router.get("/{ident}/draft", summary="Full draft MapPackage (created from the published version if none exists)")
def get_draft_endpoint(ident: str, db: DbSession, user: User = GisAdmin) -> dict[str, Any]:
    airport = airport_or_404(db, ident)
    draft = get_or_create_draft(db, airport, user.id)
    db.commit()
    return draft.package


@router.put("/{ident}/draft", summary="Replace the draft package (map editor save)")
def put_draft_endpoint(ident: str, body: dict[str, Any], db: DbSession, request: Request, user: User = GisAdmin) -> dict[str, Any]:
    airport = airport_or_404(db, ident)
    draft = set_draft_package(db, airport, body, user.id)
    record_audit(db, user_id=user.id, action="draft.replace", target_type="map_version", target_id=str(draft.id), details={"airportId": airport.id, "nodes": len(draft.package.get("nodes", [])), "edges": len(draft.package.get("edges", []))}, request_id=request_id_of(request))
    db.commit()
    return {"version": version_to_dict(draft, airport), "package": draft.package}


# ---- draft content -----------------------------------------------------------------------------

def _current_content(db, airport: Airport, key: str) -> list[dict]:
    draft = get_draft(db, airport)
    if draft is not None:
        return list(draft.package.get(key) or [])
    published = get_published_package(db, airport)
    return list(published[0].get(key) or []) if published else []


def _find(items: list[dict], item_id: str, label: str) -> dict:
    for item in items:
        if item.get("id") == item_id:
            return item
    raise NotFoundError(f"Unknown {label}.", details={"id": item_id})


def _node_edges(package: dict, node_id: str) -> list[dict]:
    return [e for e in package.get("edges", []) if e.get("from") == node_id or e.get("to") == node_id]


def _connect(package: dict, node: dict, target_id: str) -> dict:
    nodes = {n["id"]: n for n in package.get("nodes", [])}
    target = nodes.get(target_id)
    if target is None:
        raise InvalidRequestError("connectToNodeId does not exist in the draft.", details={"connectToNodeId": target_id})
    if target["floorId"] != node["floorId"]:
        raise InvalidRequestError("A new node can only be connected to a node on the same floor.", details={"connectToNodeId": target_id})
    (lon1, lat1), (lon2, lat2) = node["coordinates"], target["coordinates"]
    edge = {
        "id": f"e_{node['id']}__{target_id}", "from": node["id"], "to": target_id, "type": "corridor",
        "distanceM": round(haversine_m(lon1, lat1, lon2, lat2), 2), "durationS": None, "direction": "both", "accessible": True,
        "status": "open", "floorIds": [node["floorId"]], "checkpointId": None, "zoneTransition": node["zone"] != target["zone"],
    }
    package.setdefault("edges", []).append(edge)
    return edge


@router.get("/{ident}/terminals", response_model=list[Terminal])
def list_terminals(ident: str, db: DbSession) -> list[dict]:
    return _current_content(db, airport_or_404(db, ident), "terminals")


@router.post("/{ident}/terminals", response_model=Terminal, status_code=201)
def create_terminal(ident: str, body: TerminalIn, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> dict:
        terminal = body.model_dump(by_alias=True, exclude_none=True)
        terminal["id"] = body.id or body.code
        if any(t["id"] == terminal["id"] for t in package.get("terminals", [])):
            raise ConflictError("Terminal id already exists.", details={"id": terminal["id"]})
        package.setdefault("terminals", []).append(terminal)
        return terminal

    draft, terminal = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.terminal.create", target_type="map_version", target_id=str(draft.id), details={"terminalId": terminal["id"]}, request_id=request_id_of(request))
    db.commit()
    return terminal


@router.put("/{ident}/terminals/{tid}", response_model=Terminal)
def update_terminal(ident: str, tid: str, body: TerminalIn, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> dict:
        terminal = _find(package.get("terminals", []), tid, "terminal")
        terminal.update(body.model_dump(by_alias=True, exclude_none=True, exclude={"id"}))
        return terminal

    draft, terminal = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.terminal.update", target_type="map_version", target_id=str(draft.id), details={"terminalId": tid}, request_id=request_id_of(request))
    db.commit()
    return terminal


@router.delete("/{ident}/terminals/{tid}", status_code=204)
def delete_terminal(ident: str, tid: str, db: DbSession, request: Request, user: User = GisAdmin) -> Response:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> None:
        _find(package.get("terminals", []), tid, "terminal")
        package["terminals"] = [t for t in package["terminals"] if t["id"] != tid]

    draft, _ = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.terminal.delete", target_type="map_version", target_id=str(draft.id), details={"terminalId": tid}, request_id=request_id_of(request))
    db.commit()
    return Response(status_code=204)


@router.get("/{ident}/floors", response_model=list[Floor])
def list_floors(ident: str, db: DbSession) -> list[dict]:
    return _current_content(db, airport_or_404(db, ident), "floors")


def _floor_dict(body: FloorIn) -> dict:
    floor_id = body.id or f"L{body.level}"
    return {
        "id": floor_id, "level": body.level, "code": body.code or floor_id, "shortLabel": body.short_label or str(body.level),
        "name": body.name.model_dump(exclude_none=True) if body.name else localized("common.labels.level", level=body.level),
        "ordinal": body.ordinal if body.ordinal is not None else body.level,
    }


@router.post("/{ident}/floors", response_model=Floor, status_code=201)
def create_floor(ident: str, body: FloorIn, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> dict:
        floor = _floor_dict(body)
        if any(f["id"] == floor["id"] for f in package.get("floors", [])):
            raise ConflictError("Floor id already exists.", details={"id": floor["id"]})
        package.setdefault("floors", []).append(floor)
        package["floors"].sort(key=lambda f: f["level"])
        return floor

    draft, floor = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.floor.create", target_type="map_version", target_id=str(draft.id), details={"floorId": floor["id"]}, request_id=request_id_of(request))
    db.commit()
    return floor


@router.put("/{ident}/floors/{fid}", response_model=Floor)
def update_floor(ident: str, fid: str, body: FloorIn, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> dict:
        floor = _find(package.get("floors", []), fid, "floor")
        updated = _floor_dict(FloorIn(id=fid, level=body.level, code=body.code or floor.get("code"), short_label=body.short_label or floor.get("shortLabel"), name=body.name, ordinal=body.ordinal if body.ordinal is not None else floor.get("ordinal")))
        if body.name is None:
            updated["name"] = floor["name"]
        floor.update(updated)
        package["floors"].sort(key=lambda f: f["level"])
        return floor

    draft, floor = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.floor.update", target_type="map_version", target_id=str(draft.id), details={"floorId": fid}, request_id=request_id_of(request))
    db.commit()
    return floor


@router.delete("/{ident}/floors/{fid}", status_code=204)
def delete_floor(ident: str, fid: str, db: DbSession, request: Request, user: User = GisAdmin) -> Response:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> None:
        _find(package.get("floors", []), fid, "floor")
        if any(n.get("floorId") == fid for n in package.get("nodes", [])):
            raise ConflictError("The floor still has navigation nodes; remove them first.", details={"floorId": fid})
        package["floors"] = [f for f in package["floors"] if f["id"] != fid]
        for terminal in package.get("terminals", []):
            terminal["floorIds"] = [x for x in terminal.get("floorIds", []) if x != fid]

    draft, _ = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.floor.delete", target_type="map_version", target_id=str(draft.id), details={"floorId": fid}, request_id=request_id_of(request))
    db.commit()
    return Response(status_code=204)


@router.get("/{ident}/gates", response_model=list[Gate])
def list_gates(ident: str, db: DbSession) -> list[dict]:
    return _current_content(db, airport_or_404(db, ident), "gates")


@router.post("/{ident}/gates", response_model=Gate, status_code=201)
def create_gate(ident: str, body: GateIn, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> dict:
        code = body.code.strip().upper()
        if any(g["code"].upper() == code for g in package.get("gates", [])):
            raise ConflictError("Gate code already exists.", details={"code": code})
        gate_id = body.id or f"gate_{code}"
        node_id = body.node_id or f"n_gate_{code}"
        nodes = {n["id"]: n for n in package.get("nodes", [])}
        if body.node_id and body.node_id not in nodes:
            raise InvalidRequestError("nodeId does not exist in the draft.", details={"nodeId": body.node_id})
        if not body.node_id:
            node = {"id": node_id, "floorId": body.floor_id, "terminalId": body.terminal_id, "zone": body.zone, "coordinates": list(body.coordinates), "type": "gate", "accessible": True, "name": None, "refId": gate_id}
            package.setdefault("nodes", []).append(node)
            if body.connect_to_node_id:
                _connect(package, node, body.connect_to_node_id)
        gate = {"id": gate_id, "code": code, "terminalId": body.terminal_id, "floorId": body.floor_id, "zone": body.zone, "coordinates": list(body.coordinates), "nodeId": node_id, "status": body.status}
        package.setdefault("gates", []).append(gate)
        return gate

    draft, gate = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.gate.create", target_type="map_version", target_id=str(draft.id), details={"gateId": gate["id"]}, request_id=request_id_of(request))
    db.commit()
    return gate


@router.put("/{ident}/gates/{gid}", response_model=Gate)
def update_gate(ident: str, gid: str, body: GateIn, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> dict:
        gate = _find(package.get("gates", []), gid, "gate")
        code = body.code.strip().upper()
        if any(g["code"].upper() == code and g["id"] != gid for g in package.get("gates", [])):
            raise ConflictError("Gate code already exists.", details={"code": code})
        gate.update({"code": code, "terminalId": body.terminal_id, "floorId": body.floor_id, "zone": body.zone, "coordinates": list(body.coordinates), "status": body.status})
        if body.node_id:
            gate["nodeId"] = body.node_id
        for node in package.get("nodes", []):
            if node["id"] == gate["nodeId"] and node.get("type") == "gate":
                node.update({"floorId": body.floor_id, "terminalId": body.terminal_id, "zone": body.zone, "coordinates": list(body.coordinates)})
        return gate

    draft, gate = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.gate.update", target_type="map_version", target_id=str(draft.id), details={"gateId": gid}, request_id=request_id_of(request))
    db.commit()
    return gate


def _remove_owned_node(package: dict, node_id: str, owner_type: str) -> None:
    still_used = any(g.get("nodeId") == node_id for g in package.get("gates", [])) or any(f.get("nodeId") == node_id for f in package.get("facilities", []))
    nodes = {n["id"]: n for n in package.get("nodes", [])}
    node = nodes.get(node_id)
    if still_used or node is None or node.get("type") != owner_type:
        return
    package["nodes"] = [n for n in package["nodes"] if n["id"] != node_id]
    package["edges"] = [e for e in package.get("edges", []) if e.get("from") != node_id and e.get("to") != node_id]


@router.delete("/{ident}/gates/{gid}", status_code=204)
def delete_gate(ident: str, gid: str, db: DbSession, request: Request, user: User = GisAdmin) -> Response:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> None:
        gate = _find(package.get("gates", []), gid, "gate")
        package["gates"] = [g for g in package["gates"] if g["id"] != gid]
        _remove_owned_node(package, gate["nodeId"], "gate")

    draft, _ = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.gate.delete", target_type="map_version", target_id=str(draft.id), details={"gateId": gid}, request_id=request_id_of(request))
    db.commit()
    return Response(status_code=204)


@router.get("/{ident}/facilities", response_model=list[Facility])
def list_facilities(ident: str, db: DbSession) -> list[dict]:
    return _current_content(db, airport_or_404(db, ident), "facilities")


def _facility_dict(body: FacilityIn, facility_id: str, node_id: str) -> dict:
    return {
        "id": facility_id, "category": body.category, "name": body.name.model_dump(exclude_none=True),
        "description": body.description.model_dump(exclude_none=True) if body.description else None,
        "terminalId": body.terminal_id, "floorId": body.floor_id, "zone": body.zone, "coordinates": list(body.coordinates), "nodeId": node_id,
        "openingHours": body.opening_hours if body.opening_hours and body.opening_hours.get("text") else None,
        "contact": body.contact, "website": body.website, "accessibility": {"wheelchair": body.wheelchair},
        "source": body.source, "verifiedAt": body.verified_at, "sponsored": body.sponsored,
    }


@router.post("/{ident}/facilities", response_model=Facility, status_code=201)
def create_facility(ident: str, body: FacilityIn, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> dict:
        import re

        slug = re.sub(r"[^a-z0-9]+", "_", body.name.en.lower()).strip("_")[:40]
        facility_id = body.id or f"fac_{body.floor_id}_{slug}"
        if any(f["id"] == facility_id for f in package.get("facilities", [])):
            raise ConflictError("Facility id already exists.", details={"id": facility_id})
        node_id = body.node_id or f"n_fac_{facility_id}"
        nodes = {n["id"]: n for n in package.get("nodes", [])}
        if body.node_id and body.node_id not in nodes:
            raise InvalidRequestError("nodeId does not exist in the draft.", details={"nodeId": body.node_id})
        if not body.node_id:
            node = {"id": node_id, "floorId": body.floor_id, "terminalId": body.terminal_id, "zone": body.zone, "coordinates": list(body.coordinates), "type": "facility", "accessible": body.wheelchair != "no", "name": body.name.model_dump(exclude_none=True), "refId": facility_id}
            package.setdefault("nodes", []).append(node)
            if body.connect_to_node_id:
                _connect(package, node, body.connect_to_node_id)
        facility = _facility_dict(body, facility_id, node_id)
        package.setdefault("facilities", []).append(facility)
        return facility

    draft, facility = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.facility.create", target_type="map_version", target_id=str(draft.id), details={"facilityId": facility["id"]}, request_id=request_id_of(request))
    db.commit()
    return facility


@router.put("/{ident}/facilities/{fid}", response_model=Facility)
def update_facility(ident: str, fid: str, body: FacilityIn, db: DbSession, request: Request, user: User = GisAdmin) -> dict:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> dict:
        facility = _find(package.get("facilities", []), fid, "facility")
        node_id = body.node_id or facility["nodeId"]
        facility.update(_facility_dict(body, fid, node_id))
        for node in package.get("nodes", []):
            if node["id"] == node_id and node.get("type") == "facility":
                node.update({"floorId": body.floor_id, "terminalId": body.terminal_id, "zone": body.zone, "coordinates": list(body.coordinates), "name": body.name.model_dump(exclude_none=True), "accessible": body.wheelchair != "no"})
        return facility

    draft, facility = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.facility.update", target_type="map_version", target_id=str(draft.id), details={"facilityId": fid}, request_id=request_id_of(request))
    db.commit()
    return facility


@router.delete("/{ident}/facilities/{fid}", status_code=204)
def delete_facility(ident: str, fid: str, db: DbSession, request: Request, user: User = GisAdmin) -> Response:
    airport = airport_or_404(db, ident)

    def mutate(package: dict) -> None:
        facility = _find(package.get("facilities", []), fid, "facility")
        package["facilities"] = [f for f in package["facilities"] if f["id"] != fid]
        _remove_owned_node(package, facility["nodeId"], "facility")

    draft, _ = mutate_draft(db, airport, user.id, mutate)
    record_audit(db, user_id=user.id, action="draft.facility.delete", target_type="map_version", target_id=str(draft.id), details={"facilityId": fid}, request_id=request_id_of(request))
    db.commit()
    return Response(status_code=204)
