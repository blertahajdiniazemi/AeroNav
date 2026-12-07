# Build from the repository root so that /locales and /data are available:
#   docker build -f backend/Dockerfile -t aeronav-backend .
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    LOCALES_DIR=/locales \
    DATA_DIR=/data \
    PORT=8000

WORKDIR /app

COPY backend/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY backend/ /app/
COPY locales/ /locales/
COPY data/ /data/

RUN useradd --system --uid 10001 --create-home aeronav \
    && chmod +x /app/scripts/entrypoint.sh \
    && chown -R aeronav:aeronav /app /locales /data

USER aeronav
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD python -c "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health', timeout=3).status == 200 else 1)"

ENTRYPOINT ["/app/scripts/entrypoint.sh"]
