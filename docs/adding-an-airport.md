# Adding an airport

AeroNav publishes indoor navigation for an airport only after four things exist: a registry record,
**approved data sources**, a map package that passes validation, and a published version. Until
then the airport appears with `basic_information` (or the status you choose) and passengers see
exactly that.

Never model a real airport from proprietary indoor maps (Google Maps, Apple Maps, …) or from floor
plans whose licence you cannot name. Never publish a fictional layout under a real airport's name.

## 1. Registry record

Either add the airport in the admin dashboard (**Airports → New airport**) or, for the seed data,
to `data/airports/airports.json` (schema `aeronav.airport-registry/1`). Required: IATA, name, city,
country, country code, coordinates, time zone; recommended: ICAO, local name, website, terminal
names, operating status, size, verified sources (see `data/airports/SOURCES.md` for the method
used for the 33 seeded airports). Add search aliases (local spellings, former names) to
`data/airports/search-aliases.json`.

Keep `mappingStatus` at `basic_information` or `mapping_in_progress`; it changes automatically
when a version is published.

## 2. Register the data sources

In **Sources & licences** create one entry per data set you intend to use: name, URL, licence
identifier, what the licence allows (commercial use, redistribution, modification), attribution
text, acquisition and verification dates, coverage notes. A reviewer approves or rejects the entry.
Imports are refused while the source is not approved, and publication is blocked while any source
referenced by the draft is unapproved. See [mapping-data-and-licensing.md](mapping-data-and-licensing.md).

## 3. Obtain and prepare geometry

Acceptable inputs:

* floor plans or CAD/BIM exports provided and licensed by the airport operator,
* OpenStreetMap indoor data (Simple Indoor Tagging: `indoor=*`, `level=*`, `door`, `wall`), under ODbL with attribution,
* open government data,
* your own survey.

Convert to GeoJSON (WGS84). One `FeatureCollection` per import; features need a floor property
(`floorId`, `floor`, `level`, `level_ref`, `floor_id` or `storey`) and a kind property (`kind`,
`type`, `category`, `indoor` or `feature_type`) whose value maps to a map-package feature kind:
`building`, `exterior`, `restricted`, `corridor`, `checkpoint_area`, `room`, `wall`, `void`.
Polygons for everything except walls (LineString; wall polygons are imported as lines along their
outlines). Optional properties: `terminalId`, `zone`, `name` / `name:en` / `name:sq` / `name:de`,
`category`.

The collection may also carry two top-level members (the IMDF converter writes them):

* `floors`: `[{ id, level, ordinal?, code?, shortLabel?, name? }]`. Each declared floor is matched to
  the draft's floor on the same level. A missing floor is created with the declared id, code, label
  and name, and joins the import's terminal.
* `zones`: `[{ floorId, zone, geometry, name?, terminalId? }]`. Security zone polygons (`landside`,
  `airside`, `airside_international`, `arrivals`, `arrivals_international`, `restricted`). They are
  added to the draft's zones; `replace` mode replaces the existing zones when the file carries any.

### IMDF archives

Operators and indoor-map providers can export IMDF (Indoor Mapping Data Format 1.0.0, a ZIP of GeoJSON
files). The admin dashboard and `POST /admin/maps/import` accept the archive directly and convert it on
the server; `backend/scripts/imdf_import.py` converts it on the command line. The conversion brings
floors, map shapes, landside/airside zones and candidates (gates, facilities, entrances, doors, lifts,
escalators, stairs), and lists what a reviewer must decide (international zones, customs, gate status).
See [imdf-import.md](imdf-import.md). IMDF carries no licence: register the supplier with the terms it
granted in writing before importing.

### OpenStreetMap indoor data

`backend/scripts/osm_indoor_import.py` converts an Overpass API answer (Simple Indoor Tagging) into
this format, so OSM extracts do not have to be prepared by hand:

```bash
# offline: convert an Overpass JSON file you downloaded yourself
python backend/scripts/osm_indoor_import.py --input overpass.json --out tia-indoor.geojson

# or fetch the bounding box around a registry airport (900 m by default) from overpass-api.de
python backend/scripts/osm_indoor_import.py --fetch --iata TIA --out tia-indoor.geojson
```

