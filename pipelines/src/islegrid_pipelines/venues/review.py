"""Evidence-based venue verification review (restricted; never publishes candidates).

Automation gathers evidence and raises flags; only a named human reviewer can approve, and only
when the evidence gate passes. Every evidence row records its source, method, date, licence and
limitations. Unreachable sources are recorded as unreachable, never as verification.
"""

from __future__ import annotations

import csv
import json
import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from urllib.parse import urlparse

import geopandas as gpd
import pandas as pd
import pyogrio
import requests
import shapely

from .dedupe import distinctive
from .manual import MANUAL_COLUMNS

DECISION_COLUMNS = (
    "candidate_id",
    "decision",
    "duplicate_of",
    "reviewer",
    "reviewed_on",
    "evidence_urls",
    "location_method",
    "coordinate_accuracy_m",
    "notes",
)
DECISIONS = {"approve", "reject", "duplicate", "needs_more_evidence"}
STATUSES = (
    "approved",
    "auto_verified",
    "needs_human_review",
    "pending_human_review",
    "candidate",
    "rejected",
    "duplicate",
)
# Automated, evidence-based acceptance (development policy, 2026-12-02). Accepted records are
# labeled `auto_verified` (source-backed), never human-approved.
AUTO_THRESHOLD = 0.7
AUTO_METHOD = "automated evidence scoring v1 (OSM identity + licence + independent evidence)"
CONFLICT_FLAGS = {"conflicting_coordinates", "possible_duplicate", "stale_or_damaged_status"}
OSM_POINT_ACCURACY_M = 30.0


def auto_assess(c, flags: list[str], reachable_evidence: int) -> tuple[str, float, list[str]]:
    """Score one candidate from its evidence; return (status, confidence, reasons).

    Conflicts go to a human; records lacking identity or provenance stay candidates.
    """
    reasons = []
    score = 0.0
    if c.name and "ambiguous_name" not in flags:
        score += 0.35
        reasons.append("distinctive name")
    has_osm = bool(getattr(c, "osm_urls", None))
    if has_osm:
        score += 0.25
        reasons.append("licensed OSM feature (ODbL)")
    if c.relevance == "core":
        score += 0.15
        reasons.append("core entertainment tag")
    if reachable_evidence:
        score += 0.15
        reasons.append("reachable independent evidence")
    if any(
        isinstance(getattr(c, k, None), str) and getattr(c, k)
        for k in ("osm_website", "osm_wikidata", "osm_operator")
    ):
        score += 0.05
        reasons.append("website/wikidata/operator tag")
    if isinstance(getattr(c, "addr_street", None), str) and c.addr_street:
        score += 0.05
        reasons.append("street address")
    score = round(min(score, 1.0), 2)
    if CONFLICT_FLAGS & set(flags):
        return "needs_human_review", score, reasons
    if "missing_provenance" in flags or "source_unreachable" in flags:
        return "candidate", score, reasons
    if "confirm_entertainment_use" in flags and not reachable_evidence:
        return "candidate", score, reasons
    if score >= AUTO_THRESHOLD:
        return "auto_verified", score, reasons
    return "candidate", score, reasons


PRESS_DOMAINS = (
    "jamaicaobserver.com",
    "jamaica-gleaner.com",
    "gleaner",
    "caribbeannationalweekly.com",
    "caribbean360.com",
    "afar.com",
    "tripadvisor",
    "visitjamaica.com",
    "dancehallmag.com",
)
GOV_DOMAINS = (".gov.jm", "jcf.gov.jm", "jis.gov.jm")
LOCATION_METHODS = {"field_gnss", "operator_record", "osm_feature_confirmed_on_imagery"}
CONFLICT_DISTANCE_M = 100.0
STALE_OSM_CHECK_YEARS = 2
MAX_VERIFICATION_AGE_DAYS = 365
AUTOMATED = "automated pipeline"


def source_type(url: str | None, official_url: str | None = None) -> str:
    if not url:
        return "none"
    host = (urlparse(url).hostname or "").lower()
    if (
        official_url
        and host == (urlparse(official_url).hostname or "").lower()
        and not any(d in host for d in PRESS_DOMAINS)
    ):
        return "official_or_organizer"
    if any(host.endswith(d) or d in host for d in GOV_DOMAINS):
        return "government"
    if any(d in host for d in PRESS_DOMAINS):
        return "press_or_directory"
    return "web_unclassified"


