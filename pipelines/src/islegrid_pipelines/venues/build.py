"""Build a country's venue-candidate repository from an OSM extract and manual records."""

from __future__ import annotations

import hashlib
import json
import shutil
import uuid
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path

import geopandas as gpd
import pandas as pd
import pyogrio
import requests
import shapely

from ..ingest.acquire import (
    AcquisitionError,
    Area,
    Manifest,
    acquire,
    latest_manifest,
    raw_root,
    verify_raw,
)
from ..ingest.catalog import Source
from . import VENUE_PIPELINE_VERSION
from .config import Classification, CountryEntry, Extract, Registry
from .dedupe import Pair, cluster, find_pairs
from .manual import ManualRecord, Rejection, read_decisions, read_manual_records
from .osm import classify, country_boundary, osm_url, read_extract

WGS84 = "EPSG:4326"
VENUE_NAMESPACE = uuid.UUID("5d7c51f1-9a0a-5c2b-9f6e-3e0b8c7a2d41")
NAME_TAGS = ("name", "official_name", "name:en")
GEOBOUNDARIES_API = "https://www.geoboundaries.org/api/current/gbOpen/{iso3}/ADM0/"
GEOBOUNDARIES_SOURCE = "geoboundaries-adm0"


# Acquisition ---------------------------------------------------------------------------------


def extract_source(extract: Extract) -> Source:
    return Source(
        key=f"osm-{extract.id}",
        title=f"OpenStreetMap extract {extract.id}",
        format="osm_pbf",
        data_kind="observed",
        url=extract.url,
        landing_page=extract.landing_page,
        license=extract.license,
        license_url=extract.license_url,
        attribution=extract.attribution,
        coverage=f"Geofabrik extract area '{extract.area}'",
        reference_period="Snapshot resolved at acquisition (see download_url)",
        observed_at=None,
        limitations=(
            "Crowd-sourced; completeness, names and tags vary by area.",
            "A tag match makes a feature a candidate, not a confirmed venue.",
        ),
        method="Geofabrik OpenStreetMap extract",
        max_bytes=extract.max_bytes,
        layers=(),
    )


def fetch_published_md5(session: requests.Session, url: str) -> str | None:
    """Geofabrik publishes `<file>.md5`; absence is tolerated, a mismatch is not."""
    try:
        response = session.get(f"{url}.md5", timeout=(15, 30))
        if response.status_code != 200:
            return None
        token = response.text.split()[0].lower() if response.text.split() else ""
        return token if len(token) == 32 and all(c in "0123456789abcdef" for c in token) else None
    except requests.RequestException:
        return None


def acquire_extract(
    extract: Extract,
    data_dir: Path,
    refresh: bool,
    session: requests.Session | None = None,
) -> tuple[Manifest, Path]:
    from ..ingest.acquire import _session

    session = session or _session()
    source = extract_source(extract)
    area = Area(extract.area)
    existing = latest_manifest(data_dir, source, area)
    if refresh or existing is None:
        published = fetch_published_md5(session, extract.url)
        manifest, _ = acquire(source, area, data_dir, session=session, refresh=True)
        if published and manifest.md5 != published:
            raise AcquisitionError(
                f"{extract.id}: MD5 {manifest.md5} differs from published {published}; "
                "the snapshot probably changed during download, retry with --refresh"
            )
    else:
        manifest = existing
    directory = raw_root(data_dir, source, area) / manifest.sha256[:16]
    return manifest, verify_raw(manifest, directory)


