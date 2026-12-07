from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    """Base model: camelCase JSON on the wire, snake_case attributes in Python."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore", str_strip_whitespace=False)


Locale = Literal["en", "sq", "de"]
LOCALES: tuple[str, ...] = ("en", "sq", "de")


class LocalizedText(BaseModel):
    """Text in all supported languages. English is always present; brand names repeat the same string."""

    model_config = ConfigDict(extra="allow")

    en: str
    sq: str | None = None
    de: str | None = None

    def get(self, locale: str) -> str:
        value = getattr(self, locale, None) if locale in LOCALES else None
        return value or self.en


class ErrorDetail(CamelModel):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class ErrorEnvelope(CamelModel):
    error: ErrorDetail


# Lenient e-mail type: syntax only. `EmailStr` rejects reserved domains such as admin@aeronav.local, which the
# demo deployment uses on purpose.
EmailAddress = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=3, max_length=320, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
