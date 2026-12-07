"""Indoor routing API backed by the Python A* engine."""
from __future__ import annotations

from collections import OrderedDict

from fastapi import APIRouter, Request

from app.api.deps import DbSession, airport_or_404, published_or_404
from app.core.errors import GateNotFoundError, NoRouteError, NotFoundError
from app.models import AnalyticsEvent
from app.routing.engine import RouteOptions as EngineOptions
from app.routing.engine import find_route
from app.routing.graph import Graph
from app.schemas.map_package import Geometry, MapPackage
from app.schemas.navigation import CheckpointSummary, RouteEndpoint, RouteRequest, RouteResponse, RouteResultModel, StartInfo

router = APIRouter(prefix="/navigation", tags=["navigation"])
_GRAPH_CACHE: OrderedDict[str, Graph] = OrderedDict()
_GRAPH_CACHE_SIZE = 8


def graph_for(content: dict, checksum: str) -> Graph:
    graph = _GRAPH_CACHE.get(checksum)
    if graph is None:
        graph = Graph.from_package(MapPackage.model_validate(content))
        _GRAPH_CACHE[checksum] = graph
        while len(_GRAPH_CACHE) > _GRAPH_CACHE_SIZE:
            _GRAPH_CACHE.popitem(last=False)
    else:
        _GRAPH_CACHE.move_to_end(checksum)
    return graph


def resolve_endpoint(graph: Graph, endpoint: RouteEndpoint, label: str) -> str:
    if endpoint.gate_code:
        gate = graph.gates_by_code.get(endpoint.gate_code.strip().upper())
        if gate is None:
            raise GateNotFoundError(details={"gateCode": endpoint.gate_code, "endpoint": label})
        return gate.node_id
    if endpoint.facility_id:
        facility = graph.facilities.get(endpoint.facility_id)
        if facility is None:
            raise NotFoundError("Unknown facility.", details={"facilityId": endpoint.facility_id, "endpoint": label})
        return facility.node_id
    if endpoint.node_id not in graph.nodes:
        raise NotFoundError("Unknown navigation node.", details={"nodeId": endpoint.node_id, "endpoint": label})
    return endpoint.node_id  # type: ignore[return-value]


def compute_route(db, body: RouteRequest, *, force_wheelchair: bool = False) -> RouteResponse:
    airport = airport_or_404(db, body.iata)
    content, checksum, version = published_or_404(db, airport)
    graph = graph_for(content, checksum)
    start = resolve_endpoint(graph, body.from_, "from")
    goal = resolve_endpoint(graph, body.to, "to")
    opts = body.options
    options = EngineOptions(
        profile=opts.profile,
        wheelchair=opts.wheelchair or force_wheelchair,
        avoid_stairs=opts.avoid_stairs,
        avoid_escalators=opts.avoid_escalators,
        elevators_only=opts.elevators_only,
        walking_speed_mps=opts.walking_speed_mps,
    )
    result = find_route(graph, start, goal, options, locale=body.locale)
    if result is None:
        raise NoRouteError(details={"from": start, "to": goal, "options": opts.model_dump(by_alias=True)})
    checkpoints = []
    for cid in result.checkpoint_ids:
        cp = graph.checkpoints.get(cid)
        if cp is not None:
            checkpoints.append(CheckpointSummary(id=cp.id, type=cp.type, name=cp.name))
    route = RouteResultModel(
        node_ids=result.node_ids, edge_ids=result.edge_ids, distance_m=result.distance_m, duration_s=result.duration_s,
        floor_ids=result.floor_ids, floor_changes=result.floor_changes, zones=result.zones, checkpoints=checkpoints,
        one_way=result.one_way, geometry=Geometry.model_validate(result.geometry), instructions=result.instructions,
    )
    # Privacy-preserving aggregate event: no identifiers, no positions, bucketed distance only.
    db.add(AnalyticsEvent(event_type="route_computed", airport_id=airport.id, locale=body.locale, properties={
        "profile": options.profile, "wheelchair": options.wheelchair, "floorChanges": result.floor_changes,
        "checkpoints": len(result.checkpoint_ids), "distanceBucketM": int(result.distance_m // 100) * 100,
    }))
    db.commit()
    return RouteResponse(route=route, start=StartInfo(kind="manual", node_id=start), map_version=version.version)


@router.post("/route", response_model=RouteResponse, responses={404: {"description": "noRoute | gateNotFound | mapUnavailable"}})
def route_endpoint(body: RouteRequest, db: DbSession, request: Request) -> RouteResponse:
    return compute_route(db, body)


@router.post("/accessible-route", response_model=RouteResponse, summary="Sugar for options.wheelchair = true")
def accessible_route_endpoint(body: RouteRequest, db: DbSession, request: Request) -> RouteResponse:
    return compute_route(db, body, force_wheelchair=True)
