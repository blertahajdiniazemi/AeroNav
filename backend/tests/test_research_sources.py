"""The catalogue of published airport maps: file consistency, loader and dashboard summary."""
from __future__ import annotations

import datetime
import json
import re

from app.config import REPO_DIR
from app.services.research_sources import CONFIDENCE_VALUES, MAP_FORMATS, REUSE_VALUES, SOURCES_SCHEMA, load_map_sources, sources_summary

DATA_DIR = REPO_DIR / "data"


def test_catalogue_file_is_consistent_with_the_registry():
    doc = json.loads((DATA_DIR / "airports" / "map-sources.json").read_text(encoding="utf-8"))
    assert doc["schema"] == SOURCES_SCHEMA
    registry = {a["iata"]: a for a in json.loads((DATA_DIR / "airports" / "airports.json").read_text(encoding="utf-8"))["airports"]}
    for iata, entry in doc["airports"].items():
        assert iata in registry and not registry[iata].get("fictional"), iata
        datetime.date.fromisoformat(entry["checkedAt"])
        assert entry["confidence"] in CONFIDENCE_VALUES, iata
        assert isinstance(entry["officialMaps"], list)
        for item in entry["officialMaps"]:
            assert item["url"].startswith("https://") and item["format"] in MAP_FORMATS, (iata, item)
        terms = entry.get("termsOfUse")
        if terms:
            assert terms["reuse"] in REUSE_VALUES, iata
        for dataset in entry.get("openData") or []:
            assert dataset["url"].startswith("https://"), (iata, dataset)
        for diagram in entry.get("wikimediaCommons") or []:
            assert diagram["url"].startswith("https://commons.wikimedia.org/"), (iata, diagram)
        assert not re.search(r"[\w.+-]+@[\w-]+\.[\w.-]+", json.dumps(entry)), f"{iata}: the catalogue must not hold e-mail addresses"
    if doc["airports"]:
        assert doc["checkedAt"] is not None


def test_loader_ignores_missing_or_foreign_files(tmp_path):
    assert load_map_sources(tmp_path) == {}
    (tmp_path / "airports").mkdir()
    (tmp_path / "airports" / "map-sources.json").write_text('{"schema": "other/1", "airports": {"PRN": {}}}', encoding="utf-8")
    assert load_map_sources(tmp_path) == {}
    (tmp_path / "airports" / "map-sources.json").write_text(json.dumps({"schema": SOURCES_SCHEMA, "airports": {"prn": {"checkedAt": "2026-12-07"}, "bad": 3}}), encoding="utf-8")
    assert list(load_map_sources(tmp_path)) == ["PRN"]


def test_summary_drops_invalid_values_and_keeps_https_links():
    entry = {
        "checkedAt": "2026-12-07", "confidence": "weird", "operator": "Operator Ltd",
        "officialMaps": [
            {"url": "https://example.test/map", "title": "Terminal map", "format": "pdf"},
            {"url": "http://insecure.test/map", "format": "pdf"},
            {"url": "https://example.test/x", "format": "hologram"},
        ],
        "termsOfUse": {"url": "https://example.test/terms", "quote": "All rights reserved.", "reuse": "forbidden"},
        "openData": [{"url": "https://data.example.test/set", "title": "Buildings", "licence": "CC BY 4.0", "format": "GeoJSON"}],
        "wikimediaCommons": [{"url": "https://commons.wikimedia.org/wiki/File:X.svg", "title": "X", "licence": "CC BY-SA 4.0"}],
        "osmNotes": None, "partnerContactPage": None,
    }
    summary = sources_summary(entry)
    assert summary is not None
    assert summary["confidence"] is None and summary["operator"] == "Operator Ltd"
    assert [item["url"] for item in summary["officialMaps"]] == ["https://example.test/map", "https://example.test/x"]
    assert summary["officialMaps"][1]["format"] == "other"
    assert summary["terms"] == {"url": "https://example.test/terms", "quote": "All rights reserved.", "reuse": "forbidden"}
    assert summary["openData"][0]["licence"] == "CC BY 4.0" and summary["commons"][0]["licence"] == "CC BY-SA 4.0"
    assert summary["osmNote"] is None and summary["partnerContactPage"] is None
    assert sources_summary(None) is None and sources_summary({}) is None
