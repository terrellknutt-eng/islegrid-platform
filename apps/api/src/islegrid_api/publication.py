"""Explicit canonical promotion of an approved private snapshot; no implicit public grants."""

from typing import Annotated
from uuid import NAMESPACE_URL, UUID, uuid5

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from psycopg.types.json import Jsonb
from pydantic import AwareDatetime, BaseModel, Field

from islegrid_api.auth import AuthenticatedUser, make_auth_dependencies


class Promotion(BaseModel):
    country_code: str = Field(pattern=r"^[A-Z]{2,4}$")
    version: str = Field(min_length=2, max_length=40)
    dataset_id: UUID
    country_id: UUID
    source_id: UUID
    observed_at: AwareDatetime
    confidence: float = Field(ge=0, le=1)
    method: str = Field(min_length=3, max_length=1000)


def publication_router(settings):
    router = APIRouter(prefix="/internal", tags=["internal"])
    _, permission = make_auth_dependencies(settings)

    @router.post("/releases/promote", status_code=201)
    def promote(
        payload: Promotion,
        user: Annotated[AuthenticatedUser, Depends(permission("versions:publish"))],
    ):
        if not settings.database_url:
            raise HTTPException(503, "Database unavailable")
        try:
            with psycopg.connect(settings.database_url.get_secret_value()) as conn:
                conn.execute("SELECT pg_advisory_xact_lock(17482012)")
                release = conn.execute(
                    "SELECT snapshot FROM islegrid_private.admin_releases "
                    "WHERE country_id=%s AND version=%s",
                    (payload.country_code, payload.version),
                ).fetchone()
                if not release:
                    raise HTTPException(404, "Approved release not found")
                dataset = conn.execute(
                    "SELECT data_kind,access_level,sensitivity FROM public.datasets "
                    "WHERE id=%s FOR UPDATE",
                    (payload.dataset_id,),
                ).fetchone()
                if (
                    not dataset
                    or dataset[1] != "internal"
                    or dataset[2] in ("personal_movement", "raw_ticketing")
                ):
                    raise HTTPException(
                        409, "Promotion requires an internal non-personal target dataset"
                    )
                source = conn.execute(
                    "SELECT source_uri FROM public.dataset_sources "
                    "WHERE id=%s AND dataset_id=%s AND data_kind=%s",
                    (payload.source_id, payload.dataset_id, dataset[0]),
                ).fetchone()
                country = conn.execute(
                    "SELECT code FROM public.countries "
                    "WHERE id=%s AND dataset_id=%s AND data_kind=%s",
                    (payload.country_id, payload.dataset_id, dataset[0]),
                ).fetchone()
                if not source or not country:
                    raise HTTPException(
                        409, "Reviewed source and country must already exist in the target dataset"
                    )
                rows = release[0]
                if not rows or any(
                    r["data_kind"] != dataset[0] or r["source_url"] != source[0] for r in rows
                ):
                    raise HTTPException(
                        409, "Release provenance must match the target source and classification"
                    )
                marker = str(
                    uuid5(
                        NAMESPACE_URL,
                        f"islegrid:promotion:{payload.dataset_id}:{payload.country_code}:{payload.version}",
                    )
                )
                if conn.execute(
                    "SELECT 1 FROM islegrid_private.admin_audit "
                    "WHERE entity_type='promotion' AND entity_id=%s",
                    (marker,),
                ).fetchone():
                    raise HTTPException(409, "Release already promoted to this dataset")
                for row in rows:
                    inside = conn.execute(
                        "SELECT extensions.st_covers(geom, "
                        "extensions.st_setsrid(extensions.st_makepoint(%s,%s),4326)) "
                        "FROM public.countries WHERE id=%s",
                        (*row["coordinates"], payload.country_id),
                    ).fetchone()[0]
                    if not inside:
                        raise HTTPException(409, "Venue is outside the reviewed country geometry")
                    identity = uuid5(payload.dataset_id, row["id"])
                    if conn.execute(
                        "SELECT 1 FROM public.venues WHERE id=%s", (identity,)
                    ).fetchone():
                        raise HTTPException(
                            409, "Target already contains this venue; use a new versioned dataset"
                        )
                    conn.execute(
                        """INSERT INTO public.venues
                        (id,dataset_id,source_id,data_kind,observed_at,confidence,verification_status,
                         verified_at,verification_method,method,country_id,name,venue_type,geom)
                        VALUES (%s,%s,%s,%s,%s,%s,'verified',now(),%s,%s,%s,%s,%s,
                        extensions.st_setsrid(extensions.st_makepoint(%s,%s),4326))""",
                        (
                            identity,
                            payload.dataset_id,
                            payload.source_id,
                            dataset[0],
                            payload.observed_at,
                            payload.confidence,
                            f"Approved snapshot {payload.version}; promoted by {user.subject}",
                            payload.method,
                            payload.country_id,
                            row["name"],
                            row["category"],
                            *row["coordinates"],
                        ),
                    )
                conn.execute(
                    "INSERT INTO islegrid_private.admin_audit(entity_type,entity_id,next_record) "
                    "VALUES ('promotion',%s,%s)",
                    (
                        marker,
                        Jsonb(
                            {
                                **payload.model_dump(mode="json"),
                                "actor": user.subject,
                                "count": len(rows),
                            }
                        ),
                    ),
                )
                return {
                    "dataset_id": str(payload.dataset_id),
                    "promoted_count": len(rows),
                    "access_level": "internal",
                }
        except psycopg.Error:
            raise HTTPException(503, "Promotion transaction failed") from None

    return router