A coverage survey of all registry airports (counts only, no geometry) is written by
`backend/scripts/survey_osm_indoor.py` to `data/airports/osm-indoor-coverage.json`; the seed and the
research dashboard read it as a *suggestion* for the field "OSM indoor coverage" (a reviewer's own
value is never overwritten). The committed file is empty until the survey has been run from a machine
that can reach `overpass-api.de` (one query per airport, 5 s apart).

The research dashboard also shows, per airport, the maps the operator publishes online, its terms
of use, open datasets and a contact page (`data/airports/map-sources.json`, see
`docs/mapping-research.md`). Use them to verify gate codes and level names and to prepare a
partnership request; do not import or trace them without the operator's written permission.

It maps `indoor=level` → `building`, `indoor=corridor|area` → `corridor`, `indoor=room` → `room`
(`room=security_check`, passport or customs rooms → `checkpoint_area`), `indoor=wall` / `barrier=wall`
→ `wall`, resolves `level=*` values such as `0;1` or `-1-2` to one feature per level (`floorId`
`L<level>`; half levels are skipped with a warning), keeps multipolygon holes and the `name`,
`name:en|sq|de`, `wheelchair` and facility `category` tags. Points are **not** placed automatically:
gates (`aeroway=gate` with `ref`), entrances and facility candidates (amenity/shop/room tags mapped to
the AeroNav facility categories) and vertical connectors (`highway=elevator`, `highway=steps`,
`conveying=*` escalators with their `level` list) are written to a `*.candidates.geojson` sidecar that
the map editor loads (section 5). The output carries the ODbL attribution, the summary
suggests a value for the research field "OSM indoor coverage", and the script prints the source
registration (`OpenStreetMap contributors`, `ODbL-1.0`, attribution required) that a data reviewer
must approve before the import is allowed. Fetched raw answers are kept next to the output for
provenance. Never mix OSM-derived geometry with proprietary floor plans without legal review:
ODbL share-alike applies to the derived database (see `mapping-data-and-licensing.md`).

## 4. Import

**Imports** → choose airport and approved source → upload the GeoJSON (for converter output pick
`floorId` and `kind`). The preview shows the detected properties; pick the floor and kind property and the mode (`merge` adds to the draft,
`replace` removes all existing features first). The result lists imported/skipped features and
warnings (invalid geometry is repaired with `make_valid` where possible; floors that do not exist
yet are created from the level number). Each import is recorded with its source so the licence
check can follow it.

An IMDF archive (`.zip`, backend mode only) has no property mapping. **Preview conversion** shows what the
import would do without saving anything; it is the one step allowed before the source is approved.
**Run import** stores the candidates with the import record, and **Open the editor with these
candidates** hands them to section 5a.

## 5. Build the routing graph in the map editor

### 5a. Semi-automatic: candidates and the graph generator

With corridor polygons (or at least building and room polygons) in the draft, most of the graph can
be derived. In the editor's **Candidates & graph generation** panel:

