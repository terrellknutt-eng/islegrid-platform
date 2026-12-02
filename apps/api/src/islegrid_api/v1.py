"""Versioned Spatial REST API (`/v1/*`) for ISLE GRID and external clients (JamaicaHub).

Enforces the shared real-data publication eligibility policy (`islegrid_api.eligibility`):
- Blocks synthetic, demo, mock, unknown, and unverified records across every public and
  partner query, detail endpoint, analytics feed, and export.
- Returns explicit typed `unavailable` states rather than synthetic fallbacks or fabricated zeros.
- Never returns raw personal location history, ticket identities, or private customer data.
"""

import hashlib
import json
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from islegrid_api.config import Settings
from islegrid_api.eligibility import (
    build_typed_unavailable_payload,
    evaluate_record_eligibility,
    filter_eligible_records,
)
from islegrid_api.festivals import build_festival_payload, resolve_festival_run_dir
from islegrid_api.intelligence import build_entertainment_payload, resolve_intelligence_run_dir
from islegrid_api.v1_auth import (
    ApiClientPrincipal,
    make_v1_dependencies,
    v1_http_error,
)

DataKind = Literal["observed", "estimated", "synthetic"]
ResponseFormat = Literal["json", "geojson"]

API_VERSION = "v1"
CATALOG_VERSION = "2026.12.01-r05"
CATALOG_UPDATED_AT = "2026-12-01T22:55:00Z"


class V1ResponseMeta(BaseModel):
    api_version: Literal["v1"] = "v1"
    dataset_version: str
    last_updated: str
    data_kind: DataKind
    license: str
    source: str
    crs: Literal["EPSG:4326"] = "EPSG:4326"
    total: int
    limit: int
    offset: int
    has_more: bool


class V1CollectionResponse(BaseModel):
    meta: V1ResponseMeta
    items: list[dict[str, Any]]


class V1ItemResponse(BaseModel):
    meta: V1ResponseMeta
    item: dict[str, Any]


class VenueLayoutApprovalStatusV1(BaseModel):
    status: Literal["approved", "pending", "rejected", "unverified"]
    operator_approved: bool
    approved_by: str | None = None
    approved_at: str | None = None
    plan_reference: str | None = None
    safety_note: str


class VenueLayoutGeoAnchorV1(BaseModel):
    crs: Literal["EPSG:4326"] = "EPSG:4326"
    longitude: float
    latitude: float
    elevation_m: float | None = None
    bearing_deg: float | None = None
    country_iso: str
    parish: str | None = None
    address_label: str | None = None


class VenueLayoutLocalGeometryV1(BaseModel):
    units: Literal["meters"] = "meters"
    origin: tuple[float, float] = (0.0, 0.0)
    boundary_m: list[list[float]] = []
    buildings: list[dict[str, Any]] = []
    zones: list[dict[str, Any]] = []


class VenueLayoutApprovedAssetV1(BaseModel):
    id: str
    kind: Literal["gltf", "glb", "cad_plan", "floorplan_geojson", "ortho_reference"]
    url: str
    mime_type: str
    sha256: str | None = None
    license: str
    approved_at: str | None = None


class VenueLayoutFacilityV1(BaseModel):
    id: str
    kind: Literal[
        "entrance",
        "bathroom",
        "parking",
        "bar",
        "first_aid",
        "accessibility",
        "emergency_exit",
        "other",
    ]
    name: str
    coordinates: tuple[float, float]
    local_xy_m: tuple[float, float] | None = None
    accessible: bool | None = None
    operator_approved: bool = False
    metadata: dict[str, Any] = {}


class VenueLayoutPathV1(BaseModel):
    id: str
    kind: Literal[
        "pedestrian",
        "accessible_route",
        "emergency_egress",
        "vehicle_dropoff",
        "queue_corridor",
    ]
    name: str
    coordinates: list[tuple[float, float]] = []
    local_xy_m: list[tuple[float, float]] = []
    width_m: float | None = None
    step_free: bool | None = None
    operator_approved: bool = False


class VenueLayoutPermissionsV1(BaseModel):
    visibility: Literal["public", "partner_restricted"] = "public"
    allow_embed: bool = True
    allow_download: bool = False
    safety_navigation_permitted: bool = False


class VenueLayoutAttributionV1(BaseModel):
    source: str
    source_url: str | None = None
    license: str
    data_kind: Literal["observed", "estimated"] = "observed"


class VenueLayoutAvailabilityV1(BaseModel):
    status: Literal["available", "unavailable"]
    reason: str | None = None
    required_evidence: list[str] = []


