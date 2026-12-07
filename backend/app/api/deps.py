"""FastAPI dependencies: database session, authenticated user, role checks."""
from __future__ import annotations

import uuid
from collections.abc import Callable
from typing import Annotated

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.errors import ForbiddenError, MapUnavailableError, NotFoundError, UnauthorizedError
from app.core.rbac import is_allowed
from app.core.security import decode_access_token
from app.db import get_db
from app.models import Airport, User
from app.services.packages import get_published_package
from app.services.registry import get_airport

bearer_scheme = HTTPBearer(auto_error=False)
DbSession = Annotated[Session, Depends(get_db)]
Credentials = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)]


def _load_user(db: Session, credentials: HTTPAuthorizationCredentials | None) -> User | None:
    if credentials is None or (credentials.scheme or "").lower() != "bearer":
        return None
    try:
        payload = decode_access_token(credentials.credentials)
    except jwt.PyJWTError as exc:
        raise UnauthorizedError("Invalid or expired token.") from exc
    try:
        user_id = uuid.UUID(str(payload.get("sub")))
    except ValueError as exc:
        raise UnauthorizedError("Invalid token subject.") from exc
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise UnauthorizedError("Unknown or inactive user.")
    return user


def get_current_user(db: DbSession, credentials: Credentials) -> User:
    user = _load_user(db, credentials)
    if user is None:
        raise UnauthorizedError()
    return user


def get_optional_user(db: DbSession, credentials: Credentials) -> User | None:
    return _load_user(db, credentials)


CurrentUser = Annotated[User, Depends(get_current_user)]
OptionalUser = Annotated[User | None, Depends(get_optional_user)]


def require_role(minimum: str | None = None, allowed: set[str] | None = None) -> Callable[..., User]:
    def dependency(user: CurrentUser) -> User:
        if not is_allowed(user.role.code, minimum=minimum, allowed=allowed):
            raise ForbiddenError(details={"requiredRole": minimum, "allowedRoles": sorted(allowed) if allowed else None})
        return user

    return dependency


def request_id_of(request: Request) -> str | None:
    return getattr(request.state, "request_id", None)


def airport_or_404(db: Session, ident: str) -> Airport:
    airport = get_airport(db, ident)
    if airport is None:
        raise NotFoundError("Unknown airport.", details={"airport": ident})
    return airport


def published_or_404(db: Session, airport: Airport):
    published = get_published_package(db, airport)
    if published is None:
        raise MapUnavailableError(details={"iata": airport.iata, "mappingStatus": airport.mapping_status, "fictional": airport.fictional})
    return published
