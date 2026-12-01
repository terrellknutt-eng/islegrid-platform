"""Manually collected venue records and merge decisions: templates and strict validation.

Rows that fail validation are rejected with reasons; nothing is corrected or filled in.
"""

from __future__ import annotations

import csv
import math
import re
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

import shapely
from shapely.geometry import Point

MANUAL_COLUMNS = (
    "record_id",
    "osm_ref",
    "name",
    "category",
    "longitude",
    "latitude",
    "official_url",
    "source_description",
    "last_verified_on",
    "verification_status",
    "verified_by",
    "capacity",
    "capacity_source_url",
    "notes",
)
DECISION_COLUMNS = ("left_ref", "right_ref", "decision", "decided_by", "decided_on", "notes")
STATUSES = ("verified", "unverified", "disputed", "closed", "not_a_venue")
NEEDS_EVIDENCE = {"verified", "disputed", "closed", "not_a_venue"}
RECORD_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
OSM_REF = re.compile(r"^(node|way|relation)/[0-9]+$")
REF = re.compile(r"^((node|way|relation)/[0-9]+|manual:[A-Za-z0-9][A-Za-z0-9_-]{0,63})$")


@dataclass
class ManualRecord:
    record_id: str
    osm_ref: str | None
    name: str | None
    category: str | None
    point: Point | None
    official_url: str | None
    source_description: str | None
    last_verified_on: date | None
    verification_status: str
    verified_by: str | None
    capacity: int | None
    capacity_source_url: str | None
    notes: str | None

    @property
    def ref(self) -> str:
        return f"manual:{self.record_id}"


@dataclass
class Rejection:
    row: int
    record_id: str | None
    reasons: list[str] = field(default_factory=list)


def write_template(path: Path, columns: tuple[str, ...]) -> bool:
    """Create an empty CSV with the expected header; never overwrite existing records."""
    if path.exists():
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", newline="", encoding="utf-8") as handle:
        csv.writer(handle).writerow(columns)
    return True


def _clean(value: str | None) -> str | None:
    value = (value or "").strip()
    return value or None


def _https(value: str | None) -> bool:
    if not value:
        return False
    parsed = urlparse(value)
    return parsed.scheme == "https" and bool(parsed.hostname) and "@" not in parsed.netloc


def _read(path: Path, columns: tuple[str, ...]) -> list[dict]:
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        missing = set(columns) - set(reader.fieldnames or [])
        if missing:
            raise ValueError(f"{path}: missing columns {sorted(missing)}")
        return list(reader)


def read_manual_records(
    path: Path | None,
    categories: set[str],
    boundary,
    today: date,
) -> tuple[list[ManualRecord], list[Rejection]]:
    if path is None or not path.exists():
        return [], []
    records, rejections, seen = [], [], set()
    for number, row in enumerate(_read(path, MANUAL_COLUMNS), start=2):
        values = {column: _clean(row.get(column)) for column in MANUAL_COLUMNS}
        if not any(values.values()):
            continue
        reasons = []
        record_id = values["record_id"]
        if not record_id or not RECORD_ID.match(record_id):
            reasons.append("record_id must be 1-64 letters, digits, '_' or '-'")
        elif record_id in seen:
            reasons.append("duplicate record_id")
        status = values["verification_status"]
        if status not in STATUSES:
            reasons.append(f"verification_status must be one of {STATUSES}")
        osm_ref = values["osm_ref"]
        if osm_ref and not OSM_REF.match(osm_ref):
            reasons.append("osm_ref must look like node/123, way/123 or relation/123")
        if values["category"] and values["category"] not in categories:
            reasons.append(f"unknown category {values['category']!r}")
        point = None
        lon, lat = values["longitude"], values["latitude"]
        if lon or lat:
            try:
                x, y = float(lon or "nan"), float(lat or "nan")
                if not (math.isfinite(x) and math.isfinite(y)):
                    raise ValueError
                if abs(x) > 180 or abs(y) > 90:
                    reasons.append("coordinates outside WGS84 range")
                else:
                    point = Point(x, y)
                    if boundary is not None and not shapely.intersects(boundary, point):
                        reasons.append("coordinates are outside the country boundary")
            except ValueError:
                reasons.append("longitude and latitude must both be numbers")
        if not osm_ref and point is None:
            reasons.append("records without osm_ref need longitude and latitude")
        if not osm_ref and not values["name"]:
            reasons.append("records without osm_ref need a name")
        official_url = values["official_url"]
        if official_url and not _https(official_url):
            reasons.append("official_url must be an https URL without credentials")
        verified_on = None
        if values["last_verified_on"]:
            try:
                verified_on = date.fromisoformat(values["last_verified_on"])
                if verified_on > today:
                    reasons.append("last_verified_on is in the future")
            except ValueError:
                reasons.append("last_verified_on must be YYYY-MM-DD")
        if status in NEEDS_EVIDENCE:
            if verified_on is None:
                reasons.append(f"{status} records need last_verified_on")
            if not values["verified_by"]:
                reasons.append(f"{status} records need verified_by")
        if status in {"verified", "closed"} and not official_url:
            reasons.append(f"{status} records need an official_url")
        capacity = None
        if values["capacity"]:
            if not values["capacity"].isdigit():
                reasons.append("capacity must be a whole number")
            else:
                capacity = int(values["capacity"])
            if not _https(values["capacity_source_url"]):
                reasons.append("capacity needs an https capacity_source_url")
        if reasons:
            rejections.append(Rejection(number, record_id, reasons))
            continue
        seen.add(record_id)
        records.append(
            ManualRecord(
                record_id=record_id,
                osm_ref=osm_ref,
                name=values["name"],
                category=values["category"],
                point=point,
                official_url=official_url,
                source_description=values["source_description"],
                last_verified_on=verified_on,
                verification_status=status,
                verified_by=values["verified_by"],
                capacity=capacity,
                capacity_source_url=values["capacity_source_url"],
                notes=values["notes"],
            )
        )
    return records, rejections


def read_decisions(path: Path | None, today: date) -> tuple[dict[str, str], list[Rejection]]:
    """Merge decisions keyed by sorted pair; conflicting decisions for one pair are rejected."""
    from .dedupe import pair_key

    if path is None or not path.exists():
        return {}, []
    decisions, rejections, conflicted = {}, [], set()
    for number, row in enumerate(_read(path, DECISION_COLUMNS), start=2):
        values = {column: _clean(row.get(column)) for column in DECISION_COLUMNS}
        if not any(values.values()):
            continue
        reasons = []
        left, right = values["left_ref"], values["right_ref"]
        if not (left and REF.match(left) and right and REF.match(right)) or left == right:
            reasons.append("left_ref/right_ref must be two different node/way/relation/manual refs")
        if values["decision"] not in {"same", "different"}:
            reasons.append("decision must be 'same' or 'different'")
        if not values["decided_by"]:
            reasons.append("decided_by is required")
        try:
            if date.fromisoformat(values["decided_on"] or "") > today:
                reasons.append("decided_on is in the future")
        except ValueError:
            reasons.append("decided_on must be YYYY-MM-DD")
        if not reasons:
            key = pair_key(left, right)
            if key in conflicted or decisions.get(key, values["decision"]) != values["decision"]:
                reasons.append("conflicts with another decision for the same pair; both ignored")
                decisions.pop(key, None)
                conflicted.add(key)
            else:
                decisions[key] = values["decision"]
        if reasons:
            rejections.append(Rejection(number, f"{left}|{right}", reasons))
    return decisions, rejections
