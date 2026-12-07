# AeroNav backend

FastAPI + PostgreSQL/PostGIS backend for **AeroNav – Global Smart Airport Navigation Platform** (Phase 1).

* Airport registry with multilingual search (`sq` / `en` / `de`, diacritic-insensitive, aliases from `data/airports/search-aliases.json`).
* Versioned map packages (`aeronav.map-package/1`): draft → validation → licence check → immutable published version → rollback.
* Graph-based indoor routing (A*, security zones, one-way checkpoints, accessible routing) with localized turn-by-turn instructions.
* Admin API (RBAC: `super_admin`, `gis_admin`, `data_reviewer`, `airport_partner`, `commercial_partner`, `passenger`), audit log, data sources & licences registry, GeoJSON import, research dashboard, moderation queue.
* Flights: simulated provider by default (always `dataMode: "simulated"`), AeroDataBox skeleton behind `FLIGHT_PROVIDER=aerodatabox` + `AERODATABOX_API_KEY`.
* Boarding-pass parser (IATA BCBP) that never returns or stores passenger names or booking references.

The only published airport is the fictional **AeroNav International – DEMO (DMO)**. Real airports from `data/airports/airports.json` are registry records only (`basic_information`, no map package, `navigationAvailable: false`).

## Layout

```
backend/
├── alembic/                 migrations (GeoAlchemy2 helpers for PostGIS)
├── app/
│   ├── api/                 routers (public + admin/*), deps (auth, RBAC)
│   ├── core/                errors (envelope), i18n (ICU-lite), security (argon2 + JWT), rbac, ratelimit, middleware, audit
│   ├── gis/                 GeoJSON import, readiness score
│   ├── models/              SQLAlchemy models (34 tables, PostGIS geometry + GiST)
│   ├── routing/             graph loader, A* engine, instruction generator, validation rules
│   ├── schemas/             Pydantic mirrors of frontend/src/lib/map-package/types.ts (camelCase JSON)
│   ├── services/            registry, packages, versions (draft/publish/rollback), flights, bcbp
│   ├── config.py · db.py · main.py · seed.py
├── scripts/                 entrypoint.sh, generate_routing_fixtures.py, export_schema.py
└── tests/                   pytest suite (uses the aeronav_test database)
```

## Requirements

* Python 3.13, PostgreSQL 16 with PostGIS 3.4 (role with rights to `CREATE EXTENSION postgis`).
* `pip install -r requirements-dev.txt`

## Configuration (environment variables / `backend/.env`)

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://aeronav:aeronav@localhost:5432/aeronav` | `postgresql://` is accepted and upgraded to psycopg 3 |
| `JWT_SECRET` | `change-me-in-production-please` | HS256 signing key |
| `JWT_EXPIRES_MINUTES` | `720` | |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@aeronav.local` / `AeroNav-Demo-2026` | created by the seed if missing |
| `FLIGHT_PROVIDER` | `simulated` | `aerodatabox` needs `AERODATABOX_API_KEY`; otherwise falls back to simulated |
| `REDIS_URL` | empty | optional shared rate-limit store (in-memory buckets otherwise) |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | comma separated |
| `RATE_LIMIT_ENABLED` | `true` | `RATE_LIMIT_PER_MINUTE=120`, `RATE_LIMIT_NAVIGATION_PER_MINUTE=60`, `RATE_LIMIT_REPORTS_PER_HOUR=10` |
| `LOCALES_DIR` / `DATA_DIR` | `../locales` / `../data` | UI strings and datasets are read from the repository |

See `.env.example`.

## Run locally

```bash
cd backend
createdb aeronav && psql aeronav -c "CREATE EXTENSION postgis"   # once
alembic upgrade head
python -m app.seed            # idempotent: roles, admin, licences, DMO v1.0.0, registry, research rows
uvicorn app.main:app --reload --port 8000
```

* OpenAPI docs: <http://localhost:8000/api/docs> · health: `GET /api/v1/health`.
* Full contract: `docs/api.md`. JSON Schema of the map package: `docs/schema/map-package.schema.json` (`python scripts/export_schema.py`).

## Tests

```bash
cd backend
pytest                        # creates/migrates/seeds the aeronav_test database (TEST_DATABASE_URL to override)
ruff check .
```

Routing fixtures shared with the TypeScript engine live in `data/demo/routing-fixtures.json`
(`python scripts/generate_routing_fixtures.py`; every case has a unique optimal path).

## Docker

Build from the **repository root** (the image needs `locales/` and `data/`):

```bash
docker build -f backend/Dockerfile -t aeronav-backend .
docker run --rm -p 8000:8000 -e DATABASE_URL=postgresql://aeronav:aeronav@db:5432/aeronav aeronav-backend
```

The entrypoint waits for PostgreSQL, runs `alembic upgrade head`, seeds idempotently and starts uvicorn.

## Honesty & privacy rules enforced by the code

* No published package → `404 mapUnavailable`; no path → `404 noRoute` (routes are never invented, never cross walls or closed edges, never bypass checkpoints, never traverse one-way flows backwards).
* Publication requires every data source (package `version.sources` and `data_imports`) to be **approved** in the sources & licences registry; otherwise `409 licenceBlocked` regardless of the readiness score.
* Simulated flights are always labelled `dataMode: "simulated"`.
* Boarding passes are parsed in memory; passenger name and PNR are never read, returned, stored or logged.
* Analytics events are aggregates without identifiers or positions; client IP addresses are never stored.
* Sponsored listings carry `affects_routing = false`; routing never consults them.
