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
Polygons for everything except walls (LineString). Optional properties: `terminalId`, `zone`,
`name` / `name:en` / `name:sq` / `name:de`, `category`.

### OpenStreetMap indoor data

`backend/scripts/osm_indoor_import.py` converts an Overpass API answer (Simple Indoor Tagging) into
this format, so OSM extracts do not have to be prepared by hand:

```bash
# offline: convert an Overpass JSON file you downloaded yourself
python backend/scripts/osm_indoor_import.py --input overpass.json --out tia-indoor.geojson

# or fetch the bounding box around a registry airport (900 m by default) from overpass-api.de
python backend/scripts/osm_indoor_import.py --fetch --iata TIA --out tia-indoor.geojson
```

It maps `indoor=level` → `building`, `indoor=corridor|area` → `corridor`, `indoor=room` → `room`
(`room=security_check`, passport or customs rooms → `checkpoint_area`), `indoor=wall` / `barrier=wall`
→ `wall`, resolves `level=*` values such as `0;1` or `-1-2` to one feature per level (`floorId`
`L<level>`; half levels are skipped with a warning), keeps multipolygon holes and the `name`,
`name:en|sq|de`, `wheelchair` and facility `category` tags. Points are **not** placed automatically:
gates (`aeroway=gate` with `ref`), entrances and facility candidates (amenity/shop/room tags mapped to
the AeroNav facility categories) are written to a `*.candidates.geojson` sidecar for the GIS
administrator to place in the map editor. The output carries the ODbL attribution, the summary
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

## 5. Build the routing graph in the map editor

**Map editor** → airport. Work floor by floor:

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
- [ ] Airport operator informed / agreement in place where required