1. **Load the candidates file** (`*.candidates.geojson` from a converter, or the candidates an IMDF
   import handed over). *Place as nodes* creates
   gates (status `unknown`, never `open`), facilities (source = the draft's first source), entrances
   and lift/escalator/stairs nodes on every level they serve, with the vertical edges between the
   levels (escalators with a `direction` tag become one-way). Nothing is connected to corridors yet;
   candidates without a floor, gate code or known category are skipped and counted.
2. **Generate routing graph** (backend only) saves the draft and calls
   `POST /api/v1/admin/maps/generate-graph`. Per floor the server computes the centreline of the
   walkable area (corridor and checkpoint-area polygons, or the building footprint minus rooms),
   bridges gaps between separate corridor polygons through wall openings without ever crossing a wall,
   a room, a restricted area, the building outline (except at an entrance) or a zone boundary outside a
   checkpoint area, attaches gates, facilities, entrances, connectors and your hand-made nodes without
   crossing walls (rooms are entered through door gaps), assigns zones from the zone polygons and turns
   every zone change inside a checkpoint area into a one-way checkpoint edge with a checkpoint record
   named after the area. Deboarding flows (airside → arrivals) become one-way doors; any other zone
   change is listed for review. Generated elements carry `auto_`/`autoe_`/`autocp_` ids and are
   replaced on the next run; hand-made nodes and edges are kept and connected.
3. **Read the report**: bridged gaps (confirm on site), zone changes to review, unattached elements,
   warnings. Click an id to jump to it. Then validate (section 6).

The generator is a drafting aid, not a survey: walk the generated routes before publishing, and draw
checkpoint areas and zones first, otherwise security and passport control cannot be derived.

### 5b. By hand

**Map editor** → airport. Work floor by floor:

0. **Reference image (optional)** – the *Reference image* section places a floor plan or a
   schematic under the drawing tools (width in metres, rotation, opacity, nudges). The image stays
   in the browser: it is never uploaded, saved or published. It is shown only after you record its
   source and confirm that you may trace from it: an operator's plan with written permission, or a
   plan under an open licence. A published terminal schematic found on the internet is copyrighted
   and may only be traced with that permission (see `docs/mapping-research.md`). Register the plan
   as a source with its licence before publishing.
1. **Zones** – draw landside / airside / arrivals (and international variants) polygons per floor
   and terminal. Every node is assigned to the zone it lies in.
2. **Nodes** – place `entrance`, `junction`/`corridor` nodes along walkable paths, `elevator` /
   `escalator` / `stairs` nodes on both floors they connect, `checkpoint` nodes on both sides of
   security, passport control and customs, `landmark` nodes for instruction wording.
3. **Edges** – connect nodes (the *connect* tool, or *auto-connect to the previous node*). Set
   `type`, `direction` (`oneway` for checkpoints and escalators), `accessible` (false for stairs
   and steep ramps), `status: closed` for closed corridors. Vertical edges must list both floors.
   An edge that joins two zones must be a checkpoint edge with a `checkpointId`; the editor sets
   `zoneTransition` automatically when you pick a checkpoint.
4. **Gates and facilities** – select a node, *Make gate* (code, status) or *Make facility*
   (category, wheelchair access, names in en/sq/de). Each gate and facility references its node.
5. **Walls / restricted areas** – draw walls as lines and restricted areas as polygons so
   validation can reject edges that cross them.
6. **Test route** – choose two nodes and run the TypeScript engine on the draft to check the path,
   distance, duration and generated instructions in each language.
7. **Save draft**. Undo/redo: Ctrl/Cmd+Z / Ctrl/Cmd+Y; Escape cancels a drawing, Delete removes the selection.

Alternatively generate the package programmatically (see `data/demo/build_demo_airport.py`) and
upload it as the draft through `PUT /api/v1/admin/airports/{id}/draft`.

## 6. Validate

**Validation** → airport → *Run validation*. Errors (walls crossed, unreachable gates, zone
transitions without checkpoints, missing floor connections, duplicate gate codes, missing licence…)
must be fixed; warnings should be reviewed. The mapping readiness score (0–100) summarises licence
clarity, floor geometry, gate coverage, routing connectivity, facility coverage, accessibility
information and data freshness. A high score is not a certificate of accuracy: walk the routes on
site before publishing.

## 7. Publish

**Map versions** → version string (`1.0.0`) and changelog → *Publish*. The server re-validates,
checks that every source is approved, stores an immutable version, archives the previous one and
switches the airport to `fully_mapped_verified` / `navigationAvailable: true`. *Rollback* (super
admin) re-publishes an earlier version.

## 8. Translations

All names stored in the package are `LocalizedText`. Provide `en`, `sq` and `de`; brand names stay
identical in all three. UI strings are never part of the package; they live in `locales/*.json`.

## Checklist before go-live

- [ ] Registry record verified against operator website and at least one independent source
- [ ] Every data source approved, attribution text present where required
- [ ] Validation passes with no errors; warnings reviewed
- [ ] Routes tested on site: entrance → gates in every pier, inter-terminal transfer, arrivals → exit, accessible route to every gate
- [ ] Names and instructions reviewed by native speakers (sq, de)
- [ ] Airport operator informed / agreement in place where required (request letters:
      [data-request-kit](data-request-kit/README.md))
- [ ] Converter review items worked through (IMDF: international zones, customs, gate status,
      escalator directions, one-way passages)
