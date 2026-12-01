"""Verified event listings: template and strict validation. Invalid rows are rejected."""

from __future__ import annotations

import csv
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urlparse

import pandas as pd

EVENT_COLUMNS = (
    "event_id",
    "venue_ref",
    "name",
    "starts_at",
    "ends_at",
    "genres",
    "price_min",
    "price_max",
    "currency",
    "price_source_url",
    "listing_url",
    "verification_status",
    "verified_by",
    "last_verified_on",
    "notes",
)
EVENT_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
GENRE = re.compile(r"^[a-z0-9][a-z0-9 &/-]{0,40}$")
STATUSES = {"verified", "unverified", "cancelled", "disputed"}


@dataclass
class EventRejection:
    row: int
    event_id: str | None
    reasons: list[str] = field(default_factory=list)


def _https(value: str | None) -> bool:
    if not value:
        return False
    parsed = urlparse(value)
    return parsed.scheme == "https" and bool(parsed.hostname) and "@" not in parsed.netloc


def _instant(value: str | None) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(value or "")
    except ValueError:
        return None
    return parsed if parsed.tzinfo else None


def read_events(
    path: Path | None, venue_refs: set[str], today: date
) -> tuple[pd.DataFrame, list[EventRejection], dict[str, int]]:
    """Return usable events (verified, at a verified venue), rejections and skip counts."""
    columns = [*EVENT_COLUMNS, "starts_at_utc", "ends_at_utc", "genre_list"]
    skipped = {"not_verified": 0, "venue_not_verified": 0}
    if path is None or not path.exists():
        return _typed(pd.DataFrame(columns=columns)), [], skipped
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        missing = set(EVENT_COLUMNS) - set(reader.fieldnames or [])
        if missing:
            raise ValueError(f"{path}: missing columns {sorted(missing)}")
        rows = list(reader)
    accepted, rejections, seen = [], [], set()
    for number, raw in enumerate(rows, start=2):
        row = {k: (raw.get(k) or "").strip() or None for k in EVENT_COLUMNS}
        if not any(row.values()):
            continue
        reasons = []
        if not row["event_id"] or not EVENT_ID.match(row["event_id"]):
            reasons.append("event_id must be 1-64 letters, digits, '_' or '-'")
        elif row["event_id"] in seen:
            reasons.append("duplicate event_id")
        if row["verification_status"] not in STATUSES:
            reasons.append(f"verification_status must be one of {sorted(STATUSES)}")
        start, end = _instant(row["starts_at"]), _instant(row["ends_at"])
        if start is None:
            reasons.append("starts_at must be ISO 8601 with a UTC offset")
        if row["ends_at"] and (end is None or (start and end <= start)):
            reasons.append("ends_at must be ISO 8601 with offset and after starts_at")
        if not row["venue_ref"]:
            reasons.append("venue_ref is required")
        genres = [g.strip().lower() for g in (row["genres"] or "").split(";") if g.strip()]
        if any(not GENRE.match(g) for g in genres):
            reasons.append("genres must be short lowercase labels separated by ';'")
        prices = []
        for name in ("price_min", "price_max"):
            if row[name] is None:
                prices.append(None)
                continue
            try:
                value = float(row[name])
                if value < 0:
                    raise ValueError
                prices.append(value)
            except ValueError:
                reasons.append(f"{name} must be a non-negative number")
                prices.append(None)
        if any(p is not None for p in prices):
            if not row["currency"] or not re.fullmatch(r"[A-Z]{3}", row["currency"]):
                reasons.append("prices need a 3-letter ISO 4217 currency")
            if not _https(row["price_source_url"]):
                reasons.append("prices need an https price_source_url")
        if None not in prices and prices[0] > prices[1]:
            reasons.append("price_min exceeds price_max")
        if row["verification_status"] == "verified":
            if not _https(row["listing_url"]):
                reasons.append("verified events need an https listing_url")
            if not row["verified_by"]:
                reasons.append("verified events need verified_by")
            try:
                if date.fromisoformat(row["last_verified_on"] or "") > today:
                    reasons.append("last_verified_on is in the future")
            except ValueError:
                reasons.append("verified events need last_verified_on (YYYY-MM-DD)")
        if reasons:
            rejections.append(EventRejection(number, row["event_id"], reasons))
            continue
        seen.add(row["event_id"])
        if row["verification_status"] != "verified":
            skipped["not_verified"] += 1
            continue
        if row["venue_ref"] not in venue_refs:
            skipped["venue_not_verified"] += 1
            continue
        accepted.append(
            {
                **row,
                "price_min": prices[0],
                "price_max": prices[1],
                "starts_at_utc": pd.Timestamp(start).tz_convert("UTC"),
                "ends_at_utc": pd.Timestamp(end).tz_convert("UTC") if end else pd.NaT,
                "genre_list": genres,
            }
        )
    return _typed(pd.DataFrame(accepted, columns=columns)), rejections, skipped


def _typed(frame: pd.DataFrame) -> pd.DataFrame:
    for column in ("starts_at_utc", "ends_at_utc"):
        frame[column] = pd.to_datetime(frame[column], utc=True)
    for column in ("price_min", "price_max"):
        frame[column] = pd.to_numeric(frame[column])
    return frame


def write_event_template(path: Path) -> bool:
    if path.exists():
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", newline="", encoding="utf-8") as handle:
        csv.writer(handle, lineterminator="\n").writerow(EVENT_COLUMNS)
    return True
