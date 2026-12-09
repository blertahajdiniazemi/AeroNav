# AeroNav API contract (v1)

Base path: `/api/v1`. All responses are JSON. Errors use a structured envelope:

```json
{ "error": { "code": "route_not_found", "message": "No valid route available.", "details": {} } }
```

Error `code` values map 1:1 to keys under `errors.*` in `/locales/*.json`
(`mapUnavailable`, `gateNotFound`, `noRoute`, `invalidGeometry`, `unauthorized`, `notFound`,
`securityUnknown`, `packageExpired`, `flightUnavailable`, `boardingPassUnreadable`, `generic`). The frontend
translates by code; `message` is an English fallback only. The backend also emits a few codes that have no
dedicated locale key and must fall back to `errors.generic` (or be handled by the admin UI): `invalidRequest`
(422, body/query validation; `details.errors[]`), `forbidden` (403), `conflict` (409), `licenceBlocked` (409),
`validationFailed` (409, `details.errors[]` = validation rules), `rateLimited` (429), `methodNotAllowed` (405).
Every response carries `X-Request-ID`.

Authentication: `Authorization: Bearer <JWT>` (HS256). Public endpoints need no token.
Rate limiting: per-IP token bucket (default 120 requests/minute, `POST /navigation/*` 60/minute);
`429` with `Retry-After`.

Shared types are defined in `frontend/src/lib/map-package/types.ts` (TypeScript) and
`backend/app/schemas/map_package.py` (Pydantic). JSON field names are camelCase everywhere.

## Public: airports

| Method | Path | Description |
|---|---|---|
| GET | `/airports` | List airport registry records (`AirportRecord[]`), optional `?country=XK&status=fully_mapped_verified` |

`AirportRecord.sources` holds the `SourceRef[]` of the *published* map package (absent for registry-only airports). The research references of a registry record (Wikipedia, Wikidata, regulators …) are exposed under `verification.references` because they are not map data sources.
| GET | `/airports/search?q=prishtina&locale=sq&limit=20` | Multilingual search over name, local name, city, country, IATA/ICAO and aliases (`data/airports/search-aliases.json`). Returns `AirportRecord[]` ranked. |
| GET | `/airports/{iata}` | One record (also accepts alternate IATA codes, case-insensitive). 404 `notFound`. |
| GET | `/airports/{iata}/coverage` | `{ iata, mappingStatus, navigationAvailable, mapVersion, lastVerifiedAt, licensing, counts: { terminals, floors, gates, facilities, nodes, edges }, fictional }` |
| GET | `/airports/{iata}/terminals` | `Terminal[]` from the published package (empty if none) |
| GET | `/airports/{iata}/floors` | `Floor[]` |
| GET | `/airports/{iata}/gates?terminal=A&floor=L1` | `Gate[]` |
| GET | `/airports/{iata}/facilities?category=toilets&zone=airside&floor=L1` | `Facility[]` |
| GET | `/airports/{iata}/map` | The published `MapPackage`. 404 `mapUnavailable` when nothing is published. ETag / `Cache-Control: public, max-age=300`. |
| GET | `/maps/download?iata=DMO` | Same package as an attachment (`Content-Disposition`), plus `X-AeroNav-Map-Version`. |

## Public: navigation

