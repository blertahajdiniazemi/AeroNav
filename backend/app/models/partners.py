from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import Boolean, Date, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UuidPkMixin


class AirportPartner(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "airport_partners"

    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    organisation: Mapped[str] = mapped_column(String(200), nullable=False)
    contact_email: Mapped[str | None] = mapped_column(String(320))
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="prospect")
    agreement_reference: Mapped[str | None] = mapped_column(String(120))
    permissions: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    notes: Mapped[str | None] = mapped_column(Text)


class CommercialPartner(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "commercial_partners"

    organisation: Mapped[str] = mapped_column(String(200), nullable=False)
    contact_email: Mapped[str | None] = mapped_column(String(320))
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="prospect")
    notes: Mapped[str | None] = mapped_column(Text)


class SponsoredListing(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "sponsored_listings"

    partner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("commercial_partners.id", ondelete="CASCADE"), nullable=False, index=True)
    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False, index=True)
    facility_ref: Mapped[str] = mapped_column(String(80), nullable=False)
    label: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    starts_on: Mapped[date | None] = mapped_column(Date)
    ends_on: Mapped[date | None] = mapped_column(Date)
    # Sponsorship never influences routing; this flag exists only so that the rule is explicit and testable.
    affects_routing: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