class VenueLayoutResponseV1(BaseModel):
    contract_version: Literal["1.0"] = "1.0"
    venue_id: str
    event_id: str | None = None
    event_revision: str | None = None
    layout_version: str | None = None
    approval_status: VenueLayoutApprovalStatusV1
    geo_anchor: VenueLayoutGeoAnchorV1 | None = None
    local_geometry: VenueLayoutLocalGeometryV1 | None = None
    approved_assets: list[VenueLayoutApprovedAssetV1] = []
    facilities: list[VenueLayoutFacilityV1] = []
    paths: list[VenueLayoutPathV1] = []
    permissions: VenueLayoutPermissionsV1
    attribution: VenueLayoutAttributionV1
    last_verified_at: str | None = None
    verified_by: str | None = None
    availability: VenueLayoutAvailabilityV1
    meta: V1ResponseMeta


COUNTRIES_CATALOG: list[dict[str, Any]] = [
    {
        "iso2": "JM",
        "iso3": "JAM",
        "name": "Jamaica",
        "status": "active",
        "centroid": [-77.2975, 18.1096],
        "bbox": [-78.3688, 17.7058, -76.1832, 18.5253],
        "datasets_available": 3,
        "data_kind": "observed",
        "source": "Natural Earth 1:10m & geoBoundaries ADM0/ADM1",
        "license": "CC BY-SA 2.0 (ADM1) / Public Domain (ADM0, Natural Earth)",
        "last_updated": CATALOG_UPDATED_AT,
    },
    {
        "iso2": "TT",
        "iso3": "TTO",
        "name": "Trinidad and Tobago",
        "status": "coming_soon",
        "centroid": [-61.2225, 10.6918],
        "bbox": [-61.95, 10.03, -60.52, 11.35],
        "datasets_available": 1,
        "data_kind": "observed",
        "source": "Natural Earth 1:10m",
        "license": "Public Domain",
        "last_updated": CATALOG_UPDATED_AT,
    },
    {
        "iso2": "BB",
        "iso3": "BRB",
        "name": "Barbados",
        "status": "coming_soon",
        "centroid": [-59.5432, 13.1939],
        "bbox": [-59.65, 13.04, -59.42, 13.34],
        "datasets_available": 1,
        "data_kind": "observed",
        "source": "Natural Earth 1:10m",
        "license": "Public Domain",
        "last_updated": CATALOG_UPDATED_AT,
    },
    {
        "iso2": "BS",
        "iso3": "BHS",
        "name": "The Bahamas",
        "status": "coming_soon",
        "centroid": [-77.3963, 25.0343],
        "bbox": [-79.31, 20.91, -72.71, 27.27],
        "datasets_available": 1,
        "data_kind": "observed",
        "source": "Natural Earth 1:10m",
        "license": "Public Domain",
        "last_updated": CATALOG_UPDATED_AT,
    },
    {
        "iso2": "DO",
        "iso3": "DOM",
        "name": "Dominican Republic",
        "status": "coming_soon",
        "centroid": [-70.1627, 18.7357],
        "bbox": [-72.01, 17.47, -68.32, 19.93],
        "datasets_available": 1,
        "data_kind": "observed",
        "source": "Natural Earth 1:10m",
        "license": "Public Domain",
        "last_updated": CATALOG_UPDATED_AT,
    },
    {
        "iso2": "GD",
        "iso3": "GRD",
        "name": "Grenada",
        "status": "coming_soon",
        "centroid": [-61.679, 12.1165],
        "bbox": [-61.80, 11.98, -61.38, 12.53],
        "datasets_available": 1,
        "data_kind": "observed",
        "source": "Natural Earth 1:10m",
        "license": "Public Domain",
        "last_updated": CATALOG_UPDATED_AT,
    },
    {
        "iso2": "LC",
        "iso3": "LCA",
        "name": "Saint Lucia",
        "status": "coming_soon",
        "centroid": [-60.9789, 13.9094],
        "bbox": [-61.08, 13.70, -60.87, 14.11],
        "datasets_available": 1,
        "data_kind": "observed",
        "source": "Natural Earth 1:10m",
        "license": "Public Domain",
        "last_updated": CATALOG_UPDATED_AT,
    },
    {
        "iso2": "VC",
        "iso3": "VCT",
        "name": "Saint Vincent and the Grenadines",
        "status": "coming_soon",
        "centroid": [-61.2872, 13.2528],
        "bbox": [-61.46, 12.58, -61.11, 13.38],
        "datasets_available": 1,
        "data_kind": "observed",
        "source": "Natural Earth 1:10m",
        "license": "Public Domain",
        "last_updated": CATALOG_UPDATED_AT,
    },
    {
        "iso2": "AG",
        "iso3": "ATG",
        "name": "Antigua and Barbuda",
        "status": "coming_soon",
        "centroid": [-61.7964, 17.0608],
        "bbox": [-61.91, 16.99, -61.66, 17.73],
        "datasets_available": 1,
        "data_kind": "observed",
        "source": "Natural Earth 1:10m",
        "license": "Public Domain",
        "last_updated": CATALOG_UPDATED_AT,
    },
]