`POST /navigation/route`
```json
{
  "iata": "DMO",
  "from": { "nodeId": "n_gate_A12" },            // or { "gateCode": "A12" } or { "facilityId": "fac_A_L1_info" }
  "to":   { "gateCode": "B24" },
  "options": {
    "profile": "fastest",                          // "fastest" | "shortest"
    "wheelchair": false,                           // accessible route: only accessible edges & nodes
    "avoidStairs": false,
    "avoidEscalators": false,
    "elevatorsOnly": false,
    "walkingSpeedMps": 1.25
  },
  "locale": "sq"                                   // optional: also render instruction text
}
```
Response `200`:
```json
{
  "route": {
    "nodeIds": ["..."], "edgeIds": ["..."],
    "distanceM": 812.4, "durationS": 690,
    "floorIds": ["L1", "L2"], "floorChanges": 1,
    "zones": ["airside", "airside_international"],
    "checkpoints": [{ "id": "cp_skybridge_passport", "type": "passport", "name": {"en": "..."} }],
    "oneWay": true,
    "geometry": { "type": "LineString", "coordinates": [[lon, lat], ...] },
    "instructions": [ { "type": "straight", "distanceM": 120, "floorId": "L1", "nodeId": "...", "target": {...}, "landmark": {...}, "side": "left", "text": "Vazhdoni drejt për 120 metra" } ]
  },
  "start": { "kind": "manual", "nodeId": "..." },
  "engine": "aeronav-python/1", "mapVersion": "1.0.0"
}
```
`404 noRoute` when no path exists (never an invented route). `404 gateNotFound` for unknown gate codes; unknown `facilityId` / `nodeId` → `404 notFound`; an airport without a published package → `404 mapUnavailable`. Successful route computations record one anonymous aggregate `analytics_events` row (profile, floor changes, 100 m distance bucket; no identifiers or positions).
`POST /navigation/accessible-route` is sugar for `wheelchair: true`.

Instruction `type` values: `depart, straight, turn_left, turn_right, slight_left, slight_right,
sharp_left, sharp_right, u_turn, elevator_up, elevator_down, escalator_up, escalator_down, stairs_up,
stairs_down, security, passport, customs, moving_walkway, skybridge, enter, exit, arrive`.
`side` for `arrive`: `left | right | ahead`. The TypeScript engine produces identical structures.

## Public: flights and boarding passes (Phase 4 scaffolding, functional with the simulated provider)

| Method | Path | Description |
|---|---|---|
| GET | `/flights/search?flightNumber=AN123&date=2026-12-07` | `FlightInfo[]` with `provider`, `dataMode: "live" \| "simulated"`, `lastUpdated`. Without `flightNumber` the simulated provider returns a deterministic departure board for the date. |
| GET | `/flights/{flightNumber}?date=` | Single `FlightInfo` |
| POST | `/boarding-pass/parse` | `{ "barcode": "M1DOE/JOHN ...", "year"?: 2026 }` → parsed IATA BCBP fields: `format, legs, airline, flightNumber (as printed, e.g. "0834"), flightDesignator ("AC834"), from, to, julianDay, date, compartment, seat, sequence, passengerStatus`. Passenger name and PNR are **not** returned or stored. Unreadable barcodes → `422 boardingPassUnreadable`. |

`FlightInfo`: `{ flightNumber, airline, from, to, scheduledDeparture, estimatedDeparture, actualDeparture, scheduledArrival, terminal, gate, previousGate, status, boardingTime, provider, dataMode, lastUpdated }`.

## Public: community

`POST /community/report` `{ iata, type, description, targetType: "gate"|"facility"|"route"|"other", targetId?, locale }` → `201 { id, status: "queued" }`.
Rate limited (10/hour/IP). Never changes published data.

## Auth

| Method | Path | Description |
|---|---|---|
| POST | `/auth/login` | `{ email, password }` → `{ accessToken, tokenType: "bearer", expiresIn, user: { id, email, role } }` |
| POST | `/auth/register` | Optional passenger account `{ email, password, preferredLocale }` |
| GET | `/auth/me` | Current user |
| DELETE | `/auth/me` | Delete account and all associated data |
| PUT | `/auth/me/password` | `{ currentPassword, newPassword }` → 204; the current password is always required (invited staff replace their one-time temporary password here); audit `auth.password_change` |
| GET/PUT | `/auth/me/preferences` | `{ preferredLocale, walkingSpeedMps, accessibility: {...}, notifications: {...}, favoriteAirports: [] }` |

Roles: `super_admin, gis_admin, data_reviewer, airport_partner, commercial_partner, passenger`.

## Admin (JWT with a privileged role; every write is audit-logged)

