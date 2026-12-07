"""Loads /locales/*.json and renders messages with a minimal ICU MessageFormat subset.

Supported syntax: `{name}` substitution and `{name, plural, =0 {...} one {...} other {...}}` with `#`
standing for the number inside plural branches. Branches may nest further `{...}` placeholders.
English, Albanian and German all use the CLDR rule `one` = exactly 1.
"""
from __future__ import annotations

import json
from functools import lru_cache
from typing import Any

from app.config import get_settings

SUPPORTED_LOCALES: tuple[str, ...] = ("en", "sq", "de")
DEFAULT_LOCALE = "en"


@lru_cache
def load_messages(locale: str) -> dict[str, Any]:
    path = get_settings().locales_dir / f"{locale}.json"
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


def flatten(messages: dict[str, Any], prefix: str = "") -> dict[str, str]:
    out: dict[str, str] = {}
    for key, value in messages.items():
        full = f"{prefix}.{key}" if prefix else key
        if isinstance(value, dict):
            out.update(flatten(value, full))
        else:
            out[full] = str(value)
    return out


@lru_cache
def flat_messages(locale: str) -> dict[str, str]:
    return flatten(load_messages(locale))


def normalize_locale(locale: str | None) -> str:
    if not locale:
        return DEFAULT_LOCALE
    short = locale.split("-")[0].lower()
    return short if short in SUPPORTED_LOCALES else DEFAULT_LOCALE


def _split_top_level(body: str) -> list[tuple[str, str]]:
    """Parse `=0 {..} one {..} other {..}` into (selector, text) pairs, honouring nested braces."""
    pairs: list[tuple[str, str]] = []
    i, n = 0, len(body)
    while i < n:
        while i < n and body[i].isspace():
            i += 1
        start = i
        while i < n and body[i] != "{" and not body[i].isspace():
            i += 1
        selector = body[start:i]
        while i < n and body[i].isspace():
            i += 1
        if i >= n or body[i] != "{":
            break
        depth, j = 0, i
        while j < n:
            if body[j] == "{":
                depth += 1
            elif body[j] == "}":
                depth -= 1
                if depth == 0:
                    break
            j += 1
        pairs.append((selector, body[i + 1 : j]))
        i = j + 1
    return pairs


def _plural_category(value: Any) -> str:
    try:
        return "one" if float(value) == 1 else "other"
    except (TypeError, ValueError):
        return "other"


def format_message(template: str, variables: dict[str, Any] | None = None) -> str:
    variables = variables or {}
    out: list[str] = []
    i, n = 0, len(template)
    while i < n:
        ch = template[i]
        if ch != "{":
            out.append(ch)
            i += 1
            continue
        depth, j = 0, i
        while j < n:
            if template[j] == "{":
                depth += 1
            elif template[j] == "}":
                depth -= 1
                if depth == 0:
                    break
            j += 1
        inner = template[i + 1 : j]
        i = j + 1
        head, _, rest = inner.partition(",")
        name = head.strip()
        value = variables.get(name, "")
        if not rest:
            out.append(_stringify(value))
            continue
        kind, _, body = rest.strip().partition(",")
        if kind.strip() == "plural":
            branches = dict(_split_top_level(body))
            exact = f"={value}"
            branch = branches.get(exact) or branches.get(_plural_category(value)) or branches.get("other") or ""
            branch = branch.replace("#", _stringify(value))
            out.append(format_message(branch, variables))
        else:
            out.append(_stringify(value))
    return "".join(out)


def _stringify(value: Any) -> str:
    if isinstance(value, float):
        return str(int(value)) if value.is_integer() else f"{value:g}"
    return str(value)


def translate(locale: str, key: str, **variables: Any) -> str:
    loc = normalize_locale(locale)
    template = flat_messages(loc).get(key)
    if template is None and loc != DEFAULT_LOCALE:
        template = flat_messages(DEFAULT_LOCALE).get(key)
    if template is None:
        return key
    return format_message(template, variables)


def translate_or_none(locale: str, key: str, **variables: Any) -> str | None:
    loc = normalize_locale(locale)
    template = flat_messages(loc).get(key)
    if template is None:
        return None
    return format_message(template, variables)


def localized(key: str, **variables: Any) -> dict[str, str]:
    """Render a key in every supported locale → LocalizedText dict."""
    return {loc: translate(loc, key, **variables) for loc in SUPPORTED_LOCALES}
