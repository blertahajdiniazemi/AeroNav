# AeroNav – Global Smart Airport Navigation Platform

AeroNav is a multilingual (Albanian · English · German) indoor navigation platform for airports:
interactive multi-floor maps, graph-based walking routes that respect security and passport control,
translated step-by-step directions, accessible routing, offline map packages and an administrative
dashboard for mapping, data licensing and publication.

This repository contains the **Phase 1 – Functional MVP**. It is a working system, not a mock-up:
every button in the passenger app and the admin dashboard performs a real action against real data
structures (a versioned map package, a routing graph, a licensing registry).

> **Honesty notice.** The only airport with a published indoor map is the **fictional**
> demonstration airport *AeroNav International – DEMO* (IATA `DMO`, placed at 0° N 0° E). The 33 real
> airports in the registry show verified basic information only (`basic_information`), because no
> indoor map with a cleared licence exists for them yet. AeroNav never shows a fake GPS position,
> never presents simulated flight data as live, and never publishes map data whose licence is unresolved.

## What is included

| Area | Delivered in Phase 1 |
|---|---|
| Passenger app (Next.js 16, React 19, TypeScript, Tailwind 4, MapLibre GL JS 6, next-intl, PWA) | Landing page, onboarding, home, multilingual airport search (name / local name / city / country / IATA / ICAO / aliases), airport detail with transparent coverage level, multi-floor interactive map, manual starting position, destination picker, A* routing with security/passport/customs awareness, accessible routing options, translated turn-by-turn instructions, favourites, settings (language, accessibility, walking speed), offline map download (IndexedDB), simulated flight lookup (clearly labelled), help / privacy / terms pages |
| Admin dashboard (same React code base, `/{locale}/admin`) | Login (JWT against the backend, or an in-memory demo mode without backend), overview, airport registry CRUD, terminals / floors / gates / facilities, visual **map editor** (routing nodes, edges, checkpoints, zones, walls, measuring, undo/redo, test route), GeoJSON import with property mapping, IMDF archive import with a dry-run preview and editor candidates, data sources & licences registry with approval workflow, automated map validation with mapping readiness score (0–100), versioning with publish / rollback and licence gating, mapping research dashboard, community report moderation, flight provider status, aggregate analytics, partner registry, user roles |
| Backend (FastAPI, PostgreSQL 16 + PostGIS 3.4, SQLAlchemy 2, Alembic, Shapely, optional Redis) | 34-table schema with migrations, airport registry API, published map packages, Python routing engine (parity-tested against the TypeScript engine), validation + readiness score, publish/rollback with licence enforcement, auth (argon2 + JWT), RBAC, audit log, rate limiting, GeoJSON and IMDF import (server-side IMDF 1.0.0 converter), research/community/analytics/partner endpoints, simulated flight provider + AeroDataBox skeleton, IATA boarding-pass parser that never returns passenger names |
| Shared data | `aeronav.map-package/1` format (TypeScript + Pydantic + JSON Schema), fictional demo airport generator (2 terminals, 3 floors, 32 gates, 77 facilities, 7 checkpoints, 256 nodes, 273 edges), 33-airport registry with documented sources, cross-engine routing fixtures |
| i18n | `locales/en.json`, `locales/sq.json`, `locales/de.json` (1 184 keys each, parity enforced by tests and CI); no user-facing string is hard-coded |
| Quality | 42 vitest tests (routing, instructions, i18n parity, admin API mapping, draft import), 114 pytest tests (API, routing, validation, BCBP, rate limiting, i18n, OpenStreetMap and IMDF conversion, graph generation), 18 Playwright end-to-end tests (passenger flows incl. language switch during navigation, admin flows incl. candidates and IMDF fixtures, axe-core WCAG 2.1 A/AA scans in light and dark theme), a scripted smoke test of the production app against the backend (`npm run smoke:api`, 26 steps), TypeScript strict type-check, ruff |
| Operations | Dockerfiles for frontend and backend, `docker-compose.yml` (db, redis, backend, frontend), `.env.example`, GitHub Actions CI, standalone static preview build (`frontend/embed`) |

## Quick start

### Option A – preview without a backend (static demo data)

```bash
cd frontend
npm ci
npm run dev
```

Open <http://localhost:3000>. With `NEXT_PUBLIC_API_BASE_URL` empty (the default in `frontend/.env.example`)
the app uses the bundled registry and demo map package, and the admin dashboard runs in **demo mode**
(in-memory data, resets on reload). Demo-mode admin login: `admin@aeronav.demo` / `aeronav-demo`.

The same code also builds into a single static bundle that runs from any file host:

```bash
cd frontend
npm run embed:build        # → frontend/embed/dist
npx serve -s embed/dist
```

### Option B – full stack with Docker Compose

```bash
cp .env.example .env       # then change JWT_SECRET and ADMIN_PASSWORD
docker compose up --build
```

| Service | URL |
|---|---|
| Passenger app + admin | <http://localhost:3000> (e.g. `/en`, `/sq/app`, `/de/admin`) |
| Backend API | <http://localhost:8000/api/v1> · OpenAPI docs <http://localhost:8000/api/docs> · health `/api/v1/health` |
| PostgreSQL/PostGIS | `localhost:5432` (`aeronav` / `aeronav` by default) |

The backend container runs `alembic upgrade head` and an idempotent seed on start (roles, admin
user, licence catalogue, demo airport version 1.0.0, airport registry, research rows).
Backend admin login (seeded, configurable through `ADMIN_EMAIL` / `ADMIN_PASSWORD`):
`admin@aeronav.local` / `AeroNav-Demo-2026`.

### Option C – manual development setup

