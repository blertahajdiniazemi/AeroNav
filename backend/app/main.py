"""AeroNav backend application factory."""
from __future__ import annotations

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.router import api_router
from app.config import get_settings
from app.core.errors import install_error_handlers
from app.core.middleware import install_middleware

TAGS = [
    {"name": "airports", "description": "Airport registry, coverage and published map packages (public)."},
    {"name": "navigation", "description": "Indoor routing with the Python A* engine. Routes are never invented: no path means 404 noRoute."},
    {"name": "flights", "description": "Flight information. The default provider is simulated and is always labelled dataMode=simulated."},
    {"name": "community", "description": "Community problem reports (moderated; never change published data)."},
    {"name": "auth", "description": "JWT login, optional passenger accounts, preferences."},
    {"name": "admin: airports", "description": "Airport CRUD and draft map content (gis_admin+)."},
    {"name": "admin: sources", "description": "Data sources & licences registry (data_reviewer+)."},
    {"name": "admin: maps", "description": "GeoJSON import, validation, publish and rollback."},
    {"name": "admin: research", "description": "Mapping research dashboard."},
    {"name": "admin: community", "description": "Moderation queue."},
    {"name": "admin: analytics", "description": "Aggregate analytics and audit log (super_admin)."},
    {"name": "admin: users", "description": "User roles (super_admin)."},
    {"name": "admin: partners", "description": "Partner registry (super_admin)."},
    {"name": "meta", "description": "Health."},
]

DESCRIPTION = (
    "Backend for AeroNav — Global Smart Airport Navigation Platform. "
    "All UI text lives in /locales/{en,sq,de}.json; error codes map to `errors.*` keys. "
    "The only published airport in this phase is the fictional demo airport **AeroNav International – DEMO (DMO)**."
)


def create_app() -> FastAPI:
    settings = get_settings()
    logging.basicConfig(level=getattr(logging, settings.log_level.upper(), logging.INFO), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    app = FastAPI(
        title="AeroNav API",
        version=__version__,
        description=DESCRIPTION,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        openapi_tags=TAGS,
    )
    install_middleware(app)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["ETag", "X-Request-ID", "X-AeroNav-Map-Version", "X-RateLimit-Remaining", "Retry-After", "Content-Disposition"],
    )
    install_error_handlers(app)
    app.include_router(api_router, prefix="/api/v1")

    @app.get("/", include_in_schema=False)
    def root() -> dict:
        return {"name": "AeroNav API", "version": __version__, "docs": "/api/docs", "api": "/api/v1"}

    return app


app = create_app()
