# AeroNav architecture (Phase 1)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  Passenger PWA / Admin dashboard  (Next.js 16 App Router, React 19, TS)      │
│  ─ shared screens, MapLibre renderer, TypeScript routing engine, zustand     │
│  ─ data provider: static (bundled demo data)  │  api (FastAPI backend)        │
│  ─ admin provider:  demo (in-memory)          │  api (JWT, RBAC)              │
└───────────────┬──────────────────────────────────────────┬───────────────────┘
                │ same React code, Vite build              │ HTTPS JSON (/api/v1)
┌───────────────▼───────────────┐              ┌───────────▼───────────────────┐
│ Standalone embed (frontend/   │              │ FastAPI backend (backend/)    │
│ embed): single static bundle, │              │ routers · services · routing  │
│ hash routing, offline-capable │              │ engine · validation · GIS     │
└───────────────────────────────┘              │ import · auth · audit · rate  │
                                               │ limit · flight providers      │
                                               └───────────┬───────────────────┘
                                                           │ SQLAlchemy 2 / psycopg 3
                                               ┌───────────▼───────────────────┐
                                               │ PostgreSQL 16 + PostGIS 3.4   │
                                               │ (34 tables, GiST indexes)     │
                                               │ Redis (optional rate limits)  │
                                               └───────────────────────────────┘