def _geoboundaries_source(iso3: str, meta: dict | None, url: str = "") -> Source:
    meta = meta or {}
    return Source(
        key=GEOBOUNDARIES_SOURCE,
        title=f"geoBoundaries gbOpen {iso3} ADM0",
        format="geojson",
        data_kind="observed",
        url=url,
        landing_page=GEOBOUNDARIES_API.format(iso3=iso3),
        license=meta.get("boundaryLicense") or "unknown",
        license_url=meta.get("licenseSource") or GEOBOUNDARIES_API.format(iso3=iso3),
        attribution=f"geoBoundaries (gbOpen); source: {meta.get('boundarySource', 'unknown')}",
        coverage=f"{iso3} national outline",
        reference_period=f"boundaryYearRepresented {meta.get('boundaryYearRepresented')}",
        observed_at=None,
        limitations=("Used only to assign OSM features to a country.",),
        method="geoBoundaries gbOpen ADM0 as published",
        max_bytes=100_000_000,
        layers=(),
    )


def geoboundaries_adm0(
    entry: CountryEntry, data_dir: Path, refresh: bool, session: requests.Session | None = None
):
    """Fallback national outline; license and URL come from the geoBoundaries API."""
    from ..ingest.acquire import _session

    country = entry.country
    area = Area(country.iso2.lower(), country.iso2, country.iso3)
    manifest = latest_manifest(data_dir, _geoboundaries_source(country.iso3, None), area)
    if refresh or manifest is None:
        session = session or _session()
        response = session.get(GEOBOUNDARIES_API.format(iso3=country.iso3), timeout=(15, 60))
        response.raise_for_status()
        meta = response.json()
        url = meta.get("gjDownloadURL", "")
        if not url.startswith("https://") or not meta.get("boundaryLicense"):
            raise AcquisitionError(f"{country.iso3}: geoBoundaries metadata lacks URL/license")
        source = _geoboundaries_source(country.iso3, meta, url)
        manifest, _ = acquire(source, area, data_dir, session=session, refresh=True)
    directory = raw_root(data_dir, _geoboundaries_source(country.iso3, None), area)
    path = verify_raw(manifest, directory / manifest.sha256[:16])
    outline = pyogrio.read_dataframe(path).to_crs(WGS84)
    geometry = shapely.make_valid(shapely.union_all(outline.geometry.values))
    info = {
        "boundary_source": manifest.download_url,
        "boundary_license": manifest.license,
        "boundary_attribution": manifest.attribution,
        "boundary_sha256": manifest.sha256,
        "boundary_acquired_at": manifest.acquired_at,
    }
    return geometry, info


# Extraction cache ----------------------------------------------------------------------------


def _rules_digest(classification: Classification) -> str:
    payload = json.dumps(
        [(r.id, sorted(r.match.items()), r.include) for r in classification.rules], default=list
    )
    return hashlib.sha256(payload.encode()).hexdigest()[:8]


def extracted_features(
    extract: Extract,
    manifest: Manifest,
    raw_path: Path,
    classification: Classification,
    data_dir: Path,
) -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame]:
    """Read candidates and boundaries once per extract snapshot and rule set."""
    directory = (
        data_dir
        / "processed"
        / "observed"
        / extract.area
        / "venue-extract"
        / f"{manifest.sha256[:16]}-r{_rules_digest(classification)}-p{VENUE_PIPELINE_VERSION}"
    )
    path = directory / "extract.gpkg"
    if not path.exists():
        features, boundaries = read_extract(str(raw_path), classification)
        staging = directory.with_name(f".{directory.name}.partial")
        shutil.rmtree(staging, ignore_errors=True)
        staging.mkdir(parents=True)
        frame = gpd.GeoDataFrame(
            features.drop(columns="geometry").assign(
                tags=features["tags"].map(lambda t: json.dumps(t, sort_keys=True))
            ),
            geometry=gpd.GeoSeries(features["geometry"].values, crs=WGS84),
            crs=WGS84,
        )
        pyogrio.write_dataframe(frame, staging / "extract.gpkg", layer="features")
        pyogrio.write_dataframe(
            boundaries, staging / "extract.gpkg", layer="boundaries", append=True
        )
        staging.rename(directory)
    features = pyogrio.read_dataframe(path, layer="features")
    features["tags"] = features["tags"].map(json.loads)
    boundaries = pyogrio.read_dataframe(path, layer="boundaries")
    return features, boundaries


