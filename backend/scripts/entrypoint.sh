#!/usr/bin/env sh
# Container entrypoint: wait for PostgreSQL, run migrations, seed idempotently, start the API.
set -eu
cd "$(dirname "$0")/.."

python - <<'PY'
import os, sys, time
import psycopg
url = os.environ.get("DATABASE_URL", "postgresql://aeronav:aeronav@localhost:5432/aeronav").replace("postgresql+psycopg://", "postgresql://")
deadline = time.time() + float(os.environ.get("DB_WAIT_SECONDS", "120"))
while True:
    try:
        with psycopg.connect(url, connect_timeout=3) as conn:
            conn.execute("SELECT 1")
        print("database is reachable", flush=True)
        break
    except Exception as exc:  # noqa: BLE001
        if time.time() > deadline:
            print(f"database not reachable: {exc}", file=sys.stderr, flush=True)
            sys.exit(1)
        print("waiting for database …", flush=True)
        time.sleep(2)
PY

alembic upgrade head
python -m app.seed

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips="*" --workers "${WEB_CONCURRENCY:-1}"