@dataclass
class UrlCheck:
    url: str
    status: int | None
    final_url: str | None
    checked_at: str
    error: str | None = None

    @property
    def reachable(self) -> bool:
        return self.status is not None and self.status < 400


def check_urls(
    urls: set[str], cache_path: Path, session: requests.Session | None = None, timeout: int = 15
) -> dict[str, UrlCheck]:
    """HTTP check each URL once per day, cached in CSV so review runs are reproducible."""
    cache: dict[str, UrlCheck] = {}
    if cache_path.exists():
        for row in csv.DictReader(cache_path.open(encoding="utf-8")):
            cache[row["url"]] = UrlCheck(
                row["url"],
                int(row["status"]) if row["status"] else None,
                row["final_url"] or None,
                row["checked_at"],
                row["error"] or None,
            )
    today = datetime.now(UTC).date().isoformat()
    session = session or requests.Session()
    session.headers.setdefault("User-Agent", "islegrid-venue-review/1 (+evidence check)")
    for url in sorted(urls):
        if url in cache and cache[url].checked_at[:10] == today:
            continue
        if urlparse(url).scheme != "https":
            cache[url] = UrlCheck(url, None, None, datetime.now(UTC).isoformat(), "not https")
            continue
        try:
            response = session.get(url, timeout=timeout, allow_redirects=True, stream=True)
            response.close()
            final = response.url if urlparse(response.url).scheme == "https" else None
            cache[url] = UrlCheck(url, response.status_code, final, datetime.now(UTC).isoformat())
        except requests.RequestException as error:
            cache[url] = UrlCheck(
                url, None, None, datetime.now(UTC).isoformat(), type(error).__name__
            )
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    with cache_path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["url", "status", "final_url", "checked_at", "error"])
        for c in cache.values():
            writer.writerow([c.url, c.status or "", c.final_url or "", c.checked_at, c.error or ""])
    return cache


def read_decisions(path: Path | None, today: date) -> tuple[dict[str, dict], list[dict]]:
    if path is None or not path.exists():
        return {}, []
    decisions, rejected = {}, []
    for number, raw in enumerate(csv.DictReader(path.open(encoding="utf-8-sig")), start=2):
        row = {k: (raw.get(k) or "").strip() for k in DECISION_COLUMNS}
        reasons = []
        if row["decision"] not in DECISIONS:
            reasons.append(f"decision must be one of {sorted(DECISIONS)}")
        if not row["reviewer"] or row["reviewer"].lower().startswith(("automated", "claude", "ai")):
            reasons.append("a named human reviewer is required")
        try:
            if date.fromisoformat(row["reviewed_on"]) > today:
                reasons.append("reviewed_on is in the future")
        except ValueError:
            reasons.append("reviewed_on must be YYYY-MM-DD")
        if row["decision"] == "duplicate" and not row["duplicate_of"]:
            reasons.append("duplicate decisions need duplicate_of")
        if row["location_method"] and row["location_method"] not in LOCATION_METHODS:
            reasons.append(f"location_method must be one of {sorted(LOCATION_METHODS)}")
        if reasons or not row["candidate_id"]:
            rejected.append(
                {
                    "row": number,
                    "candidate_id": row["candidate_id"],
                    "reasons": reasons or ["candidate_id required"],
                }
            )
            continue
        decisions[row["candidate_id"]] = row
    return decisions, rejected


def _osm_date(snapshot_url: str) -> str | None:
    match = re.search(r"-(\d{2})(\d{2})(\d{2})\.osm\.pbf", snapshot_url or "")
    return f"20{match[1]}-{match[2]}-{match[3]}" if match else None


