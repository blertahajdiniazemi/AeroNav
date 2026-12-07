"""Token-bucket rate limiting with an in-memory backend and an optional Redis fixed-window backend."""
from __future__ import annotations

import math
import threading
import time
from dataclasses import dataclass


@dataclass
class Decision:
    allowed: bool
    retry_after_s: int = 0
    remaining: int = 0


class InMemoryRateLimiter:
    """Classic token bucket per key: `capacity` tokens, refilled at `capacity / period_s` tokens per second."""

    def __init__(self) -> None:
        self._buckets: dict[str, tuple[float, float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str, capacity: int, period_s: float, now: float | None = None) -> Decision:
        now = time.monotonic() if now is None else now
        rate = capacity / period_s
        with self._lock:
            tokens, last = self._buckets.get(key, (float(capacity), now))
            tokens = min(float(capacity), tokens + (now - last) * rate)
            if tokens >= 1:
                tokens -= 1
                self._buckets[key] = (tokens, now)
                return Decision(True, 0, int(tokens))
            self._buckets[key] = (tokens, now)
            retry = math.ceil((1 - tokens) / rate)
            return Decision(False, max(1, retry), 0)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


class RedisRateLimiter:
    """Fixed-window counter in Redis (INCR + EXPIRE). Good enough for horizontal scaling."""

    def __init__(self, url: str) -> None:
        import redis  # local import: optional dependency at runtime

        self._client = redis.Redis.from_url(url)

    def check(self, key: str, capacity: int, period_s: float, now: float | None = None) -> Decision:
        window = int(time.time() // period_s)
        redis_key = f"aeronav:rl:{key}:{window}"
        pipe = self._client.pipeline()
        pipe.incr(redis_key)
        pipe.expire(redis_key, int(period_s) + 1)
        count, _ = pipe.execute()
        if count <= capacity:
            return Decision(True, 0, capacity - int(count))
        retry = int(period_s - (time.time() % period_s)) or 1
        return Decision(False, retry, 0)

    def reset(self) -> None:  # pragma: no cover - only used in tests with the memory backend
        pass


def build_limiter(redis_url: str | None) -> InMemoryRateLimiter | RedisRateLimiter:
    if redis_url:
        try:
            limiter = RedisRateLimiter(redis_url)
            limiter._client.ping()
            return limiter
        except Exception:
            pass
    return InMemoryRateLimiter()
