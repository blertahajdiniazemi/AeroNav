# Map package format `aeronav.map-package/1`

A map package is the complete, versioned, self-contained description of one airport's indoor map.
The same JSON document is

* produced by the backend (`GET /api/v1/airports/{iata}/map`, `GET /api/v1/maps/download`),
* edited by the admin map editor (`PUT /api/v1/admin/airports/{id}/draft`),
* stored in IndexedDB for offline use,
* bundled statically in the embed build,
* consumed by both routing engines (TypeScript `frontend/src/lib/routing`, Python `backend/app/routing`).

Authoritative definitions: `frontend/src/lib/map-package/types.ts` (TypeScript) and
`backend/app/schemas/map_package.py` (Pydantic). The generated JSON Schema is
`docs/schema/map-package.schema.json` (`python backend/scripts/export_schema.py`). JSON field names
are camelCase. Coordinates are WGS84 `[longitude, latitude]` (EPSG:4326); distances are metres.

## Top level

```jsonc
{
  "schema": "aeronav.map-package/1",
  "airport": { /* AirportRecord */ },
  "version": { /* MapVersionInfo */ },
  "coordinateSystem": { "crs": "EPSG:4326", "note": "..." },
  "terminals": [ /* Terminal */ ],
  "floors": [ /* Floor */ ],
  "zones": [ /* SecurityZone */ ],
  "features": { "type": "FeatureCollection", "features": [ /* MapFeature */ ] },
  "gates": [ /* Gate */ ],
  "facilities": [ /* Facility */ ],
  "checkpoints": [ /* Checkpoint */ ],
  "nodes": [ /* NavNode */ ],
  "edges": [ /* NavEdge */ ],
  "routingDefaults": { "walkingSpeedMps": 1.25, "checkpointPenaltyM": 300, "movingWalkwayFactor": 1.6, "floorChangeNominalM": 4.0 }
}
```

### `airport` – `AirportRecord`

Registry record: `id`, `iata`, `alternateIata[]`, `icao`, `name`, `localName`, `city`, `country`,
`countryCode`, `coordinates`, `timezone`, `website`, `terminals[]` (display names),
`mappingStatus` (`fully_mapped_verified` · `partially_mapped` · `basic_information` ·
`mapping_in_progress` · `navigation_unavailable`), `navigationAvailable`, **`fictional`**,
`operatingStatus` (`operational` · `limited` · `closed` · `unverified` · `fictional`), `size`,
`mapVersion`, `lastVerifiedAt`, `licensing { status, summary }`, `notice` (LocalizedText shown to
passengers, e.g. the fictional disclaimer), `sources[]`.

### `version` – `MapVersionInfo`

`id`, `version` (semantic version string), `status` (`draft` · `published` · `rolled_back` · `archived`),
`publishedAt`, `changelog`, `attribution[]` (strings displayed in the app), `sources[]` (`SourceRef`).

`SourceRef`: `id`, `name`, `url`, `license` (SPDX-like identifier or `first-party`), `commercialUse`,
`redistribution`, `modification`, `attributionRequired`, `attributionText`, `acquiredAt`,
`verifiedAt`, `coverage`, `notes`. **Every source referenced here must be approved in the sources &
licences registry before the version can be published.**

### `terminals[]`

