# Deployment guide

## 1. Docker Compose (recommended for staging and pilots)

```bash
git clone <repository> aeronav && cd aeronav
cp .env.example .env
# edit .env: set a long random JWT_SECRET, change ADMIN_PASSWORD, set NEXT_PUBLIC_API_BASE_URL
docker compose up --build -d
docker compose logs -f backend   # wait for "Application startup complete"
```

Services (`docker-compose.yml`):

| Service | Image | Port | Notes |
|---|---|---|---|
| `db` | `postgis/postgis:16-3.4` | 5432 | volume `pgdata`; health-checked |
| `redis` | `redis:7-alpine` | – | optional shared rate-limit store (`REDIS_URL`) |
| `backend` | `backend/Dockerfile` (python, built from repo root) | `BACKEND_PORT` → 8000 | runs `alembic upgrade head`, `python -m app.seed`, uvicorn |
| `frontend` | `frontend/Dockerfile` (node 22, Next standalone) | `FRONTEND_PORT` → 3000 | `NEXT_PUBLIC_API_BASE_URL` is a **build argument** (baked into the bundle) |

Health: `GET http://localhost:8000/api/v1/health` returns database, flight provider and locale status.
OpenAPI: `http://localhost:8000/api/docs`.

### Environment variables (`.env.example`)

| Variable | Used by | Meaning |
|---|---|---|
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | db, backend | database credentials |
| `ENVIRONMENT` | backend | `development` / `production` (affects docs and error detail) |
| `JWT_SECRET`, `JWT_EXPIRES_MINUTES` | backend | **change in production** |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | backend seed | first `super_admin`; only created if missing |
| `FLIGHT_PROVIDER`, `AERODATABOX_API_KEY` | backend | `simulated` (default) or `aerodatabox` (needs key; falls back to simulated without it) |
| `CORS_ORIGINS` | backend | comma-separated origins of the frontend |
| `RATE_LIMIT_ENABLED` | backend | set `false` only for load testing |
| `LOG_LEVEL` | backend | |
| `NEXT_PUBLIC_API_BASE_URL` | frontend build | public URL of the backend as seen by browsers; empty = static demo mode |
| `BACKEND_PORT`, `FRONTEND_PORT` | compose | host ports |

### Reverse proxy

Terminate TLS in front of both containers (nginx, Caddy, Traefik). The PWA needs HTTPS for the
service worker and for installability. Set `CORS_ORIGINS` to the public frontend origin and
`NEXT_PUBLIC_API_BASE_URL` to the public backend origin (or serve the API under the same origin at
`/api` and set the base URL accordingly).

## 2. Separate services (Kubernetes, PaaS)

* **Database**: PostgreSQL 16 with the PostGIS extension; the application role must be allowed to
  `CREATE EXTENSION postgis` once (or create it beforehand).
* **Backend**: build `backend/Dockerfile` with the repository root as context. Run
  `alembic upgrade head` and `python -m app.seed` as a release step if you do not use the
  bundled entrypoint. Horizontal scaling is safe; use `REDIS_URL` so rate limits are shared.
* **Frontend**: build `frontend/Dockerfile` with `--build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.com`.
  The image serves Next.js in standalone mode on port 3000.
* **Static preview**: `npm run embed:build` and upload `frontend/embed/dist` to any static host or
  object storage. It contains only demo data and the in-memory admin demo mode.

## 3. Operations

* **Backups**: `pg_dump` of the database covers registry, versions, sources, users and audit log.
  Published packages are also exportable through `GET /api/v1/maps/download?iata=XXX`.
* **Migrations**: Alembic, in `backend/alembic/versions`. New migrations: `alembic revision --autogenerate -m "..."`.
* **Seed**: idempotent; safe to run on every start.
* **Rotating secrets**: changing `JWT_SECRET` invalidates all sessions (expected).
* **Logs**: JSON-ish uvicorn logs with `X-Request-ID` on every response for correlation.
* **Monitoring**: poll `/api/v1/health`; the frontend health check uses `GET /en`.
* **Smoke test after a deployment** (staging only, it writes data): with the stack running,
  `cd frontend && BASE_URL=https://staging.example API_URL=https://api.staging.example ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run smoke:api`.
  The script logs in, searches, computes a demo route, switches language, and walks every admin
  screen (research edit, source registration, partner, user invitation, community moderation,
  validation, publish). It exits non-zero on the first failing step and stores screenshots in
  `frontend/test-results/smoke-api`.

## 4. Continuous integration

`.github/workflows/ci.yml` runs three jobs on every push and pull request:

1. **frontend** – `npm ci`, type-check, vitest, Next build, embed build, Playwright (chromium) e2e.
2. **backend** – ruff, Alembic migrations against a PostGIS service container, pytest.
3. **data** – locale key parity (en/sq/de) and demo dataset sanity (schema, fictional flag,
   ≥ 30 gates, ≥ 20 facilities, ≥ 3 floors).

## 5. Local development without Docker

See the README (Option C). Backend tests need a reachable PostgreSQL with PostGIS; they create and
migrate `aeronav_test` (override with `TEST_DATABASE_URL`). Playwright reuses the pre-installed
Chromium in CI (`npx playwright install chromium`).