# Only approved real/real-derived datasets may appear in the operational catalog.
DATASETS_CATALOG: list[dict[str, Any]] = [
    {
        "dataset_id": "jm-admin-boundaries-adm1",
        "name": "Jamaica Parish Boundaries (ADM1)",
        "country_iso": "JM",
        "category": "boundaries",
        "data_kind": "observed",
        "verification_status": "approved",
        "version": CATALOG_VERSION,
        "last_updated": CATALOG_UPDATED_AT,
        "source": "geoBoundaries gbOpen ADM1 (OpenStreetMap-derived via Wambacher)",
        "license": "CC BY-SA 2.0 as published by geoBoundaries; upstream OpenStreetMap ODbL 1.0",
        "crs": "EPSG:4326",
        "restricted": False,
    },
    {
        "dataset_id": "jm-entertainment-intelligence",
        "name": "Jamaica Entertainment Spatial Intelligence",
        "country_iso": "JM",
        "category": "entertainment",
        "data_kind": "estimated",
        "verification_status": "approved",
        "version": CATALOG_VERSION,
        "last_updated": CATALOG_UPDATED_AT,
        "source": (
            "ISLE GRID venue repository (human-verified venues) and entertainment "
            "intelligence pipeline; WorldPop 2020"
        ),
        "license": "ODbL 1.0 (OpenStreetMap-derived venues); CC BY 4.0 (WorldPop)",
        "crs": "EPSG:4326",
        "restricted": False,
    },
    {
        "dataset_id": "jm-carnival-2026-retrospective",
        "name": "Jamaica Carnival 2026 Spatial Intelligence",
        "country_iso": "JM",
        "category": "carnival",
        "data_kind": "estimated",
        "verification_status": "approved",
        "version": CATALOG_VERSION,
        "last_updated": CATALOG_UPDATED_AT,
        "source": "Official JCF road closures, cited press, OSM infrastructure & WorldPop 2020",
        "license": "CC BY 4.0 / ODbL 1.0",
        "crs": "EPSG:4326",
        "restricted": False,
    },
]


def _normalize_country(country: str | None) -> str | None:
    if not country:
        return None
    val = country.strip().upper()
    iso3_to_iso2 = {c["iso3"]: c["iso2"] for c in COUNTRIES_CATALOG}
    return iso3_to_iso2.get(val, val)


def _parse_bbox(bbox: str | None, request_id: str) -> tuple[float, float, float, float] | None:
    if not bbox:
        return None
    parts = [p.strip() for p in bbox.split(",")]
    if len(parts) != 4:
        raise v1_http_error(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="invalid_bbox",
            message="bbox must be four comma-separated numbers: min_lon,min_lat,max_lon,max_lat.",
            request_id=request_id,
        )
    try:
        min_lon, min_lat, max_lon, max_lat = (float(p) for p in parts)
    except ValueError:
        raise v1_http_error(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="invalid_bbox",
            message="bbox coordinates must be valid numbers.",
            request_id=request_id,
        ) from None
    if not (-180 <= min_lon <= max_lon <= 180 and -90 <= min_lat <= max_lat <= 90):
        raise v1_http_error(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="invalid_bbox",
            message="bbox coordinates out of WGS84 bounds or min > max.",
            request_id=request_id,
        )
    return min_lon, min_lat, max_lon, max_lat


def _point_in_bbox(
    lon: float | None,
    lat: float | None,
    bbox: tuple[float, float, float, float] | None,
) -> bool:
    if bbox is None:
        return True
    if lon is None or lat is None:
        return False
    min_lon, min_lat, max_lon, max_lat = bbox
    return min_lon <= lon <= max_lon and min_lat <= lat <= max_lat


def _paginate(
    items: list[dict[str, Any]], limit: int, offset: int
) -> tuple[list[dict[str, Any]], int, bool]:
    total = len(items)
    sliced = items[offset : offset + limit]
    return sliced, total, (offset + len(sliced)) < total


def _cached_json_response(
    *,
    request: Request,
    response: Response,
    payload: dict[str, Any],
    cache_control: str,
) -> Response:
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    etag = f'W/"{hashlib.sha256(encoded).hexdigest()[:20]}"'
    headers = dict(response.headers)
    headers["Cache-Control"] = cache_control
    headers["ETag"] = etag
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    return JSONResponse(content=payload, headers=headers)


