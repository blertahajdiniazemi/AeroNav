"""Admin: partner registry (super_admin). Sponsorship never influences routing."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import Field
from sqlalchemy import select

from app.api.admin.common import iso
from app.api.deps import DbSession, airport_or_404, request_id_of, require_role
from app.core.audit import record_audit
from app.models import AirportPartner, CommercialPartner, User
from app.schemas.common import CamelModel, EmailAddress

router = APIRouter(prefix="/admin/partners", tags=["admin: partners"], dependencies=[Depends(require_role("super_admin"))])
SuperAdmin = Depends(require_role("super_admin"))


class AirportPartnerIn(CamelModel):
    airport_id: str
    organisation: str = Field(min_length=2, max_length=200)
    contact_email: EmailAddress | None = None
    status: str = Field(default="prospect", pattern="^(prospect|negotiating|active|ended)$")
    agreement_reference: str | None = None
    notes: str | None = None


class CommercialPartnerIn(CamelModel):
    organisation: str = Field(min_length=2, max_length=200)
    contact_email: EmailAddress | None = None
    status: str = Field(default="prospect", pattern="^(prospect|negotiating|active|ended)$")
    notes: str | None = None


@router.get("/airport")
def list_airport_partners(db: DbSession) -> list[dict]:
    return [{"id": str(p.id), "airportId": p.airport_id, "organisation": p.organisation, "contactEmail": p.contact_email, "status": p.status, "agreementReference": p.agreement_reference, "notes": p.notes, "createdAt": iso(p.created_at)} for p in db.scalars(select(AirportPartner).order_by(AirportPartner.created_at)).all()]


@router.post("/airport", status_code=201)
def create_airport_partner(body: AirportPartnerIn, db: DbSession, request: Request, user: User = SuperAdmin) -> dict:
    airport = airport_or_404(db, body.airport_id)
    partner = AirportPartner(airport_id=airport.id, organisation=body.organisation, contact_email=body.contact_email, status=body.status, agreement_reference=body.agreement_reference, notes=body.notes, permissions={})
    db.add(partner)
    db.flush()
    record_audit(db, user_id=user.id, action="partner.airport.create", target_type="airport_partner", target_id=str(partner.id), details={"airportId": airport.id}, request_id=request_id_of(request))
    db.commit()
    return {"id": str(partner.id), "airportId": partner.airport_id, "organisation": partner.organisation, "status": partner.status}


@router.get("/commercial")
def list_commercial_partners(db: DbSession) -> list[dict]:
    return [{"id": str(p.id), "organisation": p.organisation, "contactEmail": p.contact_email, "status": p.status, "notes": p.notes, "createdAt": iso(p.created_at)} for p in db.scalars(select(CommercialPartner).order_by(CommercialPartner.created_at)).all()]


@router.post("/commercial", status_code=201)
def create_commercial_partner(body: CommercialPartnerIn, db: DbSession, request: Request, user: User = SuperAdmin) -> dict:
    partner = CommercialPartner(organisation=body.organisation, contact_email=body.contact_email, status=body.status, notes=body.notes)
    db.add(partner)
    db.flush()
    record_audit(db, user_id=user.id, action="partner.commercial.create", target_type="commercial_partner", target_id=str(partner.id), request_id=request_id_of(request))
    db.commit()
    return {"id": str(partner.id), "organisation": partner.organisation, "status": partner.status}