Requirements: Node 22, Python 3.13, PostgreSQL 16 with PostGIS 3.4.

```bash
# backend
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
createdb aeronav && psql aeronav -c "CREATE EXTENSION postgis"
alembic upgrade head && python -m app.seed
uvicorn app.main:app --reload --port 8000
```

```bash
# frontend (second terminal)
cd frontend
npm ci
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000 npm run dev
```

## Repository layout

```
.
├── frontend/            Next.js app, shared React screens, routing engine, admin UI, embed build, e2e tests
│   ├── src/app/         Next.js App Router ([locale]/…, manifest, globals.css)
│   ├── src/app-shell/   Providers, screen router, Next.js adapters
│   ├── src/screens/     Passenger screens and screens/admin/*
│   ├── src/components/  UI kit, layout, MapLibre map (style built from the map package), navigation widgets
│   ├── src/lib/         routing (A*, instructions, validation), map-package types, data providers, admin providers, state, i18n helpers
│   ├── embed/           Vite single-page build (bundled locales + demo data, hash routing)
│   └── e2e/             Playwright tests
├── backend/             FastAPI application, Alembic migrations, Python routing engine, tests (see backend/README.md)
├── data/
│   ├── airports/        airports.json (33 real airports, basic info), search-aliases.json, SOURCES.md
│   └── demo/            build_demo_airport.py → aeronav-demo.map-package.json, routing-fixtures.json
├── locales/             en.json · sq.json · de.json
├── docs/                architecture, deployment, map package format, adding an airport, licensing, mapping research, IMDF import, operator data request kit (en/sq/de), flight providers, roadmap, known limitations, API contract, JSON schema
├── docker-compose.yml · .env.example · .github/workflows/ci.yml
```

## Common commands

| Command | Purpose |
|---|---|
| `cd frontend && npm run dev` | Next.js dev server (port 3000) |
| `npm run build` / `npm start` | Production build (standalone output) and server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | vitest (routing engine parity, instructions, locale parity) |
| `npm run test:e2e` | Playwright against the embed preview build |
| `npm run smoke:api` | Playwright smoke test of a running production Next.js build against a running backend (`BASE_URL`, `API_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`); it writes test data, so never point it at production |
| `npm run embed:dev` / `npm run embed:build` | Standalone preview build (Vite, port 5174) |
| `cd backend && pytest` | Backend tests (uses the `aeronav_test` database) |
| `ruff check .` | Backend lint |
| `python3 data/demo/build_demo_airport.py` | Regenerate the fictional demo airport |
| `python backend/scripts/generate_routing_fixtures.py` | Regenerate cross-engine routing fixtures |
| `python backend/scripts/osm_indoor_import.py --input overpass.json --out x.geojson` | Convert OpenStreetMap indoor data (Overpass JSON) to the import format; `--fetch --iata TIA` downloads the extract (ODbL, source must be registered and approved first) |
| `python backend/scripts/imdf_import.py --input venue-imdf.zip --out x.geojson` | Convert an IMDF 1.0.0 archive (or an unzipped folder) to the import format plus a candidates file; `--write-sample sample.zip` writes the fictional test archive. IMDF carries no licence: register the supplier with its written terms first (see `docs/imdf-import.md`) |
| `python backend/scripts/survey_osm_indoor.py [--iata TIA PRN]` | Survey OpenStreetMap indoor coverage for the registry airports into `data/airports/osm-indoor-coverage.json` (needs access to overpass-api.de; one query per airport, 5 s apart) |
| `data/airports/map-sources.json` | Catalogue of the maps each registry airport publishes online (links, terms of use, open data, Commons, contact page), compiled by desk research and shown read-only in the research dashboard; see `docs/mapping-research.md` |
| `python backend/scripts/export_schema.py` | Export the map package JSON Schema |

## Documentation

* [Architecture](docs/architecture.md)
* [Deployment](docs/deployment.md)
* [Map package format](docs/map-package-format.md) · [JSON Schema](docs/schema/map-package.schema.json)
* [Adding an airport](docs/adding-an-airport.md)
* [Mapping data and licensing](docs/mapping-data-and-licensing.md) · [Mapping research](docs/mapping-research.md)
* [Importing IMDF archives](docs/imdf-import.md) (with an evaluation of CAD, IFC, CityGML and IndoorGML)
* [Operator data request kit](docs/data-request-kit/README.md) (letters in English, Albanian and German)
* [Flight data providers](docs/flight-data-providers.md)
* [API contract](docs/api.md)
* [Roadmap](docs/roadmap.md)
* [Known limitations](docs/known-limitations.md)
* [Backend README](backend/README.md) · [Airport registry sources](data/airports/SOURCES.md)

## Principles enforced by the code

* **No hard-coded user-facing text.** Every string comes from `locales/*.json`; a test fails when a key is missing in one language.
* **No fake positioning.** The starting point is chosen manually; route progress is only advanced by the user. No simulated GPS dot exists.
* **Routing never cheats.** Routes follow the verified graph only: no walls, no closed edges, no restricted areas, no bypassing security, passport control or customs, no backwards travel through one-way checkpoints. If no valid route exists the app says so.
* **Licensing gates publication.** A map version cannot be published while any referenced data source is not approved, whatever its readiness score.
* **Simulated means labelled.** Flight data is marked `simulated` unless a real provider is configured; the fictional airport is marked fictional everywhere.
* **Minimal personal data.** Navigation works without an account; boarding passes are parsed in memory and passenger names / booking references are never stored; analytics are aggregate counters only.
* **No invented commercial claims.** The landing page carries no fabricated customer numbers, partnerships, testimonials or coverage statistics.