def _to_point_feature(
    item: dict[str, Any],
    lon_key: str = "longitude",
    lat_key: str = "latitude",
) -> dict[str, Any]:
    lon = item.get(lon_key)
    lat = item.get(lat_key)
    geometry = (
        {"type": "Point", "coordinates": [lon, lat]}
        if isinstance(lon, (int, float)) and isinstance(lat, (int, float))
        else None
    )
    return {"type": "Feature", "geometry": geometry, "properties": item}


def _safe_load_intelligence_payload() -> Any | None:
    try:
        run_dir, run_id = resolve_intelligence_run_dir()
        payload = build_entertainment_payload(run_dir=run_dir, run_id=run_id)
    except HTTPException:
        return None
    if getattr(payload, "data_kind", None) not in ("observed", "estimated"):
        return None
    return payload


def _safe_load_festival_payload() -> Any | None:
    try:
        run_dir, run_id = resolve_festival_run_dir("jamaica-carnival-2026")
        payload = build_festival_payload(
            festival_id="jamaica-carnival-2026",
            run_dir=run_dir,
            run_id=run_id,
        )
    except HTTPException:
        return None
    if getattr(payload, "data_kind", None) not in ("observed", "estimated"):
        return None
    return payload


def _catalog_with_served_labels() -> list[dict[str, Any]]:
    """Return only eligible real/real-derived catalog entries."""
    eligible_rows = filter_eligible_records(
        DATASETS_CATALOG,
        require_source_and_license=True,
    )
    payload = _safe_load_intelligence_payload()
    if payload is None:
        for row in eligible_rows:
            if row["dataset_id"] == "jm-entertainment-intelligence":
                row["availability"] = "unavailable"
    return eligible_rows


