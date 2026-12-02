"""Project next season's festival calendar from a sourced historical season (ESTIMATED).

Method: every sourced event of the base season is shifted by the offset between the base
season's anchor date (e.g. Road March 2026-04-12) and the target season's *published* anchor
date (e.g. Road March 2027-04-04). Listed prices are carried forward unchanged, in their own
currency. Output is labeled `data_kind = "estimated"` and `status = "projected"`; it is never
merged into sourced records. Confirmed target-season records (from the target festival folder)
replace projections that share their `series` key.

Attendance, crowds, spending and sponsorship impressions are never projected.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import tomllib
from datetime import UTC, date, datetime
from pathlib import Path

import pandas as pd

METHOD = (
    "Calendar carry-forward: base-season event dates shifted by the anchor-date offset; "
    "listed prices carried forward without inflation or FX adjustment."
)
CAVEATS = [
    "Projected events are not announcements; recurrence is assumed, not confirmed.",
    "Prices are the base season's listed prices, not 2027 prices.",
    "Venues and times may change; unmapped base events stay unmapped.",
    "Attendance, crowds, spending and sponsorship impressions are never estimated.",
]


def series_key(event_id: str) -> str:
    """Year-independent key, e.g. JC26-XODUSWET -> XODUSWET."""
    return re.sub(r"^[A-Z]+\d{2}-", "", event_id)


def project(base: pd.DataFrame, base_anchor: date, target_anchor: date) -> pd.DataFrame:
    offset = target_anchor - base_anchor
    out = base.copy()
    for column in ("starts_at", "ends_at"):
        stamps = pd.to_datetime(out[column], errors="coerce", utc=False, format="ISO8601")
        out[column] = [
            (s + offset).isoformat() if isinstance(s, pd.Timestamp) and not pd.isna(s) else None
            for s in stamps
        ]
    out["series"] = out["event_id"].map(series_key)
    out["based_on_event_id"] = out["event_id"]
    out["event_id"] = "PROJ-" + out["series"]
    out["status"] = "projected"
    out["data_kind"] = "estimated"
    out["offset_days"] = offset.days
    out["method"] = METHOD
    return out


def summarize(projected: pd.DataFrame, confirmed: pd.DataFrame) -> dict:
    starts = pd.to_datetime(projected["starts_at"], errors="coerce", format="ISO8601")
    days = starts.dt.strftime("%Y-%m-%d").value_counts().sort_index()
    priced = projected.dropna(subset=["currency"])
    priced = priced[priced["currency"].astype(str) != ""]
    prices = {}
    for currency, group in priced.groupby("currency"):
        lo = pd.to_numeric(group["price_min"], errors="coerce")
        hi = pd.to_numeric(group["price_max"], errors="coerce")
        prices[currency] = {
            "events": int(len(group)),
            "min": float(lo.min()),
            "median_min": float(lo.median()),
            "max": float(hi.max()),
        }
    return {
        "projected_events": int(len(projected)),
        "confirmed_events": int(len(confirmed)),
        "projected_events_by_day": {k: int(v) for k, v in days.items()},
        "peak_day": days.idxmax() if len(days) else None,
        "projected_events_by_type": {
            k: int(v) for k, v in projected["event_type"].value_counts().items()
        },
        "mapped_projected_events": int(projected["longitude"].astype(str).str.len().gt(0).sum()),
        "listed_price_carry_forward": prices,
    }


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", type=Path, help="Target festival.toml (e.g. 2027)")
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    args = parser.parse_args(argv)
    config = tomllib.loads(args.target.read_text())
    folder = args.target.parent
    proj = config["projection"]
    base_dir = (folder / proj["base_festival_dir"]).resolve()
    base = pd.read_csv(base_dir / "events.csv", dtype=str, keep_default_na=False)
    confirmed_path = folder / config["inputs"]["events"]
    confirmed = (
        pd.read_csv(confirmed_path, dtype=str, keep_default_na=False)
        if confirmed_path.exists()
        else pd.DataFrame(columns=base.columns)
    )
    projected = project(
        base, date.fromisoformat(proj["base_anchor_date"]), date.fromisoformat(proj["anchor_date"])
    )
    confirmed_series = set(confirmed.get("event_id", pd.Series(dtype=str)).map(series_key))
    projected = projected[~projected["series"].isin(confirmed_series)]
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    iso2 = config["festival"].get("country_iso2", "jm").lower()
    out = (
        args.data_dir
        / "processed"
        / "estimated"
        / iso2
        / "festivals"
        / f"{config['festival']['id']}-projection"
    )
    out = out / stamp
    out.mkdir(parents=True, exist_ok=True)
    projected.to_csv(out / "projected_events.csv", index=False, quoting=csv.QUOTE_MINIMAL)
    confirmed.to_csv(out / "confirmed_events.csv", index=False)
    summary = {
        "festival": config["festival"],
        "generated_at": stamp,
        "data_kind": "estimated",
        "status": "projection",
        "anchor": {
            "name": proj["anchor_name"],
            "date": proj["anchor_date"],
            "source_url": proj["anchor_source_url"],
        },
        "base_season": {"dir": str(base_dir), "anchor_date": proj["base_anchor_date"]},
        "offset_days": (
            date.fromisoformat(proj["anchor_date"]) - date.fromisoformat(proj["base_anchor_date"])
        ).days,
        "method": METHOD,
        "caveats": CAVEATS,
        "unavailable": ["attendance", "crowd counts", "spending", "sponsorship impressions"],
        **summarize(projected, confirmed),
    }
    (out / "projection.json").write_text(json.dumps(summary, indent=2, default=str))
    (out.parent / "LATEST").write_text(stamp + "\n")
    print(
        f"{summary['projected_events']} projected, {summary['confirmed_events']} confirmed "
        f"(offset {summary['offset_days']} days) -> {out}"
    )
    return 0


def main() -> None:
    raise SystemExit(run())


if __name__ == "__main__":
    main()
