from __future__ import annotations

import logging
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.config import get_settings
from app.core.errors import envelope
from app.core.ratelimit import InMemoryRateLimiter, RedisRateLimiter, build_limiter

audit_logger = logging.getLogger("aeronav.audit")


class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):  # type: ignore[override]
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        request.state.request_id = request_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        return response


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, limiter: InMemoryRateLimiter | RedisRateLimiter | None = None) -> None:  # type: ignore[no-untyped-def]
        super().__init__(app)
        settings = get_settings()
        self.settings = settings
        self.limiter = limiter or build_limiter(settings.redis_url)

    def _bucket(self, path: str) -> tuple[str, int, float] | None:
        s = self.settings
        if not path.startswith("/api/"):
            return None
        if "/navigation/" in path:
            return ("navigation", s.rate_limit_navigation_per_minute, 60.0)
        if path.endswith("/community/report"):
            return ("reports", s.rate_limit_reports_per_hour, 3600.0)
        return ("default", s.rate_limit_per_minute, 60.0)

    async def dispatch(self, request: Request, call_next):  # type: ignore[override]
        if not self.settings.rate_limit_enabled:
            return await call_next(request)
        bucket = self._bucket(request.url.path)
        if bucket is None:
            return await call_next(request)
        name, capacity, period = bucket
        client = request.client.host if request.client else "unknown"
        forwarded = request.headers.get("X-Forwarded-For")
        if forwarded:
            client = forwarded.split(",")[0].strip()
        decision = self.limiter.check(f"{name}:{client}", capacity, period)
        if not decision.allowed:
            return JSONResponse(
                status_code=429,
                content=envelope("rateLimited", "Too many requests. Please slow down.", {"bucket": name}),
                headers={"Retry-After": str(decision.retry_after_s)},
            )
        response = await call_next(request)
        response.headers["X-RateLimit-Remaining"] = str(decision.remaining)
        return response


class AuditTrailMiddleware(BaseHTTPMiddleware):
    """Structured access log for privileged and account endpoints (method, path, status, duration, request id).

    Deliberately logs no client address, no request body and no token: it complements the audit_logs table,
    which records *what changed* per write endpoint.
    """

    PREFIXES = ("/api/v1/admin", "/api/v1/auth")

    async def dispatch(self, request: Request, call_next):  # type: ignore[override]
        started = time.perf_counter()
        response = await call_next(request)
        path = request.url.path
        if path.startswith(self.PREFIXES):
            audit_logger.info(
                "%s %s -> %s (%.1f ms) request_id=%s",
                request.method, path, response.status_code, (time.perf_counter() - started) * 1000.0,
                getattr(request.state, "request_id", "-"),
            )
        return response


def install_middleware(app: FastAPI) -> None:
    app.add_middleware(AuditTrailMiddleware)
    app.add_middleware(RateLimitMiddleware)
    app.add_middleware(RequestIdMiddleware)