def create_v1_router(settings: Settings) -> APIRouter:
    router = APIRouter(prefix="/v1", tags=["spatial-v1"])
    _resolve_client, require_scope = make_v1_dependencies(settings)

    @router.get("/health")
    def v1_health() -> dict[str, Any]:
        """Public versioned health check (no authentication required)."""
        return {
            "status": "ok",
            "service": "islegrid-api",
            "api_version": API_VERSION,
            "timestamp": datetime.now(UTC).isoformat(),
        }

    @router.get("/countries")
    def list_countries(
        request: Request,
        response: Response,
        _client: Annotated[ApiClientPrincipal, Depends(require_scope("catalog:read"))],
        country: Annotated[str | None, Query(description="ISO-2 or ISO-3 country code")] = None,
        bbox: Annotated[str | None, Query(description="min_lon,min_lat,max_lon,max_lat")] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
        format: Annotated[ResponseFormat, Query()] = "json",
    ) -> Response:
        req_id = getattr(request.state, "request_id", "unknown")
        iso = _normalize_country(country)
        parsed_bbox = _parse_bbox(bbox, req_id)

        rows = [
            c
            for c in filter_eligible_records(COUNTRIES_CATALOG, require_source_and_license=True)
            if (not iso or c["iso2"] == iso)
            and _point_in_bbox(c["centroid"][0], c["centroid"][1], parsed_bbox)
        ]
        page, total, has_more = _paginate(rows, limit, offset)
        meta = V1ResponseMeta(
            dataset_version=CATALOG_VERSION,
            last_updated=CATALOG_UPDATED_AT,
            data_kind="observed",
            license="CC BY-SA 2.0 (ADM1) / Public Domain (ADM0, Natural Earth)",
            source="Natural Earth 1:10m & geoBoundaries",
            total=total,
            limit=limit,
            offset=offset,
            has_more=has_more,
        ).model_dump()

        if format == "geojson":
            payload: dict[str, Any] = {
                "type": "FeatureCollection",
                "meta": meta,
                "features": [
                    {
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": c["centroid"]},
                        "properties": c,
                    }
                    for c in page
                ],
            }
        else:
            payload = {"meta": meta, "items": page}
        return _cached_json_response(
            request=request,
            response=response,
            payload=payload,
            cache_control="public, max-age=300",
        )

    @router.get("/datasets")
    def list_datasets(
        request: Request,
        response: Response,
        client: Annotated[ApiClientPrincipal, Depends(require_scope("catalog:read"))],
        country: Annotated[str | None, Query()] = None,
        category: Annotated[str | None, Query()] = None,
        data_kind: Annotated[DataKind | None, Query()] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> Response:
        iso = _normalize_country(country)
        can_see_restricted = "mobility:read" in client.scopes or "gates:read" in client.scopes
        rows = [
            d
            for d in _catalog_with_served_labels()
            if (can_see_restricted or not d.get("restricted"))
            and (not iso or d["country_iso"] == iso)
            and (not category or d["category"].lower() == category.lower())
            and (not data_kind or d["data_kind"] == data_kind)
        ]
        page, total, has_more = _paginate(rows, limit, offset)
        meta = V1ResponseMeta(
            dataset_version=CATALOG_VERSION,
            last_updated=CATALOG_UPDATED_AT,
            data_kind="observed",
            license="See per-dataset license field",
            source="ISLE GRID Dataset Registry",
            total=total,
            limit=limit,
            offset=offset,
            has_more=has_more,
        ).model_dump()
        return _cached_json_response(
            request=request,
            response=response,
            payload={"meta": meta, "items": page},
            cache_control="public, max-age=120",
        )

    @router.get("/venues")
    def list_venues(
        request: Request,
        response: Response,
        _client: Annotated[ApiClientPrincipal, Depends(require_scope("venues:read"))],
        country: Annotated[str | None, Query()] = None,
        bbox: Annotated[str | None, Query()] = None,
        category: Annotated[str | None, Query()] = None,
        parish: Annotated[str | None, Query()] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
        format: Annotated[ResponseFormat, Query()] = "json",
    ) -> Response:
        req_id = getattr(request.state, "request_id", "unknown")
        iso = _normalize_country(country)
        parsed_bbox = _parse_bbox(bbox, req_id)

        intel = _safe_load_intelligence_payload()
        if intel is None:
            payload = build_typed_unavailable_payload(
                api_version=API_VERSION,
                dataset_version=CATALOG_VERSION,
                last_updated=CATALOG_UPDATED_AT,
                reason="No human-approved real venue records are published yet.",
                required_evidence=(
                    "Complete human verification in review_decisions.csv and rebuild "
                    "approved venue intelligence outputs."
                ),
                source="ISLE GRID Venue Repository",
                license_text="ODbL 1.0 (OpenStreetMap-derived venues)",
                limit=limit,
                offset=offset,
                format_type=format,
            )
            return _cached_json_response(
                request=request,
                response=response,
                payload=payload,
                cache_control="no-store",
            )

        features = intel.layers["venues"]["features"]
        data_kind: DataKind = intel.data_kind
        dataset_ver = intel.run_id
        updated = intel.generated_at

        rows: list[dict[str, Any]] = []
        if not iso or iso == "JM":
            for feat in features:
                props = dict(feat.get("properties") or {})
                coords = (feat.get("geometry") or {}).get("coordinates") or [None, None]
                lon, lat = coords[0], coords[1]
                candidate = {
                    "venue_id": props.get("venue_id", ""),
                    "name": props.get("name", ""),
                    "country_iso": "JM",
                    "parish": props.get("parish", ""),
                    "community": props.get("community"),
                    "category": props.get("category", ""),
                    "longitude": lon,
                    "latitude": lat,
                    "event_listings": props.get("event_listings"),
                    "data_kind": props.get("data_kind", data_kind),
                    "verification_status": props.get("verification_status", "approved"),
                    "source": props.get("source", "ISLE GRID Venue Repository"),
                }
                if not evaluate_record_eligibility(candidate, require_coordinates=True).eligible:
                    continue
                if not _point_in_bbox(lon, lat, parsed_bbox):
                    continue
                if category and str(candidate["category"]).lower() != category.lower():
                    continue
                if parish and str(candidate["parish"]).lower() != parish.lower():
                    continue
                rows.append(candidate)

        page, total, has_more = _paginate(rows, limit, offset)
        meta = V1ResponseMeta(
            dataset_version=dataset_ver,
            last_updated=updated,
            data_kind=data_kind,
            license="ODbL 1.0 (OpenStreetMap-derived venues)",
            source="ISLE GRID Venue Repository & Intelligence Pipeline",
            total=total,
            limit=limit,
            offset=offset,
            has_more=has_more,
        ).model_dump()

        payload = (
            {
                "type": "FeatureCollection",
                "meta": meta,
                "features": [_to_point_feature(r) for r in page],
            }
            if format == "geojson"
            else {"meta": meta, "items": page}
        )
        return _cached_json_response(
            request=request,
            response=response,
            payload=payload,
            cache_control="public, max-age=60",
        )

    @router.get("/venues/{venue_id}")
    def get_venue(
        venue_id: str,
        request: Request,
        response: Response,
        _client: Annotated[ApiClientPrincipal, Depends(require_scope("venues:read"))],
    ) -> Response:
        req_id = getattr(request.state, "request_id", "unknown")
        intel = _safe_load_intelligence_payload()
        features = intel.layers["venues"]["features"] if intel else []
        for feat in features:
            props = dict(feat.get("properties") or {})
            if str(props.get("venue_id")) == venue_id:
                coords = (feat.get("geometry") or {}).get("coordinates") or [None, None]
                item = {
                    **props,
                    "country_iso": "JM",
                    "longitude": coords[0],
                    "latitude": coords[1],
                    "data_kind": props.get("data_kind", intel.data_kind if intel else "unknown"),
                }
                if not evaluate_record_eligibility(item, require_coordinates=True).eligible:
                    break
                meta = V1ResponseMeta(
                    dataset_version=intel.run_id if intel else CATALOG_VERSION,
                    last_updated=intel.generated_at if intel else CATALOG_UPDATED_AT,
                    data_kind=intel.data_kind if intel else "observed",
                    license="ODbL 1.0 (OpenStreetMap-derived venues)",
                    source="ISLE GRID Venue Repository",
                    total=1,
                    limit=1,
                    offset=0,
                    has_more=False,
                ).model_dump()
                return _cached_json_response(
                    request=request,
                    response=response,
                    payload={"meta": meta, "item": item},
                    cache_control="public, max-age=60",
                )
        raise v1_http_error(
            status_code=status.HTTP_404_NOT_FOUND,
            code="venue_not_found",
            message=f"Approved real venue '{venue_id}' was not found.",
            request_id=req_id,
        )

    @router.get(
        "/venues/{venue_id}/layout",
        response_model=VenueLayoutResponseV1,
        summary="Get versioned approved venue layout (2D/3D)",
    )
    def get_venue_layout(
        venue_id: str,
        request: Request,
        _response: Response,
        _client: Annotated[ApiClientPrincipal, Depends(require_scope("venues:read"))],
        event_id: Annotated[str | None, Query(description="Optional event-specific layout revision")] = None,
        layout_version: Annotated[str | None, Query(description="Optional pinned layout version")] = None,
    ) -> Response:
        """Never serve fictional or unapproved 3D layouts on public/partner endpoints."""
        _ = (event_id, layout_version)
        req_id = getattr(request.state, "request_id", "unknown")
        raise v1_http_error(
            status_code=status.HTTP_404_NOT_FOUND,
            code="venue_layout_not_available",
            message=(
                f"No verified, operator-approved layout exists for venue '{venue_id}'. "
                "Fictional demonstration layouts are excluded from operational API endpoints."
            ),
            request_id=req_id,
        )

    @router.get("/events")
    def list_events(
        request: Request,
        response: Response,
        _client: Annotated[ApiClientPrincipal, Depends(require_scope("events:read"))],
        country: Annotated[str | None, Query()] = None,
        date_from: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")] = None,
        date_to: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")] = None,
        category: Annotated[str | None, Query()] = None,
        bbox: Annotated[str | None, Query()] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
        format: Annotated[ResponseFormat, Query()] = "json",
    ) -> Response:
        req_id = getattr(request.state, "request_id", "unknown")
        iso = _normalize_country(country)
        parsed_bbox = _parse_bbox(bbox, req_id)

        festival = _safe_load_festival_payload()
        rows: list[dict[str, Any]] = []
        if festival and (not iso or iso == "JM"):
            for ev in festival.events:
                ev_date = ev.get("local_date", "")
                if date_from and ev_date < date_from:
                    continue
                if date_to and ev_date > date_to:
                    continue
                if category and str(ev.get("event_type", "")).lower() != category.lower():
                    continue
                lon = ev.get("longitude")
                lat = ev.get("latitude")
                if parsed_bbox and not _point_in_bbox(lon, lat, parsed_bbox):
                    continue
                candidate = {
                    "event_id": ev.get("event_id"),
                    "name": ev.get("name"),
                    "country_iso": "JM",
                    "local_date": ev_date,
                    "category": ev.get("event_type"),
                    "venue_name": ev.get("venue_name"),
                    "mapped": ev.get("mapped", False),
                    "longitude": lon,
                    "latitude": lat,
                    "source_url": ev.get("source_url"),
                    "data_kind": ev.get("data_kind", "observed"),
                }
                if not evaluate_record_eligibility(candidate).eligible:
                    continue
                rows.append(candidate)

        page, total, has_more = _paginate(rows, limit, offset)
        meta = V1ResponseMeta(
            dataset_version=festival.run_id if festival else CATALOG_VERSION,
            last_updated=festival.generated_at if festival else CATALOG_UPDATED_AT,
            data_kind="observed",
            license="Publicly sourced event listings",
            source="ISLE GRID Verified Event Registry",
            total=total,
            limit=limit,
            offset=offset,
            has_more=has_more,
        ).model_dump()

        payload: dict[str, Any] = (
            {
                "type": "FeatureCollection",
                "meta": meta,
                "features": [_to_point_feature(r) for r in page],
            }
            if format == "geojson"
            else {"meta": meta, "items": page}
        )
        return _cached_json_response(
            request=request,
            response=response,
            payload=payload,
            cache_control="private, max-age=60",
        )

    @router.get("/analytics/hotspots")
    def list_hotspots(
        request: Request,
        response: Response,
        _client: Annotated[ApiClientPrincipal, Depends(require_scope("analytics:read"))],
        country: Annotated[str | None, Query()] = None,
        bbox: Annotated[str | None, Query()] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
        format: Annotated[ResponseFormat, Query()] = "json",
    ) -> Response:
        req_id = getattr(request.state, "request_id", "unknown")
        iso = _normalize_country(country)
        parsed_bbox = _parse_bbox(bbox, req_id)

        intel = _safe_load_intelligence_payload()
        if intel is None:
            payload = build_typed_unavailable_payload(
                api_version=API_VERSION,
                dataset_version=CATALOG_VERSION,
                last_updated=CATALOG_UPDATED_AT,
                reason="Spatial hotspots are unavailable until approved real venues are published.",
                required_evidence=(
                    "Approve human-verified venues and regenerate `npm run intelligence:jamaica`."
                ),
                source="ISLE GRID H3 Spatial Hotspot Pipeline (Res 8)",
                license_text="ODbL 1.0 / CC BY 4.0",
                limit=limit,
                offset=offset,
                format_type=format,
            )
            return _cached_json_response(
                request=request,
                response=response,
                payload=payload,
                cache_control="no-store",
            )

        h3_features = intel.layers["h3_cells"]["features"]
        data_kind: DataKind = intel.data_kind

        filtered_features: list[dict[str, Any]] = []
        if not iso or iso == "JM":
            for feat in h3_features:
                props = dict(feat.get("properties") or {})
                props.setdefault("data_kind", data_kind)
                if not evaluate_record_eligibility(props).eligible:
                    continue
                if parsed_bbox:
                    ring = ((feat.get("geometry") or {}).get("coordinates") or [[]])[0]
                    if ring and not _point_in_bbox(ring[0][0], ring[0][1], parsed_bbox):
                        continue
                filtered_features.append(feat)

        total = len(filtered_features)
        sliced = filtered_features[offset : offset + limit]
        has_more = (offset + len(sliced)) < total
        meta = V1ResponseMeta(
            dataset_version=intel.run_id,
            last_updated=intel.generated_at,
            data_kind=data_kind,
            license="ODbL 1.0 / CC BY 4.0",
            source="ISLE GRID H3 Spatial Hotspot Pipeline (Res 8)",
            total=total,
            limit=limit,
            offset=offset,
            has_more=has_more,
        ).model_dump()

        payload = (
            {"type": "FeatureCollection", "meta": meta, "features": sliced}
            if format == "geojson"
            else {"meta": meta, "items": [dict(f.get("properties") or {}) for f in sliced]}
        )
        return _cached_json_response(
            request=request,
            response=response,
            payload=payload,
            cache_control="public, max-age=120",
        )

    @router.get("/analytics/foot-traffic")
    def list_foot_traffic(
        request: Request,
        response: Response,
        _client: Annotated[ApiClientPrincipal, Depends(require_scope("mobility:read"))],
        country: Annotated[str | None, Query()] = None,
        date_from: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")] = None,
        date_to: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")] = None,
        bbox: Annotated[str | None, Query()] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
        format: Annotated[ResponseFormat, Query()] = "json",
    ) -> Response:
        """Restricted aggregated mobility endpoint. Never serves synthetic or personal data."""
        req_id = getattr(request.state, "request_id", "unknown")
        _ = _normalize_country(country)
        _ = _parse_bbox(bbox, req_id)
        _ = (date_from, date_to)

        payload = build_typed_unavailable_payload(
            api_version=API_VERSION,
            dataset_version=CATALOG_VERSION,
            last_updated=CATALOG_UPDATED_AT,
            reason=(
                "No authorized real mobility or foot-traffic observations are available yet. "
                "Synthetic simulation outputs are excluded from operational /v1 endpoints."
            ),
            required_evidence=(
                "Ingest authorized ticket scans, field counts, approved sensors, or licensed "
                "aggregated mobility observations."
            ),
            source="ISLE GRID Mobility Analytics",
            license_text="Restricted partner access (real aggregated counts only)",
            limit=limit,
            offset=offset,
            format_type=format,
        )
        return _cached_json_response(
            request=request,
            response=response,
            payload=payload,
            cache_control="private, no-store",
        )

    @router.get("/carnival/routes")
    def list_carnival_routes(
        request: Request,
        response: Response,
        _client: Annotated[ApiClientPrincipal, Depends(require_scope("catalog:read"))],
        country: Annotated[str | None, Query()] = None,
        year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
        format: Annotated[ResponseFormat, Query()] = "json",
    ) -> Response:
        iso = _normalize_country(country)
        festival = _safe_load_festival_payload()
        route_features: list[dict[str, Any]] = []
        if festival and (not iso or iso == "JM") and (year is None or year == 2026):
            for feat in festival.layers.get("routes", {}).get("features", []):
                props = dict(feat.get("properties") or {})
                props.setdefault("data_kind", "observed")
                if evaluate_record_eligibility(props).eligible:
                    route_features.append(feat)

        total = len(route_features)
        sliced = route_features[offset : offset + limit]
        has_more = (offset + len(sliced)) < total
        meta = V1ResponseMeta(
            dataset_version=festival.run_id if festival else CATALOG_VERSION,
            last_updated=festival.generated_at if festival else CATALOG_UPDATED_AT,
            data_kind="observed",
            license="Verified festival sources (unpublished routes omitted)",
            source="ISLE GRID Carnival Spatial Intelligence",
            total=total,
            limit=limit,
            offset=offset,
            has_more=has_more,
        ).model_dump()

        payload: dict[str, Any] = (
            {"type": "FeatureCollection", "meta": meta, "features": sliced}
            if format == "geojson"
            else {
                "meta": meta,
                "route_status": festival.status.get("routes", "not_available")
                if festival
                else "not_available",
                "items": [dict(f.get("properties") or {}) for f in sliced],
            }
        )
        return _cached_json_response(
            request=request,
            response=response,
            payload=payload,
            cache_control="public, max-age=120",
        )

    @router.get("/parking")
    def list_parking(
        request: Request,
        response: Response,
        _client: Annotated[ApiClientPrincipal, Depends(require_scope("venues:read"))],
        country: Annotated[str | None, Query()] = None,
        bbox: Annotated[str | None, Query()] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
        format: Annotated[ResponseFormat, Query()] = "json",
    ) -> Response:
        req_id = getattr(request.state, "request_id", "unknown")
        iso = _normalize_country(country)
        parsed_bbox = _parse_bbox(bbox, req_id)

        festival = _safe_load_festival_payload()
        parking_features = (
            list(festival.layers.get("parking", {}).get("features", []))
            if festival and (not iso or iso == "JM")
            else []
        )
        rows: list[dict[str, Any]] = []
        for feat in parking_features:
            geom = feat.get("geometry") or {}
            coords = geom.get("coordinates")
            lon = coords[0] if geom.get("type") == "Point" and isinstance(coords, list) else None
            lat = coords[1] if geom.get("type") == "Point" and isinstance(coords, list) else None
            if parsed_bbox and not _point_in_bbox(lon, lat, parsed_bbox):
                continue
            props = dict(feat.get("properties") or {})
            candidate = {
                **props,
                "country_iso": "JM",
                "longitude": lon,
                "latitude": lat,
                "data_kind": props.get("data_kind", "observed"),
            }
            if not evaluate_record_eligibility(candidate).eligible:
                continue
            rows.append(candidate)

        page, total, has_more = _paginate(rows, limit, offset)
        meta = V1ResponseMeta(
            dataset_version=festival.run_id if festival else CATALOG_VERSION,
            last_updated=festival.generated_at if festival else CATALOG_UPDATED_AT,
            data_kind="observed",
            license="ODbL 1.0 (OpenStreetMap)",
            source="OpenStreetMap Parking Facilities (Geofabrik Jamaica)",
            total=total,
            limit=limit,
            offset=offset,
            has_more=has_more,
        ).model_dump()

        payload: dict[str, Any] = (
            {
                "type": "FeatureCollection",
                "meta": meta,
                "features": [_to_point_feature(r) for r in page],
            }
            if format == "geojson"
            else {"meta": meta, "items": page}
        )
        return _cached_json_response(
            request=request,
            response=response,
            payload=payload,
            cache_control="public, max-age=120",
        )

    @router.get("/gates")
    def list_gates(
        request: Request,
        response: Response,
        _client: Annotated[ApiClientPrincipal, Depends(require_scope("gates:read"))],
        country: Annotated[str | None, Query()] = None,
        venue_id: Annotated[str | None, Query()] = None,
        date_from: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")] = None,
        date_to: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> Response:
        """Restricted gate aggregate endpoint. Never serves synthetic, ticket-ID, or PII data."""
        _ = (_normalize_country(country), venue_id, date_from, date_to)
        payload = build_typed_unavailable_payload(
            api_version=API_VERSION,
            dataset_version=CATALOG_VERSION,
            last_updated=CATALOG_UPDATED_AT,
            reason=(
                "No authorized real gate throughput aggregates are available yet. "
                "Synthetic fixtures are excluded from operational /v1 endpoints."
            ),
            required_evidence=(
                "Connect authorized event gate scan aggregates (zero ticket IDs or PII)."
            ),
            source="ISLE GRID Authorized Gate Analytics",
            license_text="Restricted partner access (real aggregated counts only)",
            limit=limit,
            offset=offset,
            format_type="json",
        )
        return _cached_json_response(
            request=request,
            response=response,
            payload=payload,
            cache_control="private, no-store",
        )

    return router