# Country build -------------------------------------------------------------------------------


@dataclass
class BuildResult:
    entry: CountryEntry
    directory: Path
    candidates: gpd.GeoDataFrame
    queue: gpd.GeoDataFrame
    review: pd.DataFrame
    report: dict
    rejections: list[Rejection] = field(default_factory=list)


def _first(tags: dict, keys) -> tuple[str | None, str | None]:
    for key in keys:
        value = tags.get(key)
        if value and value.strip():
            return value.strip(), key
    return None, None


def _lifecycle(tags: dict, prefixes: tuple[str, ...]) -> list[str]:
    return sorted(key for key in tags if any(key.startswith(prefix) for prefix in prefixes))


def candidate_id(iso2: str, member_refs: list[str]) -> str:
    osm = sorted(ref for ref in member_refs if not ref.startswith("manual:"))
    anchor = osm[0] if osm else sorted(member_refs)[0]
    return str(uuid.uuid5(VENUE_NAMESPACE, f"{iso2}:{anchor}"))


def build_country(
    entry: CountryEntry,
    registry: Registry,
    classification: Classification,
    features: gpd.GeoDataFrame,
    boundaries: gpd.GeoDataFrame,
    manifest: Manifest,
    manual_path: Path | None,
    decisions_path: Path | None,
    today: date,
    fallback: tuple | None = None,
) -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame, pd.DataFrame, dict, list[Rejection], object]:
    iso2 = entry.country.iso2
    shared = len(registry.sharing(entry.extract)) > 1
    boundary, refs = country_boundary(boundaries, iso2)
    info = {"boundary_source": refs and f"OpenStreetMap {refs}", "boundary_license": "ODbL 1.0"}
    crs = entry.projected_crs
    if entry.boundary == "geoboundaries":
        if fallback is None:
            raise AcquisitionError(f"{iso2}: geoBoundaries outline was not acquired")
        outline, info = fallback
        crs = crs or gpd.GeoSeries([outline], crs=WGS84).estimate_utm_crs().to_string()
        widened = gpd.GeoSeries([outline], crs=WGS84).to_crs(crs)
        widened = widened.buffer(entry.boundary_buffer_m).to_crs(WGS84).iloc[0]
        others = boundaries[boundaries.iso2 != iso2].geometry.values
        if len(others):
            widened = widened.difference(shapely.union_all(others))
        boundary = shapely.make_valid(widened)
        assignment = f"geoboundaries_adm0_buffer_{entry.boundary_buffer_m:g}m"
    elif boundary is None and shared:
        raise AcquisitionError(
            f"{iso2}: no OSM national boundary with ISO3166-1 tags in shared extract "
            f"{entry.extract}; features cannot be assigned without guessing. Configure "
            'boundary = "geoboundaries" for this country after review.'
        )
    else:
        assignment = "osm_boundary" if boundary is not None else "extract_coverage"
        if boundary is None:
            info = {"boundary_source": None, "boundary_license": None}

    # Representative points: nodes as-is; areas use a point guaranteed inside the polygon.
    geoms = features.geometry.values
    points = [g if g.geom_type == "Point" else g.point_on_surface() for g in geoms]
    features = features.assign(point=points)
    if boundary is not None:
        shapely.prepare(boundary)
        inside = shapely.intersects(boundary, features["point"].values)
        features = features[inside].reset_index(drop=True)

    categories = {rule.category for rule in classification.rules}
    manual, rejections = read_manual_records(manual_path, categories, boundary, today)
    decisions, decision_rejections = read_decisions(decisions_path, today)
    rejections += decision_rejections

    if crs is None:
        sample = gpd.GeoSeries(
            [boundary] if boundary is not None else list(features["point"]), crs=WGS84
        )
        crs = sample.estimate_utm_crs().to_string()

    rows = []
    for record in features.to_dict("records"):
        tags = record["tags"]
        match = classify(tags, classification.included)
        name, name_tag = _first(tags, NAME_TAGS)
        rows.append(
            {
                "ref": record["source_ref"],
                "origin": "osm",
                "name": name,
                "name_tag": name_tag,
                "category": match.primary.category,
                "group": match.primary.group,
                "relevance": match.primary.relevance,
                "matched_rules": ";".join(rule.id for rule in match.matched),
                "tags": tags,
                "geometry": record["geometry"],
                "point": record["point"],
                "manual": None,
            }
        )
    osm_refs = {row["ref"] for row in rows}
    forced, flags_by_ref = {}, {}
    for record in manual:
        rule_group = classification.category_group(record.category) if record.category else None
        if record.osm_ref and record.osm_ref not in osm_refs:
            flags_by_ref.setdefault(record.ref, []).append("osm_ref_not_found_in_extract")
        if record.osm_ref and record.osm_ref in osm_refs:
            forced[record.ref] = record.osm_ref
        if record.point is None and not (record.osm_ref and record.osm_ref in osm_refs):
            continue  # nothing to place; reported as unlinked below
        rows.append(
            {
                "ref": record.ref,
                "origin": "manual",
                "name": record.name,
                "name_tag": "manual" if record.name else None,
                "category": record.category,
                "group": rule_group,
                "relevance": None,
                "matched_rules": "",
                "tags": {},
                "geometry": record.point,
                "point": record.point,
                "manual": record,
            }
        )
    frame = pd.DataFrame(rows)
    if frame.empty:
        frame = pd.DataFrame(columns=["ref", "origin", "name", "group", "geometry", "point"])
    refs = list(frame["ref"])
    # Distances use footprints where available, in a metric CRS.
    located = frame[frame["geometry"].notna()]
    projected = gpd.GeoSeries(list(located["geometry"]), crs=WGS84).to_crs(crs).values
    pairs = find_pairs(
        list(located["ref"]),
        list(located["name"]),
        list(located["group"]),
        projected,
        classification.dedupe,
    )
    all_decisions = dict(decisions)
    for manual_ref, osm_ref in forced.items():
        all_decisions["|".join(sorted((manual_ref, osm_ref)))] = "same"
    roots, pending = cluster(refs, pairs, all_decisions)
    pending_refs = {ref for pair in pending for ref in (pair.left, pair.right)}

    by_root: dict[str, list[dict]] = {}
    for row in frame.to_dict("records"):
        by_root.setdefault(roots[row["ref"]], []).append(row)

    candidates = []
    max_age = timedelta(days=registry.max_verification_age_days)
    for members in by_root.values():
        candidates.append(
            _compose(members, iso2, classification, pending_refs, flags_by_ref, today, max_age)
        )
    candidates_frame = (
        gpd.GeoDataFrame(candidates, geometry=[c.pop("_point") for c in candidates], crs=WGS84)
        if candidates
        else gpd.GeoDataFrame(columns=["candidate_id"], geometry=[], crs=WGS84)
    )
    if not candidates_frame.empty:
        candidates_frame = candidates_frame.sort_values(
            ["relevance_rank", "name", "candidate_id"], na_position="last"
        ).reset_index(drop=True)
    review = _review_frame(pending, frame, roots, candidates_frame)
    unlinked = [r.record_id for r in manual if r.point is None and r.osm_ref not in osm_refs]
    context = {
        "assignment": assignment,
        "projected_crs": crs,
        "boundary": boundary,
        "features_in_country": len(features),
        "auto_pairs": sum(1 for p in pairs if p.outcome == "auto"),
        "review_pairs": len(pending),
        "manual_valid": len(manual),
        "manual_unlinked_without_location": unlinked,
        "decisions": len(decisions),
        "frame": frame,
        "boundary_info": info,
        # Unbuffered outline for the database country row; `boundary` may be widened.
        "country_geometry": fallback[0] if entry.boundary == "geoboundaries" else boundary,
    }
    return candidates_frame, _queue(candidates_frame), review, context, rejections, boundary


