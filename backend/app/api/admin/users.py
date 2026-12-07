"""Admin: user management (super_admin)."""
from __future__ import annotations

import secrets
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from app.api.admin.common import iso
from app.api.deps import DbSession, request_id_of, require_role
from app.core.audit import record_audit
from app.core.errors import ConflictError, NotFoundError
from app.core.security import hash_password
from app.models import Role, User
from app.schemas.admin import RoleUpdate
from app.schemas.common import CamelModel, EmailAddress, Locale

router = APIRouter(prefix="/admin/users", tags=["admin: users"], dependencies=[Depends(require_role("super_admin"))])
SuperAdmin = Depends(require_role("super_admin"))


def user_to_dict(user: User) -> dict:
    return {"id": str(user.id), "email": user.email, "role": user.role.code, "preferredLocale": user.preferred_locale, "isActive": user.is_active, "createdAt": iso(user.created_at), "lastLoginAt": iso(user.last_login_at)}


class UserInvite(CamelModel):
    email: EmailAddress
    role: Literal["super_admin", "gis_admin", "data_reviewer", "airport_partner", "commercial_partner", "passenger"] = "data_reviewer"
    preferred_locale: Locale = "en"


@router.get("")
def list_users(db: DbSession) -> list[dict]:
    return [user_to_dict(u) for u in db.scalars(select(User).order_by(User.created_at)).all()]


@router.post("", status_code=201, summary="Invite a user: creates the account and returns a one-time temporary password")
def invite_user(body: UserInvite, db: DbSession, request: Request, admin: User = SuperAdmin) -> dict:
    """No e-mail is sent by the platform: the temporary password is returned exactly once to the inviting super_admin."""
    if db.scalars(select(User).where(User.email == body.email)).first() is not None:
        raise ConflictError("A user with this e-mail already exists.", details={"email": body.email})
    role = db.scalars(select(Role).where(Role.code == body.role)).first()
    if role is None:
        raise NotFoundError("Unknown role.", details={"role": body.role})
    temporary_password = secrets.token_urlsafe(12)
    user = User(email=body.email, password_hash=hash_password(temporary_password), role=role, preferred_locale=body.preferred_locale)
    db.add(user)
    db.flush()
    record_audit(db, user_id=admin.id, action="user.invite", target_type="user", target_id=str(user.id), details={"role": body.role}, request_id=request_id_of(request))
    db.commit()
    db.refresh(user)
    return {**user_to_dict(user), "temporaryPassword": temporary_password}


@router.put("/{user_id}/role")
def set_role(user_id: str, body: RoleUpdate, db: DbSession, request: Request, admin: User = SuperAdmin) -> dict:
    try:
        target = db.get(User, uuid.UUID(user_id))
    except ValueError:
        target = None
    if target is None:
        raise NotFoundError("Unknown user.", details={"id": user_id})
    if target.id == admin.id:
        raise ConflictError("You cannot change your own role.")
    role = db.scalars(select(Role).where(Role.code == body.role)).first()
    if role is None:
        raise NotFoundError("Unknown role.", details={"role": body.role})
    previous = target.role.code
    target.role = role
    record_audit(db, user_id=admin.id, action="user.role", target_type="user", target_id=str(target.id), details={"from": previous, "to": body.role}, request_id=request_id_of(request))
    db.commit()
    db.refresh(target)
    return user_to_dict(target)
