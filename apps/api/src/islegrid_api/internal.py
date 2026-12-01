"""Internal ISLE GRID data management router.

Provides server-enforced RBAC endpoints for:
- Adding and editing venues + adjusting WGS84 map pins
- Uploading and validating CSV / GeoJSON candidate batches
- Detecting and reviewing duplicate candidates and source evidence
- Approving and rejecting candidates
- Managing country datasets
- Computing data quality reports
- Publishing versioned snapshots of approved records

Development uses private PostGIS staging; only test mode seeds synthetic records.
Records carry source URLs, verification status, and last-updated timestamps.
"""

import csv
import io
import json
import math
import threading
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import AnyHttpUrl, BaseModel, Field, ValidationError, field_validator

from islegrid_api.admin_store import PostgresAdminStore
from islegrid_api.auth import (
    AuthenticatedUser,
    InternalRole,
    get_auth_secret,
    issue_signed_token,
    make_auth_dependencies,
)
from islegrid_api.config import Settings

DataKind = Literal["observed", "estimated", "synthetic"]
VerificationStatus = Literal["pending", "approved", "rejected", "duplicate"]
MarketStatus = Literal["active", "coming_soon"]

MAX_UPLOAD_CHARS = 512_000
MAX_UPLOAD_RECORDS = 200
DUPLICATE_RADIUS_METERS = 350.0


