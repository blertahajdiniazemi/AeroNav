"""Authentication and account endpoints (JWT HS256, argon2id passwords)."""
from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Request, Response
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession, request_id_of
from app.core.audit import record_audit
from app.core.errors import AppError, ConflictError, InvalidRequestError, UnauthorizedError
from app.core.security import create_access_token, hash_password, verify_password
from app.models import Airport, FavoriteAirport, Role, User, UserPreference
from app.schemas.auth import LoginRequest, PasswordChangeRequest, PreferencesModel, RegisterRequest, TokenResponse, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


def user_out(user: User) -> UserOut:
    return UserOut(id=str(user.id), email=user.email, role=user.role.code, preferred_locale=user.preferred_locale)


def _token_response(user: User) -> TokenResponse:
    token, expires_in = create_access_token(user.id, user.role.code)
    return TokenResponse(access_token=token, expires_in=expires_in, user=user_out(user))


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, db: DbSession, request: Request) -> TokenResponse:
    user = db.scalars(select(User).where(User.email == body.email.lower())).first()
    if user is None or not user.is_active or not verify_password(body.password, user.password_hash):
        raise UnauthorizedError("Invalid email or password.")
    user.last_login_at = datetime.now(UTC)
    record_audit(db, user_id=user.id, action="auth.login", target_type="user", target_id=str(user.id), request_id=request_id_of(request))
    db.commit()
    return _token_response(user)


@router.post("/register", response_model=TokenResponse, status_code=201, summary="Optional passenger account")
def register(body: RegisterRequest, db: DbSession, request: Request) -> TokenResponse:
    email = body.email.lower()
    if db.scalars(select(User).where(User.email == email)).first() is not None:
        raise ConflictError("An account with this email already exists.")
    role = db.scalars(select(Role).where(Role.code == "passenger")).first()
    if role is None:
        raise InvalidRequestError("Roles are not seeded; run `python -m app.seed`.")
    user = User(email=email, password_hash=hash_password(body.password), role=role, preferred_locale=body.preferred_locale)
    user.preferences = UserPreference(preferred_locale=body.preferred_locale)
    db.add(user)
    db.flush()
    record_audit(db, user_id=user.id, action="auth.register", target_type="user", target_id=str(user.id), request_id=request_id_of(request))
    db.commit()
    return _token_response(user)


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser) -> UserOut:
    return user_out(user)


@router.delete("/me", status_code=204, summary="Delete the account and all associated data")
def delete_me(user: CurrentUser, db: DbSession, request: Request) -> Response:
    record_audit(db, user_id=None, action="auth.delete_account", target_type="user", target_id=str(user.id), request_id=request_id_of(request))
    db.delete(user)
    db.commit()
    return Response(status_code=204)


@router.put("/me/password", status_code=204, summary="Change the password of the signed-in account")
def change_password(body: PasswordChangeRequest, user: CurrentUser, db: DbSession, request: Request) -> Response:
    """Lets invited staff replace their one-time temporary password. The current password is always required."""
    if not verify_password(body.current_password, user.password_hash):
        raise AppError("The current password is incorrect.", status_code=400, code="invalidPassword")
    user.password_hash = hash_password(body.new_password)
    record_audit(db, user_id=user.id, action="auth.password_change", target_type="user", target_id=str(user.id), request_id=request_id_of(request))
    db.commit()
    return Response(status_code=204)


def _preferences(db, user: User) -> UserPreference:
    if user.preferences is None:
        user.preferences = UserPreference(preferred_locale=user.preferred_locale)
        db.flush()
    return user.preferences


def _preferences_out(db, user: User) -> PreferencesModel:
    prefs = _preferences(db, user)
    favorites = db.scalars(select(Airport.iata).join(FavoriteAirport, FavoriteAirport.airport_id == Airport.id).where(FavoriteAirport.user_id == user.id).order_by(Airport.iata)).all()
    return PreferencesModel(
        preferred_locale=prefs.preferred_locale, walking_speed_mps=prefs.walking_speed_mps, accessibility=prefs.accessibility or {},
        notifications=prefs.notifications or {}, route_preferences=prefs.route_preferences or {}, safety_buffer_minutes=prefs.safety_buffer_minutes,
        analytics_opt_in=prefs.analytics_opt_in, favorite_airports=list(favorites),
    )


@router.get("/me/preferences", response_model=PreferencesModel)
def get_preferences(user: CurrentUser, db: DbSession) -> PreferencesModel:
    return _preferences_out(db, user)


@router.put("/me/preferences", response_model=PreferencesModel)
def put_preferences(body: PreferencesModel, user: CurrentUser, db: DbSession) -> PreferencesModel:
    prefs = _preferences(db, user)
    prefs.preferred_locale = body.preferred_locale
    user.preferred_locale = body.preferred_locale
    prefs.walking_speed_mps = body.walking_speed_mps
    prefs.accessibility = body.accessibility
    prefs.notifications = body.notifications
    prefs.route_preferences = body.route_preferences
    prefs.safety_buffer_minutes = body.safety_buffer_minutes
    prefs.analytics_opt_in = body.analytics_opt_in
    wanted = {code.upper() for code in body.favorite_airports}
    airports = {a.iata: a for a in db.scalars(select(Airport).where(Airport.iata.in_(wanted))).all()} if wanted else {}
    unknown = sorted(wanted - set(airports))
    if unknown:
        raise InvalidRequestError("Unknown airport codes in favoriteAirports.", details={"unknown": unknown})
    current = {f.airport_id: f for f in db.scalars(select(FavoriteAirport).where(FavoriteAirport.user_id == user.id)).all()}
    wanted_ids = {a.id for a in airports.values()}
    for airport_id, fav in current.items():
        if airport_id not in wanted_ids:
            db.delete(fav)
    for airport_id in wanted_ids - set(current):
        db.add(FavoriteAirport(user_id=user.id, airport_id=airport_id))
    db.commit()
    return _preferences_out(db, user)
