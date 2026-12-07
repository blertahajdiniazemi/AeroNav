"""Mapping readiness score (0–100). NOT a measure of verified navigation accuracy."""
from __future__ import annotations

from collections import deque
from datetime import UTC, date, datetime

from app.schemas.map_package import MapPackage

WEIGHTS = {
    "licenseClarity": 20,
    "floorGeometry": 20,
    "gateCoverage": 15,
    "routingConnectivity": 20,
    "facilityCoverage": 10,
    "accessibilityInfo": 10,
    "dataFreshness": 5,
}


def _parse_date(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).date()
    except ValueError:
        try:
            return date.fromisoformat(value[:10])
        except ValueError:
            return None


def compute_readiness(pkg: MapPackage, approved_source_refs: set[str], today: date | None = None) -> dict:
    today = today or datetime.now(UTC).date()
    breakdown: dict[str, float] = {}

    sources = pkg.version.sources
    if sources:
        approved = sum(1 for s in sources if s.id in approved_source_refs and (s.license or "").strip())
        breakdown["licenseClarity"] = WEIGHTS["licenseClarity"] * approved / len(sources)
    else:
        breakdown["licenseClarity"] = 0

    floors_with_geometry = {f.properties.floor_id for f in pkg.features.features if f.properties.kind in ("building", "corridor")}
    breakdown["floorGeometry"] = WEIGHTS["floorGeometry"] * (len([f for f in pkg.floors if f.id in floors_with_geometry]) / len(pkg.floors) if pkg.floors else 0)

    node_ids = {n.id for n in pkg.nodes}
    gates_with_nodes = [g for g in pkg.gates if g.node_id in node_ids]
    breakdown["gateCoverage"] = WEIGHTS["gateCoverage"] * (len(gates_with_nodes) / len(pkg.gates) if pkg.gates else 0)

    directed: dict[str, list[str]] = {nid: [] for nid in node_ids}
    for e in pkg.edges:
        if e.status != "open":
            continue
        directed[e.from_node].append(e.to)
        if e.direction == "both":
            directed[e.to].append(e.from_node)
    entrances = [n.id for n in pkg.nodes if n.type == "entrance"]
    reached: set[str] = set(entrances)
    dq = deque(entrances)
    while dq:
        cur = dq.popleft()
        for nb in directed[cur]:
            if nb not in reached:
                reached.add(nb)
                dq.append(nb)
    reachable = [g for g in gates_with_nodes if g.node_id in reached]
    breakdown["routingConnectivity"] = WEIGHTS["routingConnectivity"] * (len(reachable) / len(pkg.gates) if pkg.gates else 0)

    target_facilities = max(1, len(pkg.gates) / 2)
    breakdown["facilityCoverage"] = WEIGHTS["facilityCoverage"] * min(1.0, len(pkg.facilities) / target_facilities)

    known = sum(1 for f in pkg.facilities if f.accessibility.wheelchair != "unknown")
    breakdown["accessibilityInfo"] = WEIGHTS["accessibilityInfo"] * (known / len(pkg.facilities) if pkg.facilities else 0)

    candidates = [pkg.airport.last_verified_at] + [s.verified_at for s in sources]
    dates = [d for d in (_parse_date(c) for c in candidates) if d]
    fresh = bool(dates) and (today - max(dates)).days <= 365
    breakdown["dataFreshness"] = WEIGHTS["dataFreshness"] if fresh else 0

    total = int(round(sum(breakdown.values())))
    return {"total": max(0, min(100, total)), "breakdown": {k: round(v, 1) for k, v in breakdown.items()}, "weights": WEIGHTS}
