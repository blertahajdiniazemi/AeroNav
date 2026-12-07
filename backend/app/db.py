"""SQLAlchemy engine/session management (synchronous, psycopg 3)."""
from __future__ import annotations

from collections.abc import Generator
from functools import lru_cache

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings


@lru_cache
def get_engine() -> Engine:
    settings = get_settings()
    return create_engine(settings.sqlalchemy_url, pool_pre_ping=True, future=True)


@lru_cache
def get_sessionmaker() -> sessionmaker[Session]:
    return sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)


def get_db() -> Generator[Session]:
    db = get_sessionmaker()()
    try:
        yield db
    finally:
        db.close()


def reset_engine_cache() -> None:
    get_engine.cache_clear()
    get_sessionmaker.cache_clear()
