from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, UuidPkMixin

FLIGHT_STATUSES = ("scheduled", "boarding", "delayed", "cancelled", "departed", "gate_changed", "unknown")


class Flight(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "flights"
    __table_args__ = (
        UniqueConstraint("flight_number", "flight_date", "provider", name="uq_flights_number_date_provider"),
        CheckConstraint("data_mode IN ('live', 'simulated')", name="ck_flights_data_mode"),
    )

    flight_number: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    airline: Mapped[str | None] = mapped_column(String(10))
    flight_date: Mapped[date] = mapped_column(Date, nullable=False)
    departure_airport_id: Mapped[str | None] = mapped_column(ForeignKey("airports.id", ondelete="SET NULL"))
    departure_iata: Mapped[str | None] = mapped_column(String(3))
    arrival_iata: Mapped[str | None] = mapped_column(String(3))
    scheduled_departure: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    estimated_departure: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    actual_departure: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    scheduled_arrival: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    terminal: Mapped[str | None] = mapped_column(String(20))
    gate: Mapped[str | None] = mapped_column(String(10))
    previous_gate: Mapped[str | None] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="unknown")
    boarding_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    provider: Mapped[str] = mapped_column(String(40), nullable=False)
    data_mode: Mapped[str] = mapped_column(String(10), nullable=False, default="simulated")
    last_updated: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    raw: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    updates: Mapped[list[FlightUpdate]] = relationship(back_populates="flight", cascade="all, delete-orphan")


class FlightUpdate(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "flight_updates"

    flight_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("flights.id", ondelete="CASCADE"), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    previous_value: Mapped[str | None] = mapped_column(String(60))
    new_value: Mapped[str | None] = mapped_column(String(60))
    provider: Mapped[str] = mapped_column(String(40), nullable=False)

    flight: Mapped[Flight] = relationship(back_populates="updates")