def evidence_ledger(
    candidates: gpd.GeoDataFrame,
    manual: pd.DataFrame,
    url_checks: dict[str, UrlCheck],
    snapshot_url: str,
) -> pd.DataFrame:
    rows = []
    snapshot_date = _osm_date(snapshot_url)
    by_record = manual.set_index("record_id") if len(manual) else pd.DataFrame()
    for c in candidates.itertuples():
        for ref in str(c.source_refs).split(";"):
            if ref.startswith("manual:"):
                continue
            for field in ("name", "category", "location"):
                rows.append(
                    {
                        "candidate_id": c.candidate_id,
                        "field": field,
                        "value": {
                            "name": c.name,
                            "category": c.category,
                            "location": f"{c.longitude:.6f},{c.latitude:.6f}",
                        }[field],
                        "source_type": "osm_feature",
                        "source_ref": f"https://www.openstreetmap.org/{ref}",
                        "source_date": snapshot_date,
                        "method": "OpenStreetMap tags in Geofabrik extract",
                        "reviewer": AUTOMATED,
                        "licence": "ODbL 1.0",
                        "coordinate_accuracy": "OSM-mapped; accuracy not stated"
                        if field == "location"
                        else None,
                        "limitations": "Crowd-sourced; not proof of current operation",
                        "reachable": None,
                    }
                )
        record_id = getattr(c, "manual_record_id", None)
        if record_id and record_id in getattr(by_record, "index", []):
            m = by_record.loc[record_id]
            for url in {
                u
                for u in (m.get("evidence_url"), m.get("official_url"))
                if isinstance(u, str) and u
            }:
                check = url_checks.get(url)
                rows.append(
                    {
                        "candidate_id": c.candidate_id,
                        "field": "operating_status",
                        "value": m.get("evidence_summary") or m.get("verification_status"),
                        "source_type": source_type(url, m.get("official_url")),
                        "source_ref": url,
                        "source_date": m.get("last_verified_on"),
                        "method": m.get("source_description") or "manual record",
                        "reviewer": m.get("verified_by"),
                        "licence": "facts cited; text not reused",
                        "coordinate_accuracy": None,
                        "limitations": "Automated web research; needs human confirmation"
                        if str(m.get("verified_by", "")).lower().startswith("automated")
                        else None,
                        "reachable": None if check is None else check.reachable,
                    }
                )
    return pd.DataFrame(rows)