```

The contract between every part is the **map package** (`aeronav.map-package/1`, see
[map-package-format.md](map-package-format.md)): one JSON document per airport version that contains
terminals, floors, security zones, drawable geometry, gates, facilities, checkpoints and the routing
graph. The backend stores and publishes it, the frontend renders and routes on it, the admin editor
edits it, the offline store caches it, and both routing engines are tested against the same fixtures.

## Frontend

### Two shells, one application

`frontend/src` is framework-agnostic React. Two shells host it:

| Shell | Entry | Router | Data | Use |
|---|---|---|---|---|
| Next.js | `src/app/[locale]/**` | Next.js App Router + `next-intl` (`/en`, `/sq`, `/de` prefixes; proxy middleware for locale detection) | `static-provider` when `NEXT_PUBLIC_API_BASE_URL` is empty, otherwise `api-provider` | production PWA |
| Embed | `embed/main.tsx` (Vite) | in-memory stack router mirrored into `#view` hashes (`embed/router.tsx`) | bundled locales and demo package | static preview, sandboxed hosting, e2e tests |

Screens never import Next.js directly. They use the `AppRouter` abstraction
(`src/lib/navigation/router.tsx`, route builders in `routes.ts`), `useTranslations` from `use-intl`
(which `next-intl` re-exports), and the `DataProvider` / `AdminProvider` interfaces.

Route map (Next.js): `/{locale}` landing · `/{locale}/app` home · `/{locale}/app/airports/{iata}` ·
`/{locale}/app/map/{iata}?from=&to=` · `/{locale}/app/flights` · `/{locale}/app/favorites` ·
`/{locale}/app/settings` · `/{locale}/app/onboarding` · `/{locale}/help|privacy|terms` ·
`/{locale}/admin/*` · `/manifest.webmanifest`.

### Internationalisation

* Messages live in `/locales/{en,sq,de}.json`; the Next.js shell loads them through
  `src/i18n/request.ts`, the embed bundles all three.
* `src/i18n/messages.test.ts` fails when a key exists in one language but not another or when a value is empty.
* Localised data (terminal, facility, zone, checkpoint names) is stored as `LocalizedText`
  (`{ en, sq, de }`) inside the map package. Brand names are stored identically in all languages.
* Changing the language never interrupts navigation: the active route (start, destination, options,
  current step) lives in a client-side session store that does not depend on the locale, so the
  switch re-renders texts, instructions and units in place. This is covered by an e2e test.

### State and storage

| Store (`src/lib/state`) | Persistence | Content |
|---|---|---|
| `preferences` | `localStorage` (zustand persist) | locale, walking speed, accessibility, notification and privacy switches, onboarding flag |
| `favorites` | `localStorage` | saved airports, recently viewed |
| `session` | memory | current airport, start, destination, route, navigation step |
| `offline-store` (`src/lib/data`) | IndexedDB (`idb`) | downloaded map packages with version and size |

The service worker (`public/sw.js`) caches the application shell and static assets only; it never
caches API responses, so stale live data is never served silently.

### Map rendering

`src/components/map/style.ts` builds a complete MapLibre style **from the map package itself**:
building outlines, corridors, rooms, restricted areas, walls, zones, gates, facilities, checkpoints,
vertical connectors, the current route and (in the editor) the routing graph overlay. There is no
external basemap or tile server, so no third-party tile licence is involved and the map works
offline. Label glyphs are generated by `scripts/build_glyphs.py` into `frontend/assets/glyphs`;
`scripts/sync-vendor.mjs` copies them to `/public/fonts/glyphs` for the Next.js app together with the
MapLibre worker (`/vendor`). The embed build inlines the glyph ranges it needs (`embed/glyphs.ts`) and
serves them through a MapLibre custom protocol, so static hosts need not serve `.pbf` files. Floors are switched by filtering
features on `floorId`; terminals are shown through their bounds.

### Routing engine (TypeScript)

`src/lib/routing`:

* `graph.ts` – builds the directed graph from `nodes`/`edges`, drops `closed` edges, honours `oneway`.
* `astar.ts` – A* with a binary heap, haversine heuristic, costs in metres with penalties for
  checkpoints, floor changes and (optionally) stairs/escalators; accessible mode uses elevators only
  and refuses edges flagged `accessible: false`.
* Zone logic – an edge with `zoneTransition: true` must carry a `checkpointId`; the engine only
  crosses zone boundaries through checkpoints of the right direction, so landside→airside always
  passes security and arrivals→landside always passes customs where modelled.
* `instructions.ts` – turns the path into localised steps (turn directions from bearings, floor
  changes, checkpoints, landmarks) with distance and time estimates; strings come from
  `locales/*.json` under `instructions.*`.
* `validation.ts` – the same 15 validation rules as the backend plus the readiness score.
* `__tests__` – fixtures from `data/demo/routing-fixtures.json`, generated by the Python engine, so
  both engines must produce identical optimal paths.

### Admin dashboard

`src/screens/admin/*` with `src/lib/admin`:

* `AdminProvider` interface (`types.ts`) – airports, drafts, sources, imports, validation, versions,
  research, community, users, partners, analytics, audit.
* `demo-provider.ts` – in-memory implementation seeded with the demo airport, three users and two
  sources (demo CC0 approved, OpenStreetMap ODbL pending). Used when no backend is configured.
* `api-provider.ts` – calls `/api/v1/admin/*` with the JWT from login; `api-mapping.ts` holds the pure,
  unit-tested conversions between the wire shapes (`docs/api.md`) and the dashboard types (research
  enums, partner statuses, source accuracy, audit rows, analytics counters).
* `draft.ts` – pure helpers for editing a map package (add nodes/edges/zones, split edges, make gates
  and facilities, recompute distances).
* `EditorScreen.tsx` – map editor on top of the same MapLibre component with an editing overlay,
  tools (select, move, add node, connect, split, polygon, line, measure, delete), undo/redo history,
  validation sheet and a test-route panel running the TypeScript engine on the draft.

## Backend

See `backend/README.md` for the module layout. Key decisions:

* **Versioned packages.** `map_versions` rows hold immutable published packages; a draft is created
  lazily from the published package. Publishing validates, checks every referenced source for
  approval, computes the readiness score and archives the previous version. Rollback re-publishes an
  older version and marks the replaced one `rolled_back`.
* **Routing on the server.** `app/routing` mirrors the TypeScript engine (graph loader, A*,
  instruction generator, validation). The `POST /navigation/route` endpoint serves clients that do
  not run the engine locally and is the reference for the parity fixtures.
* **GIS imports.** `app/gis/geojson_import.py` takes any WGS84 GeoJSON with a floor and a kind
  property, repairs geometry and creates missing floors. `app/gis/osm_indoor.py` (CLI
  `scripts/osm_indoor_import.py`) converts OpenStreetMap Simple Indoor Tagging into that format,
  separates point candidates (gates, entrances, facilities, vertical connectors) for the editor and
  carries the ODbL attribution; the OpenStreetMap source still has to be registered and approved before
  import. `scripts/survey_osm_indoor.py` runs one Overpass query per registry airport and writes the
  coverage counts to `data/airports/osm-indoor-coverage.json` (read by the seed and the research API).
* **Published-map catalogue** – `data/airports/map-sources.json` lists, per registry airport, the maps
  the operator publishes online, the terms of use, open datasets, Commons diagrams, OSM notes and a
  contact page (`app/services/research_sources.py`; `mapSources` on the research rows; the seed sets
  *public map available* from it). Reference links only: nothing is imported from them.
* **Graph generation.** `app/gis/graph_from_corridors.py` (`POST /admin/maps/generate-graph`) derives
  a routing graph from the draft's polygons: Voronoi skeleton of the walkable area per floor, pruned
  and simplified; gaps between corridor polygons bridged through wall openings under hard constraints
  (no wall, room, restricted area or building outline crossed, no zone change outside a checkpoint
  area); gates, facilities, entrances, connectors and hand-made nodes attached without crossing walls;
  zones from the zone polygons; one-way checkpoint edges and checkpoint records where a zone changes
  inside a checkpoint area. Generated ids are prefixed (`auto_`, `autoe_`, `autocp_`) so a re-run
  replaces them while hand-made work is kept; the report lists everything that needs a human look.
* **Security.** argon2 password hashes, HS256 JWTs, roles `super_admin`, `gis_admin`,
  `data_reviewer`, `airport_partner`, `commercial_partner`, `passenger`; every admin write is
  audit-logged; per-IP token-bucket rate limiting (in memory or Redis).
* **Privacy.** Boarding-pass parsing happens in memory and never reads passenger name or PNR;
  analytics events are aggregate counters without identifiers or positions; IP addresses are not stored.
* **Errors** use a structured envelope whose `code` maps to `errors.*` locale keys so the UI
  translates them (see `docs/api.md`).

## Data flow of a navigation request

1. The passenger opens an airport. The data provider returns the registry record; if
   `navigationAvailable` is true the published package is fetched (API) or read from the bundle
   (static) or IndexedDB (offline).
2. The map renders the package. The passenger picks a **manual start** (entrance, gate, facility or
   landmark) and a destination; no position is ever assumed.
3. The TypeScript engine computes the route locally with the chosen options (accessible, avoid
   stairs/escalators, walking speed). If no valid path exists, the UI shows `errors.noRoute`.
4. The instruction generator produces localised steps; the passenger advances steps manually.
5. If the user switches language, the same route is re-described in the new language.

## Build and delivery

* `npm run build` produces a standalone Next.js server (`.next/standalone`) used by `frontend/Dockerfile`.
* `npm run embed:build` produces `frontend/embed/dist`: an entirely static bundle (relative paths)
  with locales, the registry and the demo package included, suitable for any static host.
* `backend/Dockerfile` builds from the repository root so the image contains `locales/` and `data/`.
* `.github/workflows/ci.yml` runs type-check, unit tests, Next build, embed build, Playwright e2e,
  ruff, Alembic migrations + pytest against a PostGIS service, locale parity and demo dataset checks.
