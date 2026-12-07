"""Structured application errors and FastAPI exception handlers.

Error codes map to keys under `errors.*` in /locales/*.json so the frontend can translate them.
Codes that have no locale entry (invalidRequest, rateLimited, forbidden, conflict, licenceBlocked,
validationFailed) fall back to `errors.generic` on the client.
"""
from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.i18n import translate_or_none

logger = logging.getLogger("aeronav.errors")


class AppError(Exception):
    status_code = 400
    code = "generic"

    def __init__(self, message: str | None = None, *, details: dict[str, Any] | None = None, status_code: int | None = None, code: str | None = None, headers: dict[str, str] | None = None):
        if code:
            self.code = code
        if status_code:
            self.status_code = status_code
        self.details = details or {}
        self.headers = headers or {}
        self.message = message or translate_or_none("en", f"errors.{self.code}") or self.code
        super().__init__(self.message)


class NotFoundError(AppError):
    status_code = 404
    code = "notFound"


class MapUnavailableError(AppError):
    status_code = 404
    code = "mapUnavailable"


class GateNotFoundError(AppError):
    status_code = 404
    code = "gateNotFound"


class NoRouteError(AppError):
    status_code = 404
    code = "noRoute"


class UnauthorizedError(AppError):
    status_code = 401
    code = "unauthorized"


class ForbiddenError(AppError):
    status_code = 403
    code = "forbidden"


class ConflictError(AppError):
    status_code = 409
    code = "conflict"


class LicenceBlockedError(AppError):
    status_code = 409
    code = "licenceBlocked"


class ValidationFailedError(AppError):
    status_code = 409
    code = "validationFailed"


class InvalidGeometryError(AppError):
    status_code = 422
    code = "invalidGeometry"


class InvalidRequestError(AppError):
    status_code = 422
    code = "invalidRequest"


class RateLimitedError(AppError):
    status_code = 429
    code = "rateLimited"


class FlightUnavailableError(AppError):
    status_code = 503
    code = "flightUnavailable"


def envelope(code: str, message: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, "details": details or {}}}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content=envelope(exc.code, exc.message, exc.details), headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [{"loc": [str(x) for x in e.get("loc", [])], "msg": e.get("msg", ""), "type": e.get("type", "")} for e in exc.errors()]
        return JSONResponse(status_code=422, content=envelope("invalidRequest", "The request is invalid.", {"errors": errors}))

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {401: "unauthorized", 403: "forbidden", 404: "notFound", 405: "methodNotAllowed", 429: "rateLimited"}.get(exc.status_code, "generic")
        message = exc.detail if isinstance(exc.detail, str) else (translate_or_none("en", f"errors.{code}") or code)
        return JSONResponse(status_code=exc.status_code, content=envelope(code, message), headers=getattr(exc, "headers", None) or {})

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("unhandled error: %s", exc)
        return JSONResponse(status_code=500, content=envelope("generic", translate_or_none("en", "errors.generic") or "Something went wrong."))