def _now_iso() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _haversine_meters(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6_371_008.8
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _name_similarity(a: str, b: str) -> float:
    ta = {t for t in a.lower().replace("-", " ").split() if len(t) > 1}
    tb = {t for t in b.lower().replace("-", " ").split() if len(t) > 1}
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


class DevSessionRequest(BaseModel):
    role: InternalRole


class SessionResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: AuthenticatedUser


class VenueRecord(BaseModel):
    archived: bool = False
    dataset_id: str | None = None
    id: str
    name: str
    country_id: str
    region: str
    category: str
    coordinates: tuple[float, float]  # [longitude, latitude] EPSG:4326
    verification_status: VerificationStatus
    source_url: str
    evidence_notes: str
    data_kind: DataKind
    last_updated: str
    updated_by: str
    reviewed_by: str | None = None
    review_notes: str | None = None


class VenueCreate(BaseModel):
    dataset_id: str | None = None
    name: str = Field(min_length=2, max_length=160)
    country_id: str = Field(min_length=2, max_length=4)
    region: str = Field(min_length=2, max_length=120)
    category: str = Field(min_length=2, max_length=80)
    coordinates: tuple[float, float]
    source_url: AnyHttpUrl
    evidence_notes: str = Field(default="", max_length=600)
    data_kind: DataKind = "synthetic"

    @field_validator("coordinates")
    @classmethod
    def validate_wgs84(cls, value: tuple[float, float]) -> tuple[float, float]:
        lon, lat = value
        if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
            raise ValueError("Coordinates must be valid WGS84 [longitude, latitude]")
        return (round(lon, 6), round(lat, 6))


class VenueUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    region: str | None = Field(default=None, min_length=2, max_length=120)
    category: str | None = Field(default=None, min_length=2, max_length=80)
    coordinates: tuple[float, float] | None = None
    source_url: AnyHttpUrl | None = None
    evidence_notes: str | None = Field(default=None, max_length=600)

    @field_validator("coordinates")
    @classmethod
    def validate_wgs84(cls, value: tuple[float, float] | None) -> tuple[float, float] | None:
        if value is None:
            return None
        lon, lat = value
        if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
            raise ValueError("Coordinates must be valid WGS84 [longitude, latitude]")
        return (round(lon, 6), round(lat, 6))


class ReviewDecision(BaseModel):
    action: Literal["approve", "reject", "mark_duplicate"]
    notes: str = Field(min_length=3, max_length=500)


class UploadBatchRequest(BaseModel):
    dataset_id: str | None = None
    format: Literal["csv", "geojson"]
    country_id: str = Field(min_length=2, max_length=4)
    default_source_url: AnyHttpUrl
    data_kind: DataKind = "synthetic"
    content: str = Field(min_length=1, max_length=MAX_UPLOAD_CHARS)


class UploadBatchResult(BaseModel):
    imported_count: int
    flagged_duplicates: int
    rejected_rows: list[str]
    venues: list[VenueRecord]


class DuplicatePair(BaseModel):
    pair_id: str
    candidate: VenueRecord
    existing: VenueRecord
    distance_meters: float
    name_similarity: float


class CountryDatasetRecord(BaseModel):
    updated_by: str | None = None
    id: str
    country_id: str
    country_name: str
    market_status: MarketStatus
    title: str
    data_kind: DataKind
    verification_status: VerificationStatus
    source_url: str
    license: str
    crs: str = "EPSG:4326"
    published_version: str | None
    last_updated: str


class CountryDatasetUpdate(BaseModel):
    market_status: MarketStatus | None = None
    verification_status: VerificationStatus | None = None
    source_url: AnyHttpUrl | None = None
    license: str | None = Field(default=None, min_length=2, max_length=200)


class QualityCheckItem(BaseModel):
    id: str
    label: str
    passed: bool
    detail: str


class QualityReport(BaseModel):
    generated_at: str
    total_records: int
    counts_by_status: dict[VerificationStatus, int]
    counts_by_data_kind: dict[DataKind, int]
    duplicate_pair_count: int
    missing_source_url_count: int
    publish_ready_count: int
    checks: list[QualityCheckItem]


class PublishedRelease(BaseModel):
    version: str
    country_id: str
    published_at: str
    published_by: str
    approved_record_count: int
    data_kind: DataKind
    notes: str


class PublishReleaseRequest(BaseModel):
    country_id: str = Field(min_length=2, max_length=4)
    version: str = Field(min_length=2, max_length=40)
    notes: str = Field(min_length=3, max_length=400)


class InternalStore:
    """Thread-safe in-memory store seeded with clearly labelled synthetic fixtures."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._seq = 100
        self.venues: dict[str, VenueRecord] = {}
        self.datasets: dict[str, CountryDatasetRecord] = {}
        self.releases: list[PublishedRelease] = []
        self._seed()

    def _seed(self) -> None:
        seed_venues = [
            VenueRecord(
                id="VEN-JM-001",
                name="Kingston Harbour Cultural Pavilions (Fixture)",
                country_id="JAM",
                region="Kingston & St. Andrew",
                category="Entertainment",
                coordinates=(-76.7924, 17.9688),
                verification_status="approved",
                source_url="https://example.org/islegrid-fixture/jm-harbour-pavilion",
                evidence_notes="Synthetic fixture record representing a verified venue entry.",
                data_kind="synthetic",
                last_updated="2026-11-28T14:20:00Z",
                updated_by="editor@islegrid.internal",
                reviewed_by="reviewer@islegrid.internal",
                review_notes="Coordinates checked against coastal boundary fixture.",
            ),
            VenueRecord(
                id="VEN-JM-002",
                name="Kingston Harbour Pavilion Annex (Candidate)",
                country_id="JAM",
                region="Kingston & St. Andrew",
                category="Entertainment",
                coordinates=(-76.7916, 17.9694),
                verification_status="pending",
                source_url="https://example.org/islegrid-fixture/jm-harbour-annex",
                evidence_notes=(
                    "Uploaded candidate located ~110m from VEN-JM-001; review for duplicate."
                ),
                data_kind="synthetic",
                last_updated="2026-11-29T18:05:00Z",
                updated_by="editor@islegrid.internal",
            ),
            VenueRecord(
                id="VEN-JM-003",
                name="Montego Bay Waterfront Amphitheatre (Fixture)",
                country_id="JAM",
                region="St. James",
                category="Entertainment",
                coordinates=(-77.9218, 18.4731),
                verification_status="approved",
                source_url="https://example.org/islegrid-fixture/jm-mobay-amphitheatre",
                evidence_notes="Synthetic fixture record for western corridor.",
                data_kind="synthetic",
                last_updated="2026-11-27T11:10:00Z",
                updated_by="editor@islegrid.internal",
                reviewed_by="reviewer@islegrid.internal",
                review_notes="Approved in synthetic fixture batch.",
            ),
            VenueRecord(
                id="VEN-JM-004",
                name="Ocho Rios Cruise Terminal Plaza (Candidate)",
                country_id="JAM",
                region="St. Ann",
                category="Mobility",
                coordinates=(-77.1072, 18.4091),
                verification_status="pending",
                source_url="https://example.org/islegrid-fixture/jm-ochorios-terminal",
                evidence_notes="Pending pin precision verification along pier edge.",
                data_kind="synthetic",
                last_updated="2026-11-30T09:15:00Z",
                updated_by="editor@islegrid.internal",
            ),
            VenueRecord(
                id="VEN-JM-005",
                name="Port Antonio Marina Stage (Rejected Fixture)",
                country_id="JAM",
                region="Portland",
                category="Entertainment",
                coordinates=(-76.4521, 18.1778),
                verification_status="rejected",
                source_url="https://example.org/islegrid-fixture/jm-port-antonio-stage",
                evidence_notes="Synthetic candidate missing secondary corroboration.",
                data_kind="synthetic",
                last_updated="2026-11-26T16:45:00Z",
                updated_by="editor@islegrid.internal",
                reviewed_by="reviewer@islegrid.internal",
                review_notes="Rejected pending secondary source URL verification.",
            ),
        ]
        for venue in seed_venues:
            self.venues[venue.id] = venue

        seed_datasets = [
            CountryDatasetRecord(
                id="DS-JAM-VENUES",
                country_id="JAM",
                country_name="Jamaica",
                market_status="active",
                title="Jamaica Venues & Cultural Geography (Synthetic Fixture)",
                data_kind="synthetic",
                verification_status="approved",
                source_url="https://example.org/islegrid-fixture/jamaica-venues-registry",
                license="Internal synthetic fixture — not measured data",
                published_version="0.1.0-fixture",
                last_updated="2026-11-30T09:15:00Z",
            ),
            CountryDatasetRecord(
                id="DS-JAM-BOUNDARIES",
                country_id="JAM",
                country_name="Jamaica",
                market_status="active",
                title="Jamaica Admin-0 Reference Boundary (1:10m)",
                data_kind="observed",
                verification_status="approved",
                source_url="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
                license="Public domain (Natural Earth)",
                published_version="1.0.0",
                last_updated="2026-11-30T00:00:00Z",
            ),
            CountryDatasetRecord(
                id="DS-TTO-BOUNDARIES",
                country_id="TTO",
                country_name="Trinidad and Tobago",
                market_status="coming_soon",
                title="Trinidad and Tobago Admin-0 Reference Boundary (1:10m)",
                data_kind="observed",
                verification_status="approved",
                source_url="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
                license="Public domain (Natural Earth)",
                published_version=None,
                last_updated="2026-11-30T00:00:00Z",
            ),
            CountryDatasetRecord(
                id="DS-BRB-BOUNDARIES",
                country_id="BRB",
                country_name="Barbados",
                market_status="coming_soon",
                title="Barbados Admin-0 Reference Boundary (1:10m)",
                data_kind="observed",
                verification_status="approved",
                source_url="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
                license="Public domain (Natural Earth)",
                published_version=None,
                last_updated="2026-11-30T00:00:00Z",
            ),
            CountryDatasetRecord(
                id="DS-GRD-BOUNDARIES",
                country_id="GRD",
                country_name="Grenada",
                market_status="coming_soon",
                title="Grenada Admin-0 Reference Boundary (1:10m)",
                data_kind="observed",
                verification_status="approved",
                source_url="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
                license="Public domain (Natural Earth)",
                published_version=None,
                last_updated="2026-11-30T00:00:00Z",
            ),
            CountryDatasetRecord(
                id="DS-LCA-BOUNDARIES",
                country_id="LCA",
                country_name="Saint Lucia",
                market_status="coming_soon",
                title="Saint Lucia Admin-0 Reference Boundary (1:10m)",
                data_kind="observed",
                verification_status="approved",
                source_url="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
                license="Public domain (Natural Earth)",
                published_version=None,
                last_updated="2026-11-30T00:00:00Z",
            ),
            CountryDatasetRecord(
                id="DS-BHS-BOUNDARIES",
                country_id="BHS",
                country_name="The Bahamas",
                market_status="coming_soon",
                title="The Bahamas Admin-0 Reference Boundary (1:10m)",
                data_kind="observed",
                verification_status="approved",
                source_url="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
                license="Public domain (Natural Earth)",
                published_version=None,
                last_updated="2026-11-30T00:00:00Z",
            ),
            CountryDatasetRecord(
                id="DS-DOM-BOUNDARIES",
                country_id="DOM",
                country_name="Dominican Republic",
                market_status="coming_soon",
                title="Dominican Republic Admin-0 Reference Boundary (1:10m)",
                data_kind="observed",
                verification_status="approved",
                source_url="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
                license="Public domain (Natural Earth)",
                published_version=None,
                last_updated="2026-11-30T00:00:00Z",
            ),
            CountryDatasetRecord(
                id="DS-VCT-BOUNDARIES",
                country_id="VCT",
                country_name="Saint Vincent and the Grenadines",
                market_status="coming_soon",
                title="Saint Vincent and the Grenadines Admin-0 Reference Boundary (1:10m)",
                data_kind="observed",
                verification_status="approved",
                source_url="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
                license="Public domain (Natural Earth)",
                published_version=None,
                last_updated="2026-11-30T00:00:00Z",
            ),
            CountryDatasetRecord(
                id="DS-ATG-BOUNDARIES",
                country_id="ATG",
                country_name="Antigua and Barbuda",
                market_status="coming_soon",
                title="Antigua and Barbuda Admin-0 Reference Boundary (1:10m)",
                data_kind="observed",
                verification_status="approved",
                source_url="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
                license="Public domain (Natural Earth)",
                published_version=None,
                last_updated="2026-11-30T00:00:00Z",
            ),
        ]
        for ds in seed_datasets:
            self.datasets[ds.id] = ds

        self.releases.append(
            PublishedRelease(
                version="0.1.0-fixture",
                country_id="JAM",
                published_at="2026-11-28T15:00:00Z",
                published_by="admin@islegrid.internal",
                approved_record_count=2,
                data_kind="synthetic",
                notes="Initial synthetic fixture snapshot for internal review workflow testing.",
            )
        )

    def next_venue_id(self, country_id: str) -> str:
        with self._lock:
            self._seq += 1
            return f"VEN-{country_id.upper()}-{self._seq:03d}"

    def find_duplicates(self) -> list[DuplicatePair]:
        with self._lock:
            items = list(self.venues.values())
        pairs: list[DuplicatePair] = []
        for idx, candidate in enumerate(items):
            if candidate.verification_status not in ("pending", "duplicate"):
                continue
            for other in items[:idx] + items[idx + 1 :]:
                if other.id == candidate.id or other.country_id != candidate.country_id:
                    continue
                if other.verification_status == "rejected":
                    continue
                dist = _haversine_meters(
                    candidate.coordinates[0],
                    candidate.coordinates[1],
                    other.coordinates[0],
                    other.coordinates[1],
                )
                sim = _name_similarity(candidate.name, other.name)
                if dist <= DUPLICATE_RADIUS_METERS or sim >= 0.65:
                    pair_id = f"{candidate.id}__{other.id}"
                    pairs.append(
                        DuplicatePair(
                            pair_id=pair_id,
                            candidate=candidate,
                            existing=other,
                            distance_meters=round(dist, 1),
                            name_similarity=round(sim, 2),
                        )
                    )
        return pairs


DEV_ACCOUNTS: dict[InternalRole, tuple[str, str, str]] = {
    "administrator": ("usr-admin-01", "admin@islegrid.internal", "A. Grant (Administrator)"),
    "data_editor": ("usr-editor-01", "editor@islegrid.internal", "M. Reid (Data Editor)"),
    "reviewer": ("usr-reviewer-01", "reviewer@islegrid.internal", "K. Campbell (Reviewer)"),
}


def create_internal_router(settings: Settings) -> APIRouter:
    router = APIRouter(prefix="/internal", tags=["internal"])
    get_current_user, require_permission = make_auth_dependencies(settings)
    if settings.environment == "test":
        store = InternalStore()
    else:
        store = PostgresAdminStore(
            settings.database_url.get_secret_value() if settings.database_url else "",
            VenueRecord,
            CountryDatasetRecord,
            PublishedRelease,
            InternalStore.find_duplicates,
        )

    @router.post("/auth/dev-session", response_model=SessionResponse)
    def create_dev_session(payload: DevSessionRequest) -> SessionResponse:
        """Issue a signed bearer token for local development/testing only."""
        if settings.environment == "production" or settings.internal_auth_mode == "supabase":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Development session issuance is disabled in production",
            )
        subject, email, name = DEV_ACCOUNTS[payload.role]
        secret = get_auth_secret(settings)
        token = issue_signed_token(
            subject=subject,
            email=email,
            name=name,
            role=payload.role,
            secret=secret,
        )
        from islegrid_api.auth import ROLE_PERMISSIONS

        return SessionResponse(
            access_token=token,
            user=AuthenticatedUser(
                subject=subject,
                email=email,
                name=name,
                role=payload.role,
                permissions=sorted(ROLE_PERMISSIONS[payload.role]),
            ),
        )

    @router.get("/auth/me", response_model=AuthenticatedUser)
    def auth_me(
        user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    ) -> AuthenticatedUser:
        return user

    @router.get("/venues", response_model=list[VenueRecord])
    def list_venues(
        _user: Annotated[AuthenticatedUser, Depends(require_permission("venues:read"))],
        country_id: Annotated[str | None, Query()] = None,
        verification_status: Annotated[VerificationStatus | None, Query()] = None,
        search: Annotated[str | None, Query()] = None,
    ) -> list[VenueRecord]:
        with store._lock:
            records = [v for v in store.venues.values() if not v.archived]
        if country_id:
            records = [r for r in records if r.country_id.upper() == country_id.upper()]
        if verification_status:
            records = [r for r in records if r.verification_status == verification_status]
        if search:
            q = search.strip().lower()
            records = [
                r
                for r in records
                if q in f"{r.id} {r.name} {r.region} {r.category} {r.source_url}".lower()
            ]
        records.sort(key=lambda r: r.last_updated, reverse=True)
        return records

    @router.post("/venues", response_model=VenueRecord, status_code=status.HTTP_201_CREATED)
    def create_venue(
        payload: VenueCreate,
        user: Annotated[AuthenticatedUser, Depends(require_permission("venues:write"))],
    ) -> VenueRecord:
        venue = VenueRecord(
            id=store.next_venue_id(payload.country_id),
            dataset_id=payload.dataset_id,
            name=payload.name.strip(),
            country_id=payload.country_id.upper(),
            region=payload.region.strip(),
            category=payload.category.strip(),
            coordinates=payload.coordinates,
            verification_status="pending",
            source_url=str(payload.source_url),
            evidence_notes=payload.evidence_notes.strip(),
            data_kind=payload.data_kind,
            last_updated=_now_iso(),
            updated_by=user.email,
        )
        with store._lock:
            store.venues[venue.id] = venue
        return venue

    @router.patch("/venues/{venue_id}", response_model=VenueRecord)
    def update_venue(
        venue_id: str,
        payload: VenueUpdate,
        user: Annotated[AuthenticatedUser, Depends(require_permission("venues:write"))],
    ) -> VenueRecord:
        with store._lock:
            existing = store.venues.get(venue_id)
            if not existing or existing.archived:
                raise HTTPException(status_code=404, detail="Venue record not found")
            updated = existing.model_copy(
                update={
                    "name": payload.name.strip() if payload.name is not None else existing.name,
                    "region": payload.region.strip()
                    if payload.region is not None
                    else existing.region,
                    "category": payload.category.strip()
                    if payload.category is not None
                    else existing.category,
                    "coordinates": payload.coordinates
                    if payload.coordinates is not None
                    else existing.coordinates,
                    "source_url": str(payload.source_url)
                    if payload.source_url is not None
                    else existing.source_url,
                    "evidence_notes": payload.evidence_notes.strip()
                    if payload.evidence_notes is not None
                    else existing.evidence_notes,
                    # Editing coordinates or evidence moves approved records back to pending review.
                    "verification_status": "pending"
                    if (
                        payload.name is not None
                        or payload.region is not None
                        or payload.category is not None
                        or (
                            payload.coordinates is not None
                            and payload.coordinates != existing.coordinates
                        )
                        or (
                            payload.source_url is not None
                            and str(payload.source_url) != existing.source_url
                        )
                        or (
                            payload.evidence_notes is not None
                            and payload.evidence_notes.strip() != existing.evidence_notes
                        )
                    )
                    else existing.verification_status,
                    "last_updated": _now_iso(),
                    "updated_by": user.email,
                }
            )
            store.venues[venue_id] = updated
        return updated

    @router.delete("/venues/{venue_id}", status_code=204)
    def archive_venue(
        venue_id: str,
        user: Annotated[AuthenticatedUser, Depends(require_permission("venues:write"))],
    ):
        with store._lock:
            existing = store.venues.get(venue_id)
            if existing is None:
                raise HTTPException(404, "Venue record not found")
            store.venues[venue_id] = existing.model_copy(
                update={
                    "archived": True,
                    "verification_status": "rejected",
                    "last_updated": _now_iso(),
                    "updated_by": user.subject,
                }
            )

    @router.post("/uploads", response_model=UploadBatchResult, status_code=status.HTTP_201_CREATED)
    def upload_candidates(
        payload: UploadBatchRequest,
        user: Annotated[AuthenticatedUser, Depends(require_permission("uploads:create"))],
    ) -> UploadBatchResult:
        created: list[VenueRecord] = []
        rejected_rows: list[str] = []

        if payload.format == "csv":
            reader = csv.DictReader(io.StringIO(payload.content))
            for idx, row in enumerate(reader, start=1):
                if idx > MAX_UPLOAD_RECORDS:
                    rejected_rows.append(
                        f"Row {idx}: exceeded max batch size ({MAX_UPLOAD_RECORDS})"
                    )
                    break
                name = (row.get("name") or "").strip()
                region = (row.get("region") or "Unspecified").strip()
                category = (row.get("category") or "Entertainment").strip()
                source = (row.get("source_url") or str(payload.default_source_url)).strip()
                try:
                    lon = float(row.get("longitude") or row.get("lng") or "")
                    lat = float(row.get("latitude") or row.get("lat") or "")
                    if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
                        raise ValueError("Out of WGS84 bounds")
                except ValueError:
                    rejected_rows.append(f"Row {idx}: invalid longitude/latitude")
                    continue
                if len(name) < 2:
                    rejected_rows.append(f"Row {idx}: missing venue name")
                    continue
                venue = VenueRecord(
                    id=store.next_venue_id(payload.country_id),
                    dataset_id=payload.dataset_id,
                    name=name,
                    country_id=payload.country_id.upper(),
                    region=region,
                    category=category,
                    coordinates=(round(lon, 6), round(lat, 6)),
                    verification_status="pending",
                    source_url=source,
                    evidence_notes=(row.get("evidence_notes") or "Imported via CSV batch").strip(),
                    data_kind=payload.data_kind,
                    last_updated=_now_iso(),
                    updated_by=user.email,
                )
                try:
                    VenueCreate.model_validate(venue.model_dump())
                except ValidationError:
                    rejected_rows.append(f"Record {idx}: invalid source or venue fields")
                    continue
                with store._lock:
                    store.venues[venue.id] = venue
                created.append(venue)
        else:
            try:
                parsed = json.loads(payload.content)
            except json.JSONDecodeError:
                raise HTTPException(status_code=400, detail="Invalid GeoJSON payload") from None
            features = parsed.get("features") if isinstance(parsed, dict) else None
            if not isinstance(features, list) or parsed.get("type") != "FeatureCollection":
                raise HTTPException(
                    status_code=400, detail="GeoJSON must be a FeatureCollection with features"
                )
            for idx, feat in enumerate(features, start=1):
                if idx > MAX_UPLOAD_RECORDS:
                    rejected_rows.append(
                        f"Feature {idx}: exceeded max batch size ({MAX_UPLOAD_RECORDS})"
                    )
                    break
                geom = feat.get("geometry") if isinstance(feat, dict) else None
                props = feat.get("properties") if isinstance(feat, dict) else None
                if (
                    not isinstance(geom, dict)
                    or geom.get("type") != "Point"
                    or not isinstance(geom.get("coordinates"), list)
                    or len(geom["coordinates"]) < 2
                ):
                    rejected_rows.append(f"Feature {idx}: only Point geometry is supported")
                    continue
                try:
                    lon = float(geom["coordinates"][0])
                    lat = float(geom["coordinates"][1])
                    if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
                        raise ValueError("Out of WGS84 bounds")
                except (TypeError, ValueError):
                    rejected_rows.append(f"Feature {idx}: invalid Point coordinates")
                    continue
                props_dict = props if isinstance(props, dict) else {}
                name = str(props_dict.get("name") or "").strip()
                if len(name) < 2:
                    rejected_rows.append(f"Feature {idx}: missing properties.name")
                    continue
                venue = VenueRecord(
                    id=store.next_venue_id(payload.country_id),
                    dataset_id=payload.dataset_id,
                    name=name,
                    country_id=payload.country_id.upper(),
                    region=str(props_dict.get("region") or "Unspecified").strip(),
                    category=str(props_dict.get("category") or "Entertainment").strip(),
                    coordinates=(round(lon, 6), round(lat, 6)),
                    verification_status="pending",
                    source_url=str(props_dict.get("source_url") or payload.default_source_url),
                    evidence_notes=str(
                        props_dict.get("evidence_notes") or "Imported via GeoJSON batch"
                    ).strip(),
                    data_kind=payload.data_kind,
                    last_updated=_now_iso(),
                    updated_by=user.email,
                )
                try:
                    VenueCreate.model_validate(venue.model_dump())
                except ValidationError:
                    rejected_rows.append(f"Record {idx}: invalid source or venue fields")
                    continue
                with store._lock:
                    store.venues[venue.id] = venue
                created.append(venue)

        created_ids = {v.id for v in created}
        duplicate_pairs = store.find_duplicates()
        flagged = len({p.candidate.id for p in duplicate_pairs if p.candidate.id in created_ids})
        return UploadBatchResult(
            imported_count=len(created),
            flagged_duplicates=flagged,
            rejected_rows=rejected_rows,
            venues=created,
        )

    @router.get("/duplicates", response_model=list[DuplicatePair])
    def list_duplicates(
        _user: Annotated[AuthenticatedUser, Depends(require_permission("venues:read"))],
    ) -> list[DuplicatePair]:
        return store.find_duplicates()

    @router.post("/candidates/{venue_id}/review", response_model=VenueRecord)
    def review_candidate(
        venue_id: str,
        decision: ReviewDecision,
        user: Annotated[AuthenticatedUser, Depends(require_permission("candidates:review"))],
    ) -> VenueRecord:
        status_map: dict[str, VerificationStatus] = {
            "approve": "approved",
            "reject": "rejected",
            "mark_duplicate": "duplicate",
        }
        with store._lock:
            existing = store.venues.get(venue_id)
            if not existing or existing.archived:
                raise HTTPException(status_code=404, detail="Candidate record not found")
            updated = existing.model_copy(
                update={
                    "verification_status": status_map[decision.action],
                    "reviewed_by": user.email,
                    "review_notes": decision.notes.strip(),
                    "last_updated": _now_iso(),
                }
            )
            store.venues[venue_id] = updated
        return updated

    @router.get("/datasets", response_model=list[CountryDatasetRecord])
    def list_datasets(
        _user: Annotated[AuthenticatedUser, Depends(require_permission("datasets:read"))],
    ) -> list[CountryDatasetRecord]:
        with store._lock:
            return list(store.datasets.values())

    @router.patch("/datasets/{dataset_id}", response_model=CountryDatasetRecord)
    def update_dataset(
        dataset_id: str,
        payload: CountryDatasetUpdate,
        user: Annotated[AuthenticatedUser, Depends(require_permission("datasets:manage"))],
    ) -> CountryDatasetRecord:
        with store._lock:
            existing = store.datasets.get(dataset_id)
            if not existing:
                raise HTTPException(status_code=404, detail="Country dataset not found")
            updated = existing.model_copy(
                update={
                    "market_status": payload.market_status
                    if payload.market_status is not None
                    else existing.market_status,
                    "verification_status": "pending"
                    if payload.source_url is not None or payload.license is not None
                    else payload.verification_status or existing.verification_status,
                    "source_url": str(payload.source_url)
                    if payload.source_url is not None
                    else existing.source_url,
                    "license": payload.license.strip()
                    if payload.license is not None
                    else existing.license,
                    "last_updated": _now_iso(),
                    "updated_by": user.subject,
                }
            )
            store.datasets[dataset_id] = updated
        return updated

    @router.get("/quality", response_model=QualityReport)
    def get_quality_report(
        _user: Annotated[AuthenticatedUser, Depends(require_permission("quality:read"))],
    ) -> QualityReport:
        with store._lock:
            venues = list(store.venues.values())
        counts_by_status: dict[VerificationStatus, int] = {
            "approved": 0,
            "pending": 0,
            "rejected": 0,
            "duplicate": 0,
        }
        counts_by_data_kind: dict[DataKind, int] = {
            "observed": 0,
            "estimated": 0,
            "synthetic": 0,
        }
        missing_source = 0
        out_of_bounds = 0
        for v in venues:
            counts_by_status[v.verification_status] += 1
            counts_by_data_kind[v.data_kind] += 1
            if not v.source_url.strip():
                missing_source += 1
            lon, lat = v.coordinates
            if not (-90.0 <= lon <= -55.0 and 8.0 <= lat <= 28.0):
                out_of_bounds += 1

        duplicates = store.find_duplicates()
        checks = [
            QualityCheckItem(
                id="source-urls",
                label="Source URL attribution",
                passed=missing_source == 0,
                detail="All records include a source URL"
                if missing_source == 0
                else f"{missing_source} record(s) missing source URL",
            ),
            QualityCheckItem(
                id="caribbean-bounds",
                label="Caribbean WGS84 bounds check",
                passed=out_of_bounds == 0,
                detail="All coordinates fall inside the Caribbean bounding envelope"
                if out_of_bounds == 0
                else f"{out_of_bounds} record(s) outside Caribbean bounds",
            ),
            QualityCheckItem(
                id="duplicate-review",
                label="Duplicate candidates resolved",
                passed=len(duplicates) == 0,
                detail="No unresolved proximity or name duplicate pairs"
                if len(duplicates) == 0
                else f"{len(duplicates)} duplicate candidate pair(s) awaiting review",
            ),
            QualityCheckItem(
                id="approved-records",
                label="Approved records available for publishing",
                passed=counts_by_status["approved"] > 0,
                detail=(
                    f"{counts_by_status['approved']} approved record(s) ready for versioned release"
                ),
            ),
        ]
        return QualityReport(
            generated_at=_now_iso(),
            total_records=len(venues),
            counts_by_status=counts_by_status,
            counts_by_data_kind=counts_by_data_kind,
            duplicate_pair_count=len(duplicates),
            missing_source_url_count=missing_source,
            publish_ready_count=counts_by_status["approved"],
            checks=checks,
        )

    @router.get("/releases", response_model=list[PublishedRelease])
    def list_releases(
        _user: Annotated[AuthenticatedUser, Depends(require_permission("datasets:read"))],
    ) -> list[PublishedRelease]:
        with store._lock:
            return list(reversed(store.releases))

    @router.post("/releases/publish", response_model=PublishedRelease, status_code=201)
    def publish_release(
        payload: PublishReleaseRequest,
        user: Annotated[AuthenticatedUser, Depends(require_permission("versions:publish"))],
    ) -> PublishedRelease:
        with store._lock:
            approved = [
                v
                for v in store.venues.values()
                if v.country_id == payload.country_id.upper()
                and v.verification_status == "approved"
                and not v.archived
            ]
            if not approved:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "No approved records exist for this country; "
                        "cannot publish an empty release"
                    ),
                )
            kinds = {v.data_kind for v in approved}
            if len(kinds) != 1:
                raise HTTPException(409, "Separate observed, estimated and synthetic releases")
            if any(
                r.country_id == payload.country_id.upper() and r.version == payload.version.strip()
                for r in store.releases
            ):
                raise HTTPException(409, "Release version already exists")
            data_kind: DataKind = approved[0].data_kind
            release = PublishedRelease(
                version=payload.version.strip(),
                country_id=payload.country_id.upper(),
                published_at=_now_iso(),
                published_by=user.email,
                approved_record_count=len(approved),
                data_kind=data_kind,
                notes=payload.notes.strip(),
            )
            store.releases.append(release)
            for ds_id, ds in store.datasets.items():
                if ds_id in {v.dataset_id for v in approved}:
                    store.datasets[ds_id] = ds.model_copy(
                        update={
                            "published_version": release.version,
                            "last_updated": release.published_at,
                        }
                    )
        return release

    return router
