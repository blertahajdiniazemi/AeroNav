from __future__ import annotations

from fastapi import APIRouter, Query, Request, Response

from app.api.airports import package_response
from app.api.deps import DbSession, airport_or_404, published_or_404

router = APIRouter(prefix="/maps", tags=["airports"])


@router.get("/download", summary="Download the published map package as a file")
def download_endpoint(db: DbSession, request: Request, iata: str = Query(..., min_length=3, max_length=3)) -> Response:
    airport = airport_or_404(db, iata)
    content, checksum, version = published_or_404(db, airport)
    name = f"aeronav-{airport.iata}-{version.version}.map-package.json"
    return package_response(content, checksum, version.version, request, attachment_name=name)
