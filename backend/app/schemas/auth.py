from __future__ import annotations

from typing import Any

from pydantic import Field

from app.schemas.common import CamelModel, EmailAddress


class LoginRequest(CamelModel):
    email: EmailAddress
    password: str = Field(min_length=8, max_length=200)


class RegisterRequest(CamelModel):
    email: EmailAddress
    password: str = Field(min_length=10, max_length=200)
    preferred_locale: str = Field(default="en", pattern="^(en|sq|de)$")


class PasswordChangeRequest(CamelModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=10, max_length=200)


class UserOut(CamelModel):
    id: str
    email: str
    role: str
    preferred_locale: str


class TokenResponse(CamelModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


class PreferencesModel(CamelModel):
    preferred_locale: str = Field(default="en", pattern="^(en|sq|de)$")
    walking_speed_mps: float = Field(default=1.25, gt=0.2, lt=3.0)
    accessibility: dict[str, Any] = Field(default_factory=dict)
    notifications: dict[str, Any] = Field(default_factory=dict)
    route_preferences: dict[str, Any] = Field(default_factory=dict)
    safety_buffer_minutes: int = Field(default=15, ge=0, le=180)
    analytics_opt_in: bool = False
    favorite_airports: list[str] = Field(default_factory=list)
