"""Shared server-side real-data publication eligibility policy (Revision 03).

Every public and partner API endpoint, export, cache, and SDK feed MUST pass
records and run artifacts through this module so synthetic, demo, mock, unknown,
unverified, conflict (`needs_human_review`), rejected, or quarantined data can
never leak out of restricted review or isolated test paths.

Per docs/DATA_POLICY.md (Revision 03):
- Both `approved` (human) and `auto_verified` (automated, evidence-scored >= 0.7,
  source-backed) records are eligible for operational/development publication.
- `auto_verified` records MUST be labeled "automatically verified (source-backed)",
  never "human-approved".
"""

import os
from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel

EligibleDataKind = Literal["observed", "estimated"]
ALLOWED_PUBLIC_DATA_KINDS: frozenset[str] = frozenset({"observed", "estimated"})
ALLOWED_VERIFICATION_STATUSES: frozenset[str] = frozenset({"approved", "auto_verified", "verified"})
BLOCKED_DATA_KINDS: frozenset[str] = frozenset({"synthetic", "demo", "mock", "unknown", ""})
BLOCKED_VERIFICATION_STATUSES: frozenset[str] = frozenset(
    {
        "pending",
        "candidate",
        "needs_human_review",
        "rejected",
        "quarantined",
        "duplicate",
        "unverified",
        "disputed",
    }
)
FORBIDDEN_SOURCE_MARKERS: tuple[str, ...] = (
    "example.org",
    "example.com",
    "synthetic fixture",
    "seeded synthetic",
    "demo fixture",
    "internal demonstration fixture",
    "fictional",
    "mock",
)


class EligibilityDecision(BaseModel):
    eligible: bool
    reasons: list[str]


