"""Token-bucket rate limiter and the middleware."""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.middleware import RateLimitMiddleware
from app.core.ratelimit import InMemoryRateLimiter, build_limiter


def test_token_bucket_allows_capacity_then_refills():
    limiter = InMemoryRateLimiter()
    now = 1_000.0
    for i in range(3):
        decision = limiter.check("k", capacity=3, period_s=60.0, now=now)
        assert decision.allowed, i
    denied = limiter.check("k", capacity=3, period_s=60.0, now=now)
    assert not denied.allowed and denied.retry_after_s >= 1 and denied.remaining == 0
    assert not limiter.check("k", capacity=3, period_s=60.0, now=now + 10).allowed  # 0.5 token: still empty
    assert limiter.check("k", capacity=3, period_s=60.0, now=now + 21).allowed  # 1.05 tokens refilled
    assert limiter.check("other", capacity=3, period_s=60.0, now=now).allowed  # independent key
    limiter.reset()
    assert limiter.check("k", capacity=1, period_s=60.0, now=now).allowed


def test_build_limiter_falls_back_to_memory_without_redis():
    assert isinstance(build_limiter(None), InMemoryRateLimiter)
    assert isinstance(build_limiter(""), InMemoryRateLimiter)


class _Enabled(RateLimitMiddleware):
    def __init__(self, app, **kwargs):  # type: ignore[no-untyped-def]
        super().__init__(app, limiter=InMemoryRateLimiter())
        self.settings = self.settings.model_copy(update={"rate_limit_enabled": True, "rate_limit_per_minute": 2, "rate_limit_navigation_per_minute": 1})


def test_middleware_returns_429_with_retry_after_and_envelope():
    app = FastAPI()
    app.add_middleware(_Enabled)

    @app.get("/api/v1/airports")
    def airports() -> dict:
        return {"ok": True}

    @app.post("/api/v1/navigation/route")
    def route() -> dict:
        return {"ok": True}

    @app.get("/static")
    def static() -> dict:
        return {"ok": True}

    with TestClient(app) as client:
        assert client.get("/api/v1/airports").status_code == 200
        second = client.get("/api/v1/airports")
        assert second.status_code == 200 and second.headers["X-RateLimit-Remaining"] == "0"
        third = client.get("/api/v1/airports")
        assert third.status_code == 429
        assert third.headers["Retry-After"] and third.json()["error"]["code"] == "rateLimited"
        assert client.post("/api/v1/navigation/route").status_code == 200  # separate bucket
        assert client.post("/api/v1/navigation/route").status_code == 429
        assert client.get("/api/v1/airports", headers={"X-Forwarded-For": "203.0.113.9"}).status_code == 200  # another client
        for _ in range(5):
            assert client.get("/static").status_code == 200  # not rate limited