def _compose(members, iso2, classification, pending_refs, flags_by_ref, today, max_age) -> dict:
    osm = sorted((m for m in members if m["origin"] == "osm"), key=_representative_rank)
    manuals = sorted(
        (m["manual"] for m in members if m["origin"] == "manual"),
        key=lambda r: (r.last_verified_on or date.min, r.record_id),
        reverse=True,
    )
    governing: ManualRecord | None = manuals[0] if manuals else None
    rep = osm[0] if osm else None
    refs = [m["ref"] for m in members]
    flags = []
    if governing and governing.name:
        name, name_source = governing.name, "manual"
    elif rep and rep["name"]:
        name, name_source = rep["name"], f"osm:{rep['name_tag']}"
    else:
        name, name_source = None, None
        flags.append("no_name")
    if governing and governing.point is not None:
        point, location_method = governing.point, "manual"
    elif rep is not None:
        point = rep["point"]
        location_method = (
            "osm_node"
            if rep["ref"].startswith("node/")
            else (f"osm_{rep['ref'].split('/')[0]}_point_on_surface")
        )
    else:  # pragma: no cover - manual rows without location are never clustered
        raise ValueError("candidate without location")
    category = (governing.category if governing and governing.category else None) or (
        rep["category"] if rep else None
    )
    relevance = rep["relevance"] if rep else None
    if relevance == "possible":
        flags.append("confirm_entertainment_use")
    rules = sorted({rule for m in osm for rule in m["matched_rules"].split(";") if rule})
    tags = rep["tags"] if rep else {}
    lifecycle = sorted(
        {k for m in osm for k in _lifecycle(m["tags"], classification.lifecycle_flags)}
    )
    if lifecycle:
        flags.append("possible_closure_or_damage")
    if any(ref in pending_refs for ref in refs):
        flags.append("merge_review_pending")
    for ref in refs:
        flags += flags_by_ref.get(ref, [])
    if len(manuals) > 1:
        flags.append("multiple_manual_records")
    status = governing.verification_status if governing else "unverified"
    verified_on = governing.last_verified_on if governing else None
    stale = bool(status == "verified" and verified_on and today - verified_on > max_age)
    if stale:
        flags.append("verification_stale")
    if status in {"unverified", "disputed"}:
        flags.append(f"verification_{status}")
    # Policy: only a named human reviewer can verify; automated checks never count as approval.
    human_verified = bool(
        governing
        and status == "verified"
        and governing.verified_by
        and not governing.verified_by.lower().startswith("automated")
    )
    if status == "verified" and not human_verified:
        flags.append("automated_verification_only")
    retain = classification.retain_tags
    website, _ = _first(tags, ("website", "contact:website", "url"))
    names = {m["name"] for m in members if m["name"]} - {name}
    return {
        "candidate_id": candidate_id(iso2, refs),
        "country_iso2": iso2,
        "name": name,
        "name_source": name_source,
        "alt_names": ";".join(sorted(names)) or None,
        "category": category,
        "category_group": classification.category_group(category) if category else None,
        "relevance": relevance or ("manual" if governing else None),
        "relevance_rank": {"core": 0, "possible": 1}.get(relevance, 2),
        "matched_rules": ";".join(rules) or None,
        "longitude": round(point.x, 7),
        "latitude": round(point.y, 7),
        "location_method": location_method,
        "record_origin": "+".join(sorted({m["origin"] for m in members})),
        "member_count": len(members),
        "source_refs": ";".join(sorted(refs)),
        "osm_urls": ";".join(osm_url(m["ref"]) for m in osm) or None,
        "osm_website": website,
        "osm_capacity": tags.get("capacity"),
        "osm_opening_hours": tags.get("opening_hours"),
        "osm_operator": tags.get("operator"),
        "osm_wikidata": tags.get("wikidata"),
        "osm_check_date": tags.get("check_date"),
        "addr_housenumber": tags.get("addr:housenumber"),
        "addr_street": tags.get("addr:street"),
        "addr_city": tags.get("addr:city"),
        "addr_postcode": tags.get("addr:postcode"),
        "osm_tags": json.dumps({k: tags[k] for k in retain if k in tags}, sort_keys=True)
        if tags
        else None,
        "lifecycle_tags": ";".join(lifecycle) or None,
        "review_flags": ";".join(dict.fromkeys(flags)) or None,
        "verification_status": status,
        "last_verified_on": verified_on.isoformat() if verified_on else None,
        "official_url": governing.official_url if governing else None,
        "verified_capacity": governing.capacity
        if governing and status == "verified" and governing.capacity is not None
        else None,
        "capacity_source_url": governing.capacity_source_url if governing else None,
        "manual_record_id": governing.record_id if governing else None,
        "human_verified": human_verified,
        "data_kind": "observed",
        "classification": "candidate (tag rule match)" if osm else "manually collected",
        "_point": point,
    }


