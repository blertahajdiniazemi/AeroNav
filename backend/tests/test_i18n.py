"""Locale files: key parity, placeholder parity, ICU-lite formatting, error codes."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.config import get_settings
from app.core import errors
from app.core.i18n import flatten, format_message, localized, translate, translate_or_none

LOCALES = ("en", "sq", "de")


def _messages(locale: str) -> dict:
    return json.loads((get_settings().locales_dir / f"{locale}.json").read_text(encoding="utf-8"))


def _top_level_groups(text: str) -> list[str]:
    """Inner texts of every depth-0 {...} group."""
    groups: list[str] = []
    depth, start = 0, -1
    for index, char in enumerate(text):
        if char == "{":
            if depth == 0:
                start = index
            depth += 1
        elif char == "}" and depth > 0:
            depth -= 1
            if depth == 0:
                groups.append(text[start + 1 : index])
    return groups


def placeholders(template: str) -> set[str]:
    """ICU variables used by a message: {name} and the argument of {name, plural, ...} including nested branch variables."""
    names: set[str] = set()
    for inner in _top_level_groups(template):
        head, *rest = inner.split(",", 1)
        name = head.strip()
        if rest:
            if name:
                names.add(name)
            for body in _top_level_groups(rest[0]):
                names |= placeholders(body)
        elif name and name != "#":
            names.add(name)
    return names


def test_locale_files_exist_and_have_identical_keys():
    flats = {locale: flatten(_messages(locale)) for locale in LOCALES}
    assert len(flats["en"]) > 500
    for locale in LOCALES[1:]:
        missing = set(flats["en"]) - set(flats[locale])
        extra = set(flats[locale]) - set(flats["en"])
        assert not missing, f"{locale} is missing {sorted(missing)[:10]}"
        assert not extra, f"{locale} has extra keys {sorted(extra)[:10]}"
        for key, value in flats["en"].items():
            assert flats[locale][key].strip(), f"{locale}.{key} is empty"
            assert placeholders(value) == placeholders(flats[locale][key]), f"placeholder mismatch for {key}: {value!r} vs {flats[locale][key]!r}"


def test_no_hardcoded_ui_text_only_keys_in_errors_module():
    codes = {cls.code for cls in vars(errors).values() if isinstance(cls, type) and issubclass(cls, errors.AppError)}
    en = flatten(_messages("en"))
    for code in ("mapUnavailable", "gateNotFound", "noRoute", "unauthorized", "notFound", "invalidGeometry", "flightUnavailable", "generic"):
        assert code in codes
        for locale in LOCALES:
            assert f"errors.{code}" in flatten(_messages(locale))
    assert "errors.boardingPassUnreadable" in en


def test_format_message_icu_lite():
    assert format_message("Walk {distance} m", {"distance": 120}) == "Walk 120 m"
    plural = "{n, plural, =0{no minutes} one{# minute} other{# minutes}}"
    assert format_message(plural, {"n": 0}) == "no minutes"
    assert format_message(plural, {"n": 1}) == "1 minute"
    assert format_message(plural, {"n": 9}) == "9 minutes"
    assert format_message("{n, plural, one{{n} Minute} other{{n} Minuten}}", {"n": 2}) == "2 Minuten"


@pytest.mark.parametrize("locale", LOCALES)
def test_translate_core_keys(locale):
    assert translate(locale, "common.labels.gateNamed", code="A12").endswith("A12")
    assert "120" in translate(locale, "route.instructions.straight", distance=120)
    assert translate(locale, "does.not.exist") == "does.not.exist"
    assert translate_or_none(locale, "does.not.exist") is None


def test_localized_returns_all_three_languages():
    value = localized("common.labels.gateNamed", code="B5")
    assert set(value) == set(LOCALES)
    assert value["sq"] == "Porta B5" and value["en"] == "Gate B5"


def test_locale_directory_configurable():
    assert Path(get_settings().locales_dir).is_dir()
