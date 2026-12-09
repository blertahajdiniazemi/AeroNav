# Roadmap

The product specification defines six phases. This repository delivers **Phase 1**; the later
phases are listed with what Phase 1 already prepares for them. Dates are not given: each phase is
gated by verified data and partnerships, not by calendar.

## Phase 1 – Functional MVP (delivered)

Landing page · three-language UI with parity tests · airport registry and multilingual search ·
fictional demonstration airport (2 terminals, 3 floors, 32 gates, 77 facilities) · multi-floor
MapLibre map · manual starting position · graph-based A* routing with security / passport /
customs awareness · accessible routing · translated turn-by-turn instructions · offline map
packages · admin dashboard with map editor, GeoJSON import, licensing registry, validation,
readiness score, versioning and rollback · FastAPI + PostGIS backend · Docker · CI · documentation.

## Phase 2 – First verified real airport

* Agreement with one airport operator (candidates in the research dashboard: TIA, PRN, SKP).
* Import of licensed floor plans, on-site survey of the routing graph, native-speaker review of names.
* Publication through the existing validation and licensing workflow; status `fully_mapped_verified`.
* Already prepared: registry records with verified basic data, research dashboard, import pipeline,
  OpenStreetMap indoor converter (`backend/scripts/osm_indoor_import.py`, ODbL attribution and source
  registration built in), coverage survey script (`survey_osm_indoor.py`, result shown in the research
  dashboard), candidates import in the editor, routing graph generator from corridor polygons
  (`POST /admin/maps/generate-graph`, rebuilds the demo airport's graph with zero validation errors),
  editor, licence gating, `partially_mapped` status for staged roll-out, staff accounts with invitation
  and password change, automated WCAG 2.1 A/AA checks in the e2e suite.
* Done: desk research of the maps all 33 registry airports publish online (`docs/mapping-research.md`,
  `data/airports/map-sources.json`, shown in the research dashboard); a reference-image overlay in
  the map editor for tracing operator plans with recorded permission.
* Still open: running the coverage survey against Overpass and committing the result; the first import
  of a real airport's OpenStreetMap extract as an unpublished draft; finishing the low-confidence
  catalogue entries by hand (sites that block automated readers); sending partnership requests to the
  operators of the home market (TIA, PRN, SKP; letters in `docs/data-request-kit/`); on-site
  verification.

## Phase 3 – Regional airport expansion

* Further airports in Albania, Kosovo, North Macedonia and the DACH region.
* Tooling: QA dashboards, community reporting with moderation (queue exists).
* Done: IMDF 1.0.0 import (archive upload with a dry run, server-side conversion to floors, map
  shapes, landside/airside zones and editor candidates, review items for what IMDF cannot express;
  `docs/imdf-import.md`), semi-automatic graph generation from corridors, an operator data request
  kit in three languages (`docs/data-request-kit/`).
* Format evaluation (`docs/imdf-import.md`): a DXF/DWG converter with a layer-mapping step is the
  next candidate, to be built against a plan an operator shares under licence; IFC when a BIM model
  is offered; CityGML and IndoorGML are not planned.
* Positioning stays infrastructure-independent (manual start) unless an operator provides
  verified infrastructure.

## Phase 4 – Flight intelligence

* Real flight-data provider (see `docs/flight-data-providers.md`), live gate and boarding updates,
  "when to leave" estimates with safety buffers, push notifications for followed flights.
* Boarding-pass camera scanner on top of the existing BCBP parser (names and PNR still never stored).
* Already prepared: provider interface, simulated provider with labelling, manual flight entry,
  notification preferences.

## Phase 5 – Advanced indoor positioning

Positioning roadmap from the specification:

1. *Infrastructure-independent navigation* (Phase 1): manual start, no simulated progress.
2. *Smartphone sensor integration*: pedestrian dead reckoning (step counter, compass, barometer for
   floor changes) anchored to the manual start, always showing an accuracy estimate and never a
   fake precise dot.
3. *Airport infrastructure integration*: BLE beacons, Wi-Fi RTT or UWB where an operator installs
   and verifies them, with per-airport capability flags in the map package.

## Phase 6 – Global commercial platform

* White-label apps and SDK, navigation API for airlines and travel platforms, partner portal
  (registry exists), sponsored listings that never influence routing (flag exists), SLAs, multi-region
  deployment, additional languages beyond sq/en/de.

## Cross-cutting backlog

* Optional passenger accounts with synchronisation (endpoints exist; UI minimal).
* Accessibility audit with assistive-technology users; voice guidance quality per language.
* Performance budget for low-end Android devices; map package streaming for large hubs.
* Security hardening: refresh tokens, 2FA for admins, secrets management, penetration test.
* Observability: metrics, tracing, alerting.
