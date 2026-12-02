import logging
import time
import uuid
from typing import Literal

import psycopg
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from islegrid_api.config import Settings
from islegrid_api.festivals import create_festivals_router
from islegrid_api.intelligence import create_intelligence_router
from islegrid_api.internal import create_internal_router
from islegrid_api.simulation import create_simulation_router
from islegrid_api.v1 import create_v1_router

logger = logging.getLogger(__name__)


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: Literal["islegrid-api"] = "islegrid-api"


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    app = FastAPI(
        title="ISLE GRID API",
        version="1.0.0",
        docs_url=None if settings.environment == "production" else "/docs",
        redoc_url=None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-API-Key", "If-None-Match"],
    )

    @app.middleware("http")
    async def request_context_and_safe_logging(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        request_id = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
        request.state.request_id = request_id
        started = time.perf_counter()
        response: Response = await call_next(request)
        elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
        response.headers["X-Request-ID"] = request_id
        # Log request metadata only: never log API keys, auth headers, query secrets, or payloads.
        logger.info(
            "api_request request_id=%s method=%s path=%s status=%s "
            "duration_ms=%s client=%s role=%s",
            request_id,
            request.method,
            request.url.path,
            response.status_code,
            elapsed_ms,
            getattr(request.state, "client_id", "untracked"),
            getattr(request.state, "client_role", "none"),
        )
        return response

    @app.get("/health", response_model=HealthResponse, tags=["operations"])
    def health() -> HealthResponse:
        """Liveness only: does not require external services."""
        return HealthResponse()

    @app.get("/ready", tags=["operations"])
    def ready() -> dict[str, str]:
        """Check PostgreSQL and PostGIS; never return connection details."""
        if not settings.database_url or not settings.database_url.get_secret_value():
            raise HTTPException(status_code=503, detail="Database is not configured")
        try:
            with psycopg.connect(
                settings.database_url.get_secret_value(),
                connect_timeout=3,
                options="-c statement_timeout=3000 -c search_path=public,extensions",
            ) as connection:
                connection.execute("SELECT postgis_version()")
        except psycopg.Error:
            logger.warning("Database readiness check failed")
            raise HTTPException(status_code=503, detail="Database is unavailable") from None
        return {"status": "ready"}

    app.include_router(create_internal_router(settings))
    app.include_router(create_intelligence_router())
    app.include_router(create_festivals_router())
    # Isolated synthetic simulation router is never mounted in production; enabled only in tests
    # or when explicitly opted in for local research.
    if settings.environment == "test" or (
        settings.environment != "production" and settings.enable_simulation_router
    ):
        app.include_router(create_simulation_router())
    app.include_router(create_v1_router(settings))

    return app


app = create_app()