def resolve_data_root(
    repo_root: Path | None = None, configured_data_dir: Path | None = None
) -> Path:
    """Resolve the single authoritative data directory.

    Priority: explicit `configured_data_dir` > `ISLEGRID_DATA_DIR` env var > `<repo>/data`.
    Prevents services from accidentally reading stale data from another worktree.
    """
    if configured_data_dir is not None:
        return configured_data_dir.expanduser().resolve()
    env_dir = os.environ.get("ISLEGRID_DATA_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    root = repo_root or Path(__file__).resolve().parents[4]
    return (root / "data").resolve()


def resolve_latest_dir(base: Path) -> tuple[Path, str] | None:
    """Resolve `<base>/LATEST` dynamically so refreshed pipeline outputs invalidate caches."""
    latest_file = base / "LATEST"
    if latest_file.is_file():
        run_id = latest_file.read_text(encoding="utf-8").strip()
        if run_id and (base / run_id).is_dir():
            return base / run_id, run_id
    if base.is_dir():
        subdirs = sorted((p for p in base.iterdir() if p.is_dir()), reverse=True)
        if subdirs:
            return subdirs[0], subdirs[0].name
    return None


def _contains_forbidden_marker(text: str | None) -> str | None:
    if not text:
        return None
    lower = text.lower()
    for marker in FORBIDDEN_SOURCE_MARKERS:
        if marker in lower:
            return marker
    return None


def evaluate_record_eligibility(
    record: Mapping[str, Any],
    *,
    require_coordinates: bool = False,
    require_source_and_license: bool = False,
    require_estimate_lineage: bool = False,
) -> EligibilityDecision:
    """Evaluate whether a record/dataset/feature is eligible for public or partner publication."""
    reasons: list[str] = []

    if record.get("isFictional") is True or record.get("is_fictional") is True:
        reasons.append("fictional_record_blocked")
    if record.get("synthetic") is True:
        reasons.append("synthetic_flag_blocked")

    raw_kind = str(record.get("data_kind") or record.get("dataKind") or "").strip().lower()
    if raw_kind not in ALLOWED_PUBLIC_DATA_KINDS:
        reasons.append(f"disallowed_data_kind:{raw_kind or 'missing'}")

    raw_status = (
        str(
            record.get("verification_status")
            or record.get("review_status")
            or record.get("approval_status")
            or ""
        )
        .strip()
        .lower()
    )
    if raw_status and raw_status in BLOCKED_VERIFICATION_STATUSES:
        reasons.append(f"unapproved_status:{raw_status}")

    source = str(
        record.get("source") or record.get("source_url") or record.get("source_refs") or ""
    ).strip()
    lic = str(record.get("license") or record.get("licence") or "").strip()
    for field_name, val in (("source", source), ("license", lic)):
        marker = _contains_forbidden_marker(val)
        if marker:
            reasons.append(f"forbidden_{field_name}_marker:{marker}")

    if require_source_and_license:
        if not source:
            reasons.append("missing_source")
        if not lic or lic.lower() == "unknown":
            reasons.append("missing_or_unknown_license")

    if require_estimate_lineage and raw_kind == "estimated":
        has_method = bool(record.get("method") or record.get("parameters") or record.get("units"))
        if not source and not has_method:
            reasons.append("estimate_missing_lineage_or_method")

    if require_coordinates:
        lon = record.get("longitude")
        lat = record.get("latitude")
        if not (
            isinstance(lon, (int, float))
            and isinstance(lat, (int, float))
            and -180.0 <= float(lon) <= 180.0
            and -90.0 <= float(lat) <= 90.0
        ):
            reasons.append("invalid_or_missing_wgs84_coordinates")

    return EligibilityDecision(eligible=len(reasons) == 0, reasons=reasons)


def filter_eligible_records(
    records: Iterable[Mapping[str, Any]],
    *,
    require_coordinates: bool = False,
    require_source_and_license: bool = False,
) -> list[dict[str, Any]]:
    """Return only records that satisfy the server-side publication eligibility policy."""
    eligible: list[dict[str, Any]] = []
    for rec in records:
        decision = evaluate_record_eligibility(
            rec,
            require_coordinates=require_coordinates,
            require_source_and_license=require_source_and_license,
        )
        if decision.eligible:
            eligible.append(dict(rec))
    return eligible


def is_eligible_run_analysis(analysis: Mapping[str, Any]) -> EligibilityDecision:
    """Validate that an analytical pipeline run's `analysis.json` is real/real-derived."""
    reasons: list[str] = []
    raw_kind = str(analysis.get("data_kind") or "").strip().lower()
    if raw_kind not in ALLOWED_PUBLIC_DATA_KINDS:
        reasons.append(f"disallowed_run_data_kind:{raw_kind or 'missing'}")
    if analysis.get("synthetic") is True:
        reasons.append("synthetic_run_blocked")
    if raw_kind == "synthetic" and analysis.get("synthetic_note"):
        reasons.append("synthetic_note_present")
    summary = analysis.get("summary")
    if isinstance(summary, Mapping) and summary.get("venues") == 0:
        reasons.append("zero_verified_venues")
    if raw_kind == "estimated":
        if not analysis.get("units") or not analysis.get("parameters"):
            reasons.append("estimate_missing_units_or_parameters")
    return EligibilityDecision(eligible=len(reasons) == 0, reasons=reasons)


def build_typed_unavailable_payload(
    *,
    api_version: str,
    dataset_version: str,
    last_updated: str,
    reason: str,
    required_evidence: str,
    source: str,
    license_text: str,
    limit: int = 50,
    offset: int = 0,
    format_type: Literal["json", "geojson"] = "json",
) -> dict[str, Any]:
    """Return an explicit typed unavailable response instead of synthetic fallbacks or zeros."""
    meta = {
        "api_version": api_version,
        "dataset_version": dataset_version,
        "last_updated": last_updated,
        "data_kind": "observed",
        "license": license_text,
        "source": source,
        "crs": "EPSG:4326",
        "total": 0,
        "limit": limit,
        "offset": offset,
        "has_more": False,
        "availability": "unavailable",
        "unavailable_reason": reason,
        "required_evidence": required_evidence,
    }
    if format_type == "geojson":
        return {
            "type": "FeatureCollection",
            "status": "unavailable",
            "meta": meta,
            "features": [],
        }
    return {
        "status": "unavailable",
        "meta": meta,
        "items": [],
    }
