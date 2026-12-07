from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import ROLE_CODES, Base, TimestampMixin, UuidPkMixin, check_in


class Role(Base, TimestampMixin):
    __tablename__ = "roles"
    __table_args__ = (CheckConstraint(check_in("code", ROLE_CODES), name="ck_roles_code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    level: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    description: Mapped[str | None] = mapped_column(Text)

    users: Mapped[list[User]] = relationship(back_populates="role")


class User(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"), nullable=False)
    preferred_locale: Mapped[str] = mapped_column(String(5), nullable=False, default="en")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    role: Mapped[Role] = relationship(back_populates="users", lazy="joined")
    preferences: Mapped[UserPreference | None] = relationship(back_populates="user", uselist=False, cascade="all, delete-orphan")
    favorite_airports: Mapped[list[FavoriteAirport]] = relationship(back_populates="user", cascade="all, delete-orphan")
    saved_trips: Mapped[list[SavedTrip]] = relationship(back_populates="user", cascade="all, delete-orphan")
    notifications: Mapped[list[Notification]] = relationship(back_populates="user", cascade="all, delete-orphan")


class UserPreference(Base, TimestampMixin):
    __tablename__ = "user_preferences"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    preferred_locale: Mapped[str] = mapped_column(String(5), nullable=False, default="en")
    walking_speed_mps: Mapped[float] = mapped_column(Float, nullable=False, default=1.25)
    accessibility: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    notifications: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    route_preferences: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    safety_buffer_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=15)
    analytics_opt_in: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    user: Mapped[User] = relationship(back_populates="preferences")


class FavoriteAirport(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "favorite_airports"
    __table_args__ = (UniqueConstraint("user_id", "airport_id", name="uq_favorite_airports_user_airport"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    airport_id: Mapped[str] = mapped_column(ForeignKey("airports.id", ondelete="CASCADE"), nullable=False)

    user: Mapped[User] = relationship(back_populates="favorite_airports")


class SavedTrip(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "saved_trips"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str | None] = mapped_column(String(200))
    departure_airport_id: Mapped[str | None] = mapped_column(ForeignKey("airports.id", ondelete="SET NULL"))
    arrival_airport_id: Mapped[str | None] = mapped_column(ForeignKey("airports.id", ondelete="SET NULL"))
    flight_number: Mapped[str | None] = mapped_column(String(10))
    flight_date: Mapped[str | None] = mapped_column(String(10))
    details: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    user: Mapped[User] = relationship(back_populates="saved_trips")


class Notification(Base, UuidPkMixin, TimestampMixin):
    __tablename__ = "notifications"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    title_key: Mapped[str] = mapped_column(String(120), nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    user: Mapped[User] = relationship(back_populates="notifications")


__all__ = ["Role", "User", "UserPreference", "FavoriteAirport", "SavedTrip", "Notification", "JSON", "Uuid"]
