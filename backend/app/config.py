"""Application settings (pydantic-settings). Values come from environment variables or a .env file."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore")

    environment: str = Field(default="development", alias="ENVIRONMENT")
    database_url: str = Field(
        default="postgresql+psycopg://aeronav:aeronav@localhost:5432/aeronav", alias="DATABASE_URL"
    )
    jwt_secret: str = Field(default="change-me-in-production-please-really", alias="JWT_SECRET")
    jwt_expires_minutes: int = Field(default=720, alias="JWT_EXPIRES_MINUTES")
    admin_email: str = Field(default="admin@aeronav.local", alias="ADMIN_EMAIL")
    admin_password: str = Field(default="AeroNav-Demo-2026", alias="ADMIN_PASSWORD")
    flight_provider: str = Field(default="simulated", alias="FLIGHT_PROVIDER")
    aerodatabox_api_key: str | None = Field(default=None, alias="AERODATABOX_API_KEY")
    redis_url: str | None = Field(default=None, alias="REDIS_URL")
    cors_origins: list[str] = Field(default=["http://localhost:3000", "http://127.0.0.1:3000"], alias="CORS_ORIGINS")
    rate_limit_enabled: bool = Field(default=True, alias="RATE_LIMIT_ENABLED")
    rate_limit_per_minute: int = Field(default=120, alias="RATE_LIMIT_PER_MINUTE")
    rate_limit_navigation_per_minute: int = Field(default=60, alias="RATE_LIMIT_NAVIGATION_PER_MINUTE")
    rate_limit_reports_per_hour: int = Field(default=10, alias="RATE_LIMIT_REPORTS_PER_HOUR")
    locales_dir: Path = Field(default=REPO_DIR / "locales", alias="LOCALES_DIR")
    data_dir: Path = Field(default=REPO_DIR / "data", alias="DATA_DIR")
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [v.strip() for v in value.split(",") if v.strip()]
        return value

    @property
    def sqlalchemy_url(self) -> str:
        url = self.database_url
        if url.startswith("postgresql://"):
            url = "postgresql+psycopg://" + url[len("postgresql://") :]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()


def reset_settings_cache() -> None:
    get_settings.cache_clear()
