"""Boarding pass parsing. The barcode is processed in memory only and never stored or logged."""
from __future__ import annotations

from fastapi import APIRouter

from app.schemas.flights import BoardingPassParseRequest
from app.services.bcbp import parse_bcbp

router = APIRouter(prefix="/boarding-pass", tags=["flights"])


@router.post("/parse", summary="Parse an IATA BCBP barcode (flight fields only)")
def parse_endpoint(body: BoardingPassParseRequest) -> dict:
    return parse_bcbp(body.barcode, body.year).model_dump_wire()
