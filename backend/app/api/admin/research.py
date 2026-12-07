"""Admin: mapping research dashboard rows (unknown values stay null)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from app.api.admin.common import iso, parse_date
from app.api.deps import DbSession, airport_or_404, request_id_of, require_role
from app.config import get_settings
from app.core.audit import record_audit
from app.models import Airport, AirportResearch, User
from app.schemas.admin import ResearchUpdate
from app.services.research_sources import load_map_sources, sources_summary
from app.services.research_survey import load_osm_coverage_survey, survey_summary

router = APIRouter(prefix="/admin/research", tags=["admin: research"], dependencies=[Depends(require_role("data_reviewer"))])
Reviewer = Depends(require_role("data_reviewer"))


def research_to_dict(row: AirportResearch | None, airport: Airport, survey: dict[str, dict] | None = None, sources: dict[str, dict] | None = None) -> dict:
    base = {
        "osmSurvey": survey_summary((survey or {}).get(airport.iata.upper())) if not airport.fictional else None,
        "mapSources": sources_summary((sources or {}).get(airport.iata.upper())) if not airport.fictional else None,
        "airportId": airport.id, "iata": airport.iata, "name": airport.name, "country": airport.country, "countryCode": airport.country_code,
        "mappingStatus": airport.mapping_status, "navigationAvailable": airport.navigation_available, "fictional": airport.fictional,
        "publicMapAvailable": None, "osmIndoorCoverage": None, "mappedGates": None, "mappedFacilities": None, "floorPlansAvailable": None,
        "licensingStatus": None, "routingReadiness": None, "dataFreshness": None, "estimatedEffort": None, "publicationStatus": None,
        "readinessScore": None, "passengerDemand": None, "developmentPriority": None, "notes": None, "updatedAt": None,
    }
    if row is not None:
        base.update({
            "publicMapAvailable": row.public_map_available, "osmIndoorCoverage": row.osm_indoor_coverage, "mappedGates": row.mapped_gates,
            "mappedFacilities": row.mapped_facilities, "floorPlansAvailable": row.floor_plans_available, "licensingStatus": row.licensing_status,
            "routingReadiness": row.routing_readiness, "dataFreshness": iso(row.data_freshness), "estimatedEffort": row.estimated_effort,
            "publicationStatus": row.publication_status, "readinessScore": row.readiness_score, "passengerDemand": row.passenger_demand,
            "developmentPriority": row.development_priority, "notes": row.notes, "updatedAt": iso(row.updated_at),
        })
    return base


@router.get("")
def list_research(db: DbSession) -> list[dict]:
    rows = {r.airport_id: r for r in db.scalars(select(AirportResearch)).all()}
    data_dir = get_settings().data_dir
    survey, sources = load_osm_coverage_survey(data_dir), load_map_sources(data_dir)
    return [research_to_dict(rows.get(a.id), a, survey, sources) for a in db.scalars(select(Airport).order_by(Airport.name)).all()]


@router.put("/{ident}")
def update_research(ident: str, body: ResearchUpdate, db: DbSession, request: Request, user: User = Reviewer) -> dict:
    airport = airport_or_404(db, ident)
    row = db.get(AirportResearch, airport.id)
    if row is None:
        row = AirportResearch(airport_id=airport.id)
        db.add(row)
    changes = body.model_dump(exclude_unset=True)
    for key, value in changes.items():
        if key == "data_freshness":
            value = parse_date(value)
        setattr(row, key, value)
    record_audit(db, user_id=user.id, action="research.update", target_type="airport_research", target_id=airport.id, details={"fields": sorted(changes)}, request_id=request_id_of(request))
    db.commit()
    data_dir = get_settings().data_dir
    return research_to_dict(row, airport, load_osm_coverage_survey(data_dir), load_map_sources(data_dir))
