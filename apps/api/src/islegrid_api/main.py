import logging
from typing import Literal

import psycopg
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from islegrid_api.access import dataset_scope
from islegrid_api.auth import verify_supabase_token
from islegrid_api.config import Settings
from islegrid_api.internal import create_internal_router
from islegrid_api.publication import publication_router

logger = logging.getLogger(__name__)


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: Literal["islegrid-api"] = "islegrid-api"


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    app = FastAPI(
        title="ISLE GRID API",
        version="0.1.0",
        docs_url=None if settings.environment == "production" else "/docs",
        redoc_url=None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.middleware("http")
    async def editorial_scope(request, call_next):
        scope = None
        if (
            request.url.path.startswith("/internal/")
            and request.url.path != "/internal/auth/dev-session"
            and (settings.internal_auth_mode == "supabase" or settings.environment == "production")
            and request.method != "OPTIONS"
        ):
            scheme, _, token = request.headers.get("authorization", "").partition(" ")
            if scheme.lower() != "bearer" or not token:
                return JSONResponse({"detail": "Authentication required"}, status_code=401)
            try:
                from starlette.concurrency import run_in_threadpool

                identity = await run_in_threadpool(verify_supabase_token, token, settings)
            except HTTPException as error:
                return JSONResponse({"detail": error.detail}, status_code=error.status_code)
            if identity.role != "administrator":
                scope = frozenset(identity.dataset_ids)
        marker = dataset_scope.set(scope)
        try:
            return await call_next(request)
        finally:
            dataset_scope.reset(marker)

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
    app.include_router(publication_router(settings))

    return app


app = create_app()