def _representative_rank(member: dict):
    return (
        member["name"] is None,
        -len(member["tags"]),
        0 if member["ref"].startswith("node/") else 1,
        member["ref"],
    )


def _queue(candidates: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Candidates still needing a human decision, highest-value first."""
    if candidates.empty:
        return candidates.copy()
    status = candidates["verification_status"]
    flags = candidates["review_flags"].fillna("")
    needs = ~status.isin(["verified", "closed", "not_a_venue"]) | flags.str.contains(
        "verification_stale|merge_review_pending|multiple_manual_records|automated_verification_only"
    )
    queue = candidates[needs].copy()
    named = queue["name"].notna()
    queue["priority"] = 3
    queue.loc[(queue.relevance == "core") & named, "priority"] = 1
    queue.loc[
        ((queue.relevance == "core") & ~named) | ((queue.relevance == "possible") & named),
        "priority",
    ] = 2
    queue["suggested_record_id"] = queue["country_iso2"] + "-" + queue["candidate_id"].str[:8]
    queue["osm_ref"] = queue["source_refs"].map(
        lambda refs: next((r for r in refs.split(";") if not r.startswith("manual:")), None)
    )
    return queue.sort_values(["priority", "name", "candidate_id"], na_position="last")


def _review_frame(pending: list[Pair], frame: pd.DataFrame, roots, candidates) -> pd.DataFrame:
    if not pending:
        return pd.DataFrame(
            columns=[
                "left_ref",
                "right_ref",
                "left_name",
                "right_name",
                "left_category",
                "right_category",
                "distance_m",
                "name_similarity",
                "reason",
                "left_url",
                "right_url",
                "decision",
                "decided_by",
                "decided_on",
                "notes",
            ]
        )
    lookup = frame.set_index("ref")
    rows = []
    for pair in pending:
        left, right = lookup.loc[pair.left], lookup.loc[pair.right]
        rows.append(
            {
                "left_ref": pair.left,
                "right_ref": pair.right,
                "left_name": left["name"],
                "right_name": right["name"],
                "left_category": left["category"],
                "right_category": right["category"],
                "distance_m": pair.distance_m,
                "name_similarity": pair.similarity,
                "reason": pair.reason,
                "left_url": osm_url(pair.left) if not pair.left.startswith("manual:") else None,
                "right_url": osm_url(pair.right) if not pair.right.startswith("manual:") else None,
                "decision": None,
                "decided_by": None,
                "decided_on": None,
                "notes": None,
                "_line": shapely.LineString([left["point"], right["point"]]),
            }
        )
    return pd.DataFrame(rows)