`id`, `code`, `name` (LocalizedText), `description`, `floorIds[]`, `bounds` = `[[west, south], [east, north]]`
(`null` while unknown, for example for a terminal created before any geometry exists; the app then
fits the map to the package's features and nodes).

### `floors[]`

`id` (e.g. `L0`), `level` (integer, 0 = ground), `code`, `shortLabel`, `name` (LocalizedText),
`ordinal` (display order). Floors are shared across terminals; a terminal lists the floors it has.

### `zones[]` – `SecurityZone`

`id`, `floorId`, `terminalId`, `zone` (`landside` · `airside` · `airside_international` · `arrivals`
· `arrivals_international` · `restricted` · `unknown`), `name`, `geometry` (Polygon/MultiPolygon).
Zones define where a passenger may be without passing a checkpoint. Nodes carry the zone they lie
in; edges that connect two different zones are `zoneTransition` edges and require a checkpoint.

### `features` – drawable geometry

GeoJSON features with properties `kind` (`building` · `exterior` · `restricted` · `corridor` ·
`checkpoint_area` · `room` · `wall` · `void`), `floorId`, optional `terminalId`, `zone`, `name`,
`category`, `facilityId`. Polygons for everything except `wall`, which is a LineString. Walls and
`restricted` polygons are used by validation: an edge that crosses a wall or enters a restricted area
is an error.

### `gates[]`

`id`, `code` (unique per airport), `terminalId`, `floorId`, `zone`, `coordinates`, **`nodeId`**
(routing node the gate is reached through), `status` (`open` · `closed` · `unknown`).

### `facilities[]`

`id`, `category` (restaurant, cafe, fast_food, duty_free, fashion, electronics, shop, pharmacy,
toilets, baby_care, family, prayer_room, smoking_area, lounge, charging, atm, currency_exchange,
medical, information, taxi, train, bus, car_rental, parking, check_in, self_check_in, baggage_claim,
baggage_services), `name`, `description`, `terminalId`, `floorId`, `zone`, `coordinates`,
**`nodeId`**, `openingHours { text }`, `contact`, `website`, `accessibility { wheelchair: yes|no|unknown }`,
`source` (source id), `verifiedAt`, `sponsored` (display only; never affects routing).

### `checkpoints[]`

`id`, `type` (`security` · `passport` · `customs`), `name`, `floorId`, `terminalId`, `fromZone`,
`toZone`, `coordinates`, `edgeIds[]` (the one-way edges that pass through it).

### `nodes[]` – `NavNode`

`id`, `floorId`, `terminalId`, `zone`, `coordinates`, `type` (`corridor` · `junction` · `gate` ·
`facility` · `elevator` · `escalator` · `stairs` · `checkpoint` · `entrance` · `landmark`),
`accessible` (false = not usable in step-free mode), `name` (used in instructions, may be null),
`refId` (gate or facility id when the node represents one).

### `edges[]` – `NavEdge`

`id`, `from`, `to`, `type` (`corridor` · `door` · `elevator` · `escalator` · `stairs` ·
`moving_walkway` · `skybridge` · `shuttle` · `security_checkpoint` · `passport_control` · `customs`),
`distanceM`, `durationS` (fixed time for vertical connectors, null = derive from distance),
`direction` (`both` · `oneway`, from → to), `accessible`, `status` (`open` · `closed`),
`floorIds[]` (both floors for vertical edges), `checkpointId`, `zoneTransition`.

## Invariants (checked by `validatePackage` in both engines)

| Rule | Meaning |
|---|---|
| `gate_without_node` | every gate's `nodeId` exists |
| `disconnected_nodes` | every node is connected to the graph |
| `unreachable_gate` | every open gate is reachable from an entrance through open edges |
| `missing_floor_connection` | every floor pair in use is linked by a vertical edge |
| `inaccessible_elevator` | elevator edges flagged inaccessible (warning) |
| `wrong_floor` | an edge's endpoints do not match its `floorIds` |
| `edge_crosses_wall` | an edge intersects a `wall` feature on the same floor |
| `edge_crosses_prohibited` | an edge enters a `restricted` feature |
| `zone_transition_without_checkpoint` | an edge connects two zones without `checkpointId` |
| `invalid_polygon` / `overlapping_geometry` | zone and feature geometry sanity |
| `duplicate_gates` | gate codes unique per airport |
| `missing_source` / `missing_license` / `unverified_dataset` | provenance of `version.sources` |

Errors block publication; warnings do not. The **mapping readiness score** (0–100) adds up licence
clarity 20, floor geometry 20, gate coverage 15, routing connectivity 20, facility coverage 10,
accessibility information 10 and data freshness 5. It measures completeness of the data set, not the
verified accuracy of navigation.

## Minimal example

```json
{
  "schema": "aeronav.map-package/1",
  "airport": { "id": "x", "iata": "XXX", "alternateIata": [], "icao": null, "name": "Example", "localName": null,
               "city": "Example", "country": "Example", "countryCode": "XX", "coordinates": [0, 0], "timezone": "UTC",
               "website": null, "terminals": ["Terminal 1"], "mappingStatus": "mapping_in_progress",
               "navigationAvailable": false, "fictional": true, "operatingStatus": "fictional", "mapVersion": null,
               "lastVerifiedAt": null },
  "version": { "id": "x-draft", "version": "0.1.0", "status": "draft", "publishedAt": null, "attribution": [],
               "sources": [{ "id": "src_own", "name": "Own survey", "url": null, "license": "first-party",
                             "commercialUse": true, "redistribution": true, "modification": true,
                             "attributionRequired": false, "acquiredAt": "2026-01-01", "verifiedAt": "2026-01-01" }] },
  "terminals": [{ "id": "T1", "code": "T1", "name": { "en": "Terminal 1" }, "floorIds": ["L0"], "bounds": [[0, 0], [0.001, 0.001]] }],
  "floors": [{ "id": "L0", "level": 0, "code": "L0", "shortLabel": "0", "name": { "en": "Ground floor" }, "ordinal": 0 }],
  "zones": [{ "id": "z1", "floorId": "L0", "terminalId": "T1", "zone": "landside", "name": { "en": "Hall" },
              "geometry": { "type": "Polygon", "coordinates": [[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]]] } }],
  "features": { "type": "FeatureCollection", "features": [] },
  "gates": [],
  "facilities": [],
  "checkpoints": [],
  "nodes": [
    { "id": "n1", "floorId": "L0", "terminalId": "T1", "zone": "landside", "coordinates": [0.0001, 0.0005], "type": "entrance", "accessible": true, "name": { "en": "Main entrance" }, "refId": null },
    { "id": "n2", "floorId": "L0", "terminalId": "T1", "zone": "landside", "coordinates": [0.0009, 0.0005], "type": "junction", "accessible": true, "name": null, "refId": null }
  ],
  "edges": [
    { "id": "e1", "from": "n1", "to": "n2", "type": "corridor", "distanceM": 89, "durationS": null, "direction": "both",
      "accessible": true, "status": "open", "floorIds": ["L0"], "checkpointId": null, "zoneTransition": false }
  ]
}
```

The fictional demonstration package `data/demo/aeronav-demo.map-package.json` (generated by
`data/demo/build_demo_airport.py`) is a complete reference: 2 terminals, 3 floors, 15 zones,
147 features, 32 gates, 77 facilities, 7 checkpoints, 256 nodes, 273 edges.