def review(
    build_dir: Path,
    manual_path: Path | None,
    decisions_path: Path | None,
    url_checks: dict[str, UrlCheck],
    today: date,
    projected_crs: str = "EPSG:3448",
):
    gpkg = next(build_dir.glob("*_venues.gpkg"))
    candidates = pyogrio.read_dataframe(gpkg, layer="venue_candidates")
    lineage = json.loads((build_dir / "lineage.json").read_text())
    merges = (
        pyogrio.read_dataframe(gpkg, layer="merge_review")
        if "merge_review" in {n for n, _ in pyogrio.list_layers(gpkg)}
        else gpd.GeoDataFrame()
    )
    manual = (
        pd.read_csv(manual_path, dtype=str)
        if manual_path and manual_path.exists()
        else pd.DataFrame(columns=[*MANUAL_COLUMNS, "evidence_url", "evidence_summary"])
    )
    decisions, rejected_decisions = read_decisions(decisions_path, today)
    ledger = evidence_ledger(
        candidates, manual, url_checks, lineage["raw_manifest"]["download_url"]
    )

    layers = {n for n, _ in pyogrio.list_layers(gpkg)}
    osm_by_candidate: dict[str, list] = {}
    if "osm_source_points" in layers:
        for p in pyogrio.read_dataframe(gpkg, layer="osm_source_points").itertuples():
            osm_by_candidate.setdefault(p.candidate_id, []).append(p.geometry)
    in_merge = (
        {r for p in merges.itertuples() for r in (p.left_ref, p.right_ref)}
        if len(merges)
        else set()
    )
    manual_idx = manual.set_index("record_id") if len(manual) else None
    rows = []
    for c in candidates.itertuples():
        refs = str(c.source_refs).split(";")
        flags = []
        if not c.name or not distinctive(c.name, frozenset({"bar", "pub", "lounge", "club"})):
            flags.append("ambiguous_name")
        if in_merge & set(refs):
            flags.append("possible_duplicate")
        review_flags = str(c.review_flags or "")
        if "possible_closure_or_damage" in review_flags:
            flags.append("stale_or_damaged_status")
        check_date = c.osm_check_date
        if (
            isinstance(check_date, str)
            and check_date[:4].isdigit()
            and int(check_date[:4]) < today.year - STALE_OSM_CHECK_YEARS
        ):
            flags.append("stale_osm_check_date")
        if c.last_verified_on and (today - date.fromisoformat(c.last_verified_on)) > timedelta(
            days=MAX_VERIFICATION_AGE_DAYS
        ):
            flags.append("stale_verification")
        if not any(not r.startswith("manual:") for r in refs) and c.manual_record_id is None:
            flags.append("missing_provenance")
        if "confirm_entertainment_use" in review_flags:
            flags.append("confirm_entertainment_use")
        evidence = ledger[ledger.candidate_id == c.candidate_id] if len(ledger) else ledger
        non_osm = evidence[evidence.source_type != "osm_feature"] if len(evidence) else evidence
        unreachable = non_osm[non_osm.reachable == False] if len(non_osm) else non_osm  # noqa: E712
        if len(unreachable):
            flags.append("source_unreachable")
        if c.manual_record_id and manual_idx is not None and c.manual_record_id in manual_idx.index:
            m = manual_idx.loc[c.manual_record_id]
            if str(m.get("verified_by", "")).lower().startswith("automated"):
                flags.append("automated_evidence_only")
            if isinstance(m.get("longitude"), str) and m.get("longitude"):
                if "openstreetmap" in str(m.get("source_description", "")).lower():
                    flags.append("coordinates_copied_from_osm_unconfirmed")
                osm_pts = osm_by_candidate.get(c.candidate_id, [])
                if osm_pts:
                    here = gpd.GeoSeries([c.geometry], crs=candidates.crs).to_crs(projected_crs)
                    there = gpd.GeoSeries(osm_pts, crs=candidates.crs).to_crs(projected_crs)
                    if float(there.distance(here.iloc[0]).min()) > CONFLICT_DISTANCE_M:
                        flags.append("conflicting_coordinates")
        decision = decisions.get(c.candidate_id)
        reachable_evidence = int((non_osm.reachable == True).sum()) if len(non_osm) else 0  # noqa: E712
        blocked = []
        if decision and decision["decision"] == "approve":
            if reachable_evidence == 0 and decision["location_method"] != "field_gnss":
                blocked.append(
                    "no reachable official/organizer/press evidence or field observation"
                )
            if not decision["location_method"]:
                blocked.append("location_method not recorded")
            if {"possible_duplicate", "stale_or_damaged_status", "ambiguous_name"} & set(flags):
                blocked.append(
                    "unresolved flags: "
                    + ",".join(
                        sorted(
                            {"possible_duplicate", "stale_or_damaged_status", "ambiguous_name"}
                            & set(flags)
                        )
                    )
                )
        if decision and decision["decision"] == "approve" and not blocked:
            status = "approved"
        elif decision and decision["decision"] == "reject":
            status = "rejected"
        elif decision and decision["decision"] == "duplicate":
            status = "duplicate"
        elif decision:
            status = "pending_human_review"
        else:
            status = None
        auto_status, confidence, reasons = auto_assess(c, flags, reachable_evidence)
        if status is None:
            status = auto_status
        rows.append(
            {
                "candidate_id": c.candidate_id,
                "name": c.name,
                "category": c.category,
                "relevance": c.relevance,
                "longitude": c.longitude,
                "latitude": c.latitude,
                "source_refs": c.source_refs,
                "osm_urls": c.osm_urls,
                "review_status": status,
                "review_flags": ";".join(flags) or None,
                "approval_blocked": "; ".join(blocked) or None,
                "evidence_rows": len(evidence),
                "non_osm_evidence": len(non_osm),
                "reachable_non_osm_evidence": reachable_evidence,
                "duplicate_of": decision["duplicate_of"] if decision else None,
                "reviewer": decision["reviewer"] if decision else None,
                "reviewed_on": decision["reviewed_on"] if decision else None,
                "location_method": decision["location_method"]
                if decision
                else ("osm_feature" if c.osm_urls else "manual_record"),
                "coordinate_accuracy_m": decision["coordinate_accuracy_m"]
                if decision
                else (OSM_POINT_ACCURACY_M if c.osm_urls else None),
                "verification_confidence": confidence,
                "verification_method": "human review"
                if status in {"approved", "rejected", "duplicate"}
                else AUTO_METHOD,
                "verification_reasons": "; ".join(reasons) or None,
                "verification_label": {
                    "approved": "human-approved",
                    "auto_verified": "automatically verified (source-backed)",
                }.get(status, "unverified"),
                "collected_on": today.isoformat(),
                "last_verified_on": c.last_verified_on,
                "licence": "ODbL 1.0 (OSM-derived)" if c.osm_urls else "see evidence ledger",
                "restricted": True,
                "geometry": c.geometry,
            }
        )
    queue = gpd.GeoDataFrame(rows, geometry="geometry", crs=candidates.crs)
    proposals = merges.copy() if len(merges) else gpd.GeoDataFrame()
    if len(proposals):
        proposals["proposal"] = "merge_review: keep both source IDs; human decision required"
    return queue, ledger, proposals, rejected_decisions