| Method | Path | Role | Description |
|---|---|---|---|
| GET/POST | `/admin/airports` | gis_admin+ | List / create airport records |
| GET/PUT/DELETE | `/admin/airports/{id}` | gis_admin+ | Edit / delete |
| GET/POST | `/admin/airports/{id}/terminals`, `/floors`, `/gates`, `/facilities` | gis_admin+ | Draft map content (operate on the airport's current **draft** version) |
| PUT/DELETE | `/admin/airports/{id}/terminals/{tid}` etc. | gis_admin+ | |
| GET | `/admin/airports/{id}/draft` | gis_admin+ | The full draft `MapPackage` |
| PUT | `/admin/airports/{id}/draft` | gis_admin+ | Replace the draft package (map editor save). Server validates schema. |
| GET/POST | `/admin/sources` | data_reviewer+ | Data sources & licences registry (`SourceRef` + `approvalStatus: pending/approved/rejected`, `completeness`, `accuracy`) |
| PUT | `/admin/sources/{id}` | data_reviewer+ | `{id}` is the uuid or the `ref`; `approvalStatus: "approved"` records `approvedBy/approvedAt`. `GET /admin/sources/licenses` lists the licence catalogue (`CC0-1.0`, `ODbL-1.0`, `CC-BY-4.0`, `CC-BY-SA-4.0`, `first-party`, `proprietary-restricted`). |
| POST | `/admin/maps/import` | gis_admin+ | multipart: `file` (a GeoJSON `FeatureCollection` or an IMDF 1.0.0 ZIP archive, ≤ 25 MiB), `airportId`, `sourceId` (uuid or ref), `format: "auto"\|"geojson"\|"imdf"` (default `auto`: a ZIP upload is read as IMDF), `dryRun` (default `false`), `floorProperty` (default `floorId`), `kindProperty` (default `kind`; both are fixed for IMDF), `mode: "merge"\|"replace"`, optional `terminalId`. Requires an **approved** source (else `409 licenceBlocked`); a dry run is allowed before approval. A GeoJSON collection may carry `floors` and `zones` members (see `docs/adding-an-airport.md`, section 3); IMDF archives are converted first (see `docs/imdf-import.md`). Returns `{ importId, format, featuresImported, featuresSkipped, zonesImported, warnings[], floorsCreated[], draftVersionId, candidateCounts{}, imdf }` (`imdf` is the conversion summary: manifest, venue, floors, featureCounts, featuresByKind, zones, candidates, skipped, review[]; `null` for GeoJSON) and, for IMDF, `candidates` (GeoJSON). It adds the source to the draft's `version.sources` and records a `data_imports` row. `replace` removes all existing features first. With `dryRun=true` nothing is written: the import runs against a copy of the draft and returns `{ dryRun: true, format, fileName, featuresImported, featuresSkipped, zonesImported, floorsCreated[], warnings[], candidateCounts{}, imdf, sourceApproved }`. Errors: `422 invalidRequest` for an unreadable archive, an unknown `format` or an upload over 25 MiB; `422 invalidGeometry` when nothing can be imported. |
| GET | `/admin/maps/imports?airportId=&limit=` | gis_admin+ | Import history, newest first: `{ importId, airportId, sourceId, sourceRef, fileName, format, mode, status, featuresImported, featuresSkipped, zonesImported, floorsCreated[], candidateCounts{}, imdf, warnings[], draftVersionId, createdAt }` (`format`: `geojson` or `imdf`) |
| GET | `/admin/maps/imports/{importId}/candidates` | gis_admin+ | The candidates stored with an IMDF import (GeoJSON `FeatureCollection`, empty for GeoJSON imports; `404` for an unknown import). The map editor loads them with `?candidates={importId}`. |
| POST | `/admin/maps/generate-graph` | gis_admin+ | `{ airportId, floorIds?, candidates?, replaceGenerated=true, sourceRef?, maxEdgeM=25, minSpurM=3 }` → derives the routing graph from the draft's corridor polygons (see `docs/adding-an-airport.md`, 5a); `candidates` is the converter's GeoJSON `FeatureCollection` (≤ 20 000 features). Returns `{ draftVersionId, report: { nodesCreated, edgesCreated, nodesRemoved, edgesRemoved, checkpointsCreated, gatesCreated, facilitiesCreated, floors{}, attached{}, unattached[], zoneChangesForReview[], bridgedGaps[], warnings[] }, draft }`. `422 invalidGeometry` when no floor has walkable geometry. Audit action `map.generate_graph`. |
| POST | `/admin/maps/validate` | gis_admin+ | `{ airportId }` → `{ passed, errors: [{rule, message, refs[]}], warnings: [...], readinessScore: { total, breakdown }, licenceBlocked, unapprovedSources[], versionId }` (404 when the airport has no draft) |
| POST | `/admin/maps/publish` | gis_admin+ | `{ airportId, version, changelog }` → publishes the draft as a new immutable `map_versions` row (the previously published version becomes `archived`; a new draft is created lazily from the published package on the next edit). Refuses with `409 licenceBlocked` if any source is unapproved, `409 validationFailed` if a rule fails, `409 conflict` if the version string exists. |
| POST | `/admin/maps/rollback` | super_admin | `{ airportId, versionId }` → that version becomes published again; the replaced one is marked `rolled_back` |
| GET | `/admin/maps/versions?airportId=` | gis_admin+ | version history (`GET /admin/maps/versions/{id}` adds `validationReport` and the full `package`) |
| GET | `/admin/research` | data_reviewer+ | Mapping research rows (one per registry airport) with unknowns as `null`; `osmSurvey` carries the counts of the OpenStreetMap coverage survey (`{ fetchedAt, radiusM, features, levels[], gatesWithCode, candidates, suggestedCoverage }`) or `null` when the airport was not surveyed; `mapSources` carries the published-map catalogue entry (`{ checkedAt, confidence, operator, officialMaps[], terms, provider, openData[], commons[], osmNote, partnerContactPage }`) or `null` |
| PUT | `/admin/research/{airportId}` | data_reviewer+ | Update research assessment fields |
| GET | `/admin/community/reports?status=&airportId=` | data_reviewer+ | Moderation queue; each report carries `airportId`, `iata` and its `reviews[]` (`decision`, `notes`, `createdAt`) |
| PUT | `/admin/community/reports/{id}` | data_reviewer+ | `{ status: approved\|rejected\|needs_info\|in_review, notes? }` |
| GET | `/admin/analytics/summary` | super_admin | aggregate counters; `dataMode: "demo"` until real events exist |
| GET | `/admin/audit?action=&targetType=&limit=` | super_admin | audit log: `{ id, userId, userEmail, action, targetType, targetId, details{}, requestId, createdAt }` |
| GET/POST | `/admin/users` | super_admin | `POST { email, role, preferredLocale? }` creates the account and returns it with a one-time `temporaryPassword` (the platform sends no e-mail; `409 conflict` if the e-mail exists) |
| PUT | `/admin/users/{id}/role` | super_admin | a super_admin cannot change their own role (`409 conflict`) |
| GET/POST | `/admin/partners/airport`, `/admin/partners/commercial` | super_admin | partner registry; sponsorship never influences routing |
| GET | `/health` | public | `{ status, version, database, flightProvider, locales, time }` |

## Mapping readiness score (server-side)

| Component | Points |
|---|---|
| Licence clarity (all sources approved) | 20 |
| Floor geometry available for every floor | 20 |
| Gate coverage (gates with routing nodes) | 15 |
| Routing connectivity (all gates reachable) | 20 |
| Facility coverage (≥ 1 facility per 2 gates, capped) | 10 |
| Accessibility information (share of facilities with known wheelchair status) | 10 |
| Data freshness (verified within 12 months) | 5 |

An unresolved licence blocks publication regardless of the score.