def write_outputs(out: Path, queue, ledger, proposals, rejected_decisions, meta: dict) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    gpkg = out / "venue_review_queue.gpkg"
    pyogrio.write_dataframe(queue, gpkg, layer="review_queue")
    if len(proposals):
        pyogrio.write_dataframe(proposals, gpkg, layer="merge_proposals")
    pd.DataFrame(queue.drop(columns="geometry")).to_csv(out / "venue_review_queue.csv", index=False)
    accepted = queue[queue.review_status.isin(["approved", "auto_verified"])]
    if len(accepted):
        pyogrio.write_dataframe(accepted, out / "verified_venues.gpkg", layer="verified_venues")
        accepted.to_file(out / "verified_venues.geojson", driver="GeoJSON")
    (out.parent / "LATEST").write_text(out.name + "\n")
    ledger.to_csv(out / "evidence_ledger.csv", index=False)
    counts = queue.review_status.value_counts().reindex(STATUSES, fill_value=0).to_dict()
    flags = pd.Series([f for v in queue.review_flags.dropna() for f in v.split(";")]).value_counts()
    report = {
        **meta,
        "restricted": True,
        "counts": {k: int(v) for k, v in counts.items()},
        "flags": {k: int(v) for k, v in flags.items()},
        "merge_proposals": len(proposals),
        "rejected_decision_rows": rejected_decisions,
        "policy": [
            "Records scoring >= 0.7 with no conflicts are `auto_verified` (source-backed), "
            "labeled as automated, never as human-approved.",
            "Coordinate, duplicate and status conflicts go to `needs_human_review`; weak or "
            "unprovenanced records stay `candidate` and are never presented as verified.",
            "Human approval (named reviewer) still overrides and is required for commercial "
            "release and safety-critical layouts.",
            "Unreachable sources are recorded as unreachable, not as verification.",
            "Capacity, prices, parking, gates, accessibility and exits are never inferred.",
            "Candidates stay restricted; only approved and auto_verified records are exported.",
        ],
    }
    (out / "review_report.json").write_text(json.dumps(report, indent=2, default=str))
    lines = [
        f"# Venue verification review ({meta['country']})",
        "",
        "Candidates are restricted. Only approved and auto_verified records are exported "
        "(`verified_venues.*`).",
        "",
        "| Status | Records |",
        "| --- | ---: |",
    ]
    lines += [f"| {k} | {v} |" for k, v in report["counts"].items()]
    lines += ["", "| Flag | Records |", "| --- | ---: |"]
    lines += [f"| {k} | {v} |" for k, v in report["flags"].items()]
    lines += ["", f"Merge proposals awaiting decision: {len(proposals)}", "", "## Policy", ""]
    lines += [f"- {p}" for p in report["policy"]]
    (out / "review_report.md").write_text("\n".join(lines) + "\n")
    return report


def geometry_conflicts(queue: gpd.GeoDataFrame, projected_crs: str) -> int:
    """Count queue rows whose point falls on another candidate's exact location (QA helper)."""
    projected = queue.to_crs(projected_crs)
    tree = shapely.STRtree(projected.geometry.values)
    left, right = tree.query(projected.geometry.values, predicate="dwithin", distance=1.0)
    return int(sum(1 for a, b in zip(left, right, strict=True) if a < b))
