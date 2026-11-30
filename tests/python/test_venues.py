"""Behavior tests for the venue candidate repository (synthetic OSM fixture only)."""

from __future__ import annotations

import json
import os
from datetime import date
from pathlib import Path

import pandas as pd
import pyogrio
import pytest
from islegrid_pipelines.ingest.postgis import LoadError, resolve_local_database_url
from islegrid_pipelines.venues.config import (
    ConfigError,
    load_classification,
    load_registry,
    parse_classification,
)
from islegrid_pipelines.venues.dedupe import Pair, cluster, name_similarity
from islegrid_pipelines.venues.load import approved_records, load_country
from islegrid_pipelines.venues.manual import (
    DECISION_COLUMNS,
    MANUAL_COLUMNS,
    read_decisions,
    read_manual_records,
)
from islegrid_pipelines.venues.osm import classify, parse_other_tags
from islegrid_pipelines.venues.pipeline import run_country
from shapely.geometry import Polygon
from venue_support import (
    EXTRACT_URL,
    JM_SQUARE,
    at,
    extract_session,
    osm_xml,
    registry_toml,
    write_csv,
)

ROOT = Path(__file__).resolve().parents[2]
CLASSIFICATION = ROOT / "pipelines/venues/classification.toml"
TODAY = date(2026, 11, 30)


@pytest.fixture(scope="module")
def classification():
    return load_classification(CLASSIFICATION)


def registry(tmp_path: Path, approved: bool = False, cu_geoboundaries: bool = False):
    path = tmp_path / "registry.toml"
    path.write_text(registry_toml(approved, cu_geoboundaries), encoding="utf-8")
    return load_registry(path)


def build(
    tmp_path,
    classification,
    code="JM",
    approved=False,
    session=None,
    cu_geoboundaries=False,
    **kwargs,
):
    reg = registry(tmp_path, approved, cu_geoboundaries)
    return run_country(
        reg.country(code),
        reg,
        classification,
        CLASSIFICATION,
        tmp_path / "data",
        session=session or extract_session(),
        today=TODAY,
        **kwargs,
    )


# Configuration ------------------------------------------------------------------------------


def test_repository_configs_cover_the_caribbean_and_start_pending(classification) -> None:
    reg = load_registry(ROOT / "pipelines/venues/caribbean.toml")
    codes = {entry.country.iso2 for entry in reg.countries}
    assert len(codes) == 32 and {"JM", "TT", "BB", "SX", "MF", "PR", "BM"} <= codes
    assert all(entry.approval.status == "pending" for entry in reg.countries)
    assert reg.country("BMU").extract is None
    assert {e.country.iso2 for e in reg.sharing("geofabrik-haiti-and-domrep")} == {"HT", "DO"}
    assert all(extract.url.startswith("https://") for extract in reg.extracts.values())
    assert {"phone", "email"}.isdisjoint(classification.retain_tags)
    included = {rule.category for rule in classification.included}
    assert {"nightclub", "bar", "pub", "event_venue", "music_venue", "theatre"} <= included
    assert {"community_centre", "stadium"} <= included
    assert "restaurant" not in included


def test_classification_rejects_personal_contacts_and_inverted_thresholds() -> None:
    import tomllib

    data = tomllib.loads(CLASSIFICATION.read_text())
    data["retain_tags"] = [*data["retain_tags"], "phone"]
    with pytest.raises(ConfigError, match="personal contact"):
        parse_classification(data)
    data = tomllib.loads(CLASSIFICATION.read_text())
    data["dedupe"]["review_name_similarity"] = 0.99
    with pytest.raises(ConfigError, match="review similarity"):
        parse_classification(data)


def test_other_tags_parsing_and_multi_value_classification(classification) -> None:
    tags = parse_other_tags('"amenity"=>"bar;restaurant","name"=>"Say \\"Hi\\" Bar"')
    assert tags == {"amenity": "bar;restaurant", "name": 'Say "Hi" Bar'}
    assert classify(tags, classification.included).primary.category == "bar"
    assert classify({"amenity": "restaurant"}, classification.included).primary is None
    community = classify({"amenity": "community_centre"}, classification.included).primary
    assert community.relevance == "possible"


# Deduplication -------------------------------------------------------------------------------


def test_name_similarity_ignores_generic_words(classification) -> None:
    generic = classification.dedupe.generic_tokens
    assert name_similarity("Alpha Club", "The Alpha Club", generic) == 1.0
    assert name_similarity("Lucky Sports Bar", "Dee Links Sports Bar", generic) < 0.6
    assert name_similarity("Bar", "Bar", generic) == 0.0  # no distinctive words
    assert name_similarity("St. Ann's Pub", "Saint Anns", generic) == 1.0


def test_cluster_never_merges_across_a_different_decision() -> None:
    pairs = [
        Pair("node/1", "node/2", 5, 1.0, "auto", "x"),
        Pair("node/2", "node/3", 5, 1.0, "auto", "x"),
    ]
    roots, pending = cluster(["node/1", "node/2", "node/3"], pairs, {"node/1|node/3": "different"})
    assert roots["node/1"] != roots["node/3"]
    assert len(pending) == 1 and "contradict" in pending[0].reason
    roots, pending = cluster(["node/1", "node/2"], pairs[:1], {"node/1|node/2": "different"})
    assert roots["node/1"] != roots["node/2"] and not pending


# Manual records ------------------------------------------------------------------------------


def manual_row(**values) -> dict:
    return {column: values.get(column, "") for column in MANUAL_COLUMNS}


def test_manual_records_are_validated_not_repaired(tmp_path) -> None:
    lon, lat = at(0, 3000)
    rows = [
        manual_row(
            record_id="ok-1",
            osm_ref="node/101",
            verification_status="verified",
            official_url="https://alpha.example.test/",
            last_verified_on="2026-11-01",
            verified_by="Reviewer A",
            capacity="300",
            capacity_source_url="https://alpha.example.test/about",
        ),
        manual_row(
            record_id="bad-url",
            osm_ref="node/101",
            verification_status="verified",
            official_url="http://alpha.example.test/",
            last_verified_on="2026-11-01",
            verified_by="A",
        ),
        manual_row(
            record_id="future",
            osm_ref="node/101",
            verification_status="disputed",
            last_verified_on="2027-01-01",
            verified_by="A",
        ),
        manual_row(record_id="no-loc", name="Ghost Venue", verification_status="unverified"),
        manual_row(
            record_id="outside",
            name="Far Venue",
            longitude="10",
            latitude="10",
            verification_status="unverified",
        ),
        manual_row(
            record_id="cap", osm_ref="node/105", verification_status="unverified", capacity="50"
        ),
        manual_row(record_id="ok-1", osm_ref="node/102", verification_status="unverified"),
        manual_row(
            record_id="cat",
            osm_ref="node/102",
            category="rave_cave",
            verification_status="unverified",
        ),
        manual_row(
            record_id="ok-2",
            name="Golf Hall",
            category="event_venue",
            longitude=str(lon),
            latitude=str(lat),
            verification_status="unverified",
        ),
    ]
    path = write_csv(tmp_path / "manual.csv", MANUAL_COLUMNS, rows)
    records, rejected = read_manual_records(path, {"event_venue", "bar"}, Polygon(JM_SQUARE), TODAY)
    assert [r.record_id for r in records] == ["ok-1", "ok-2"]
    assert records[0].capacity == 300
    reasons = {r.record_id: " ".join(r.reasons) for r in rejected}
    assert "https" in reasons["bad-url"]
    assert "future" in reasons["future"]
    assert "longitude and latitude" in reasons["no-loc"]
    assert "outside the country" in reasons["outside"]
    assert "capacity_source_url" in reasons["cap"]
    assert "duplicate" in reasons["ok-1"]
    assert "unknown category" in reasons["cat"]


def test_conflicting_merge_decisions_are_all_ignored(tmp_path) -> None:
    row = {"decided_by": "A", "decided_on": "2026-11-01", "notes": ""}
    path = write_csv(
        tmp_path / "decisions.csv",
        DECISION_COLUMNS,
        [
            {"left_ref": "node/1", "right_ref": "node/2", "decision": "same", **row},
            {"left_ref": "node/2", "right_ref": "node/1", "decision": "different", **row},
            {"left_ref": "node/3", "right_ref": "manual:X", "decision": "same", **row},
            {"left_ref": "node/4", "right_ref": "node/5", "decision": "maybe", **row},
        ],
    )
    decisions, rejected = read_decisions(path, TODAY)
    assert decisions == {"manual:X|node/3": "same"}
    assert len(rejected) == 2


# End to end ---------------------------------------------------------------------------------


def test_build_outputs_candidates_without_inventing_values(tmp_path, classification) -> None:
    directory, report, new = build(tmp_path, classification)
    assert new
    for name in (
        "jamaica_venue_candidates.csv",
        "jamaica_venue_candidates.geojson",
        "jamaica_verification_queue.csv",
        "jamaica_merge_review.csv",
        "jamaica_venues.gpkg",
        "jamaica_venue_quality_report.json",
        "jamaica_venue_quality_report.md",
        "lineage.json",
    ):
        assert (directory / name).exists(), name
    candidates = pd.read_csv(directory / "jamaica_venue_candidates.csv")
    by_name = candidates.set_index("name", drop=False)
    names = set(candidates["name"].dropna())
    assert "Food Place" not in names  # restaurant only: context, excluded
    assert "Delta Bar" not in names and "Sea Bar" not in names  # other country / no country
    assert by_name.loc["Alpha Club", "member_count"] == 2  # auto-merged near-identical names
    assert by_name.loc["Echo Theatre", "member_count"] == 2  # node inside its building
    assert "node/101" in by_name.loc["Alpha Club", "source_refs"]
    assert by_name.loc["Alpha Club", "osm_urls"].startswith("https://www.openstreetmap.org/")
    assert "possible_closure_or_damage" in by_name.loc["Bravo Pub", "review_flags"]
    assert "confirm_entertainment_use" in by_name.loc["Harbour Hall", "review_flags"]
    charlie = by_name.loc["Charlie Bar"]
    assert charlie["osm_capacity"] == 120 and pd.isna(charlie["verified_capacity"])
    assert charlie["osm_website"] == "https://charlie.example.test/"
    unnamed = candidates[candidates["name"].isna()]
    assert len(unnamed) == 1 and "no_name" in unnamed.iloc[0]["review_flags"]
    assert set(candidates["verification_status"]) == {"unverified"}
    assert set(candidates["data_kind"]) == {"observed"}
    assert set(candidates["source_license"]) == {"ODbL 1.0"}
    for path in directory.iterdir():
        if path.suffix in {".csv", ".geojson", ".json", ".md"}:
            assert "555 0100" not in path.read_text(encoding="utf-8")  # phone never retained

    review = pd.read_csv(directory / "jamaica_merge_review.csv")
    pairs = {tuple(sorted((r.left_ref, r.right_ref))) for r in review.itertuples()}
    assert ("node/112", "node/113") in pairs  # same name, different category groups
    assert ("node/103", "node/104") in pairs  # generic "Bar" next to unnamed bar
    assert set(DECISION_COLUMNS) <= set(review.columns)

    geojson = json.loads((directory / "jamaica_venue_candidates.geojson").read_text())
    assert geojson["type"] == "FeatureCollection"
    lon, lat = geojson["features"][0]["geometry"]["coordinates"]
    assert -78 < lon < -77 and 17 < lat < 19  # [longitude, latitude]
    layers = {name for name, _ in pyogrio.list_layers(directory / "jamaica_venues.gpkg")}
    assert {
        "venue_candidates",
        "verification_queue",
        "merge_review",
        "osm_footprints",
        "osm_source_points",
        "country_boundary",
    } <= layers
    queue = pd.read_csv(directory / "jamaica_verification_queue.csv")
    assert set(MANUAL_COLUMNS) <= set(queue.columns)
    assert queue["priority"].is_monotonic_increasing
    assert queue["longitude"].isna().all()  # reviewers enter coordinates they verified
    assert report["checks"]["merge_pairs_awaiting_review"] == len(review)

    _, _, new = build(tmp_path, classification)
    assert not new  # identical inputs reuse the versioned output


def test_manual_verification_and_decisions_flow_into_the_next_build(
    tmp_path, classification
) -> None:
    data = tmp_path / "data"
    lon, lat = at(0, 3000)
    write_csv(
        data / "raw/observed/jm/venues-manual/manual_venue_records.csv",
        MANUAL_COLUMNS,
        [
            manual_row(
                record_id="JM-1",
                osm_ref="node/101",
                verification_status="verified",
                official_url="https://alpha.example.test/",
                last_verified_on="2026-11-20",
                verified_by="Reviewer A",
                capacity="300",
                capacity_source_url="https://alpha.example.test/about",
            ),
            manual_row(
                record_id="JM-2",
                name="Golf Hall",
                category="event_venue",
                longitude=str(lon),
                latitude=str(lat),
                verification_status="verified",
                official_url="https://golf.example.test/",
                last_verified_on="2025-01-01",
                verified_by="Reviewer B",
            ),
            manual_row(
                record_id="JM-3",
                osm_ref="node/999",
                verification_status="closed",
                official_url="https://gone.example.test/",
                last_verified_on="2026-11-01",
                verified_by="Reviewer A",
            ),
            manual_row(record_id="bad id!", verification_status="verified"),
        ],
    )
    write_csv(
        data / "raw/observed/jm/venues-manual/merge_decisions.csv",
        DECISION_COLUMNS,
        [
            {
                "left_ref": "node/113",
                "right_ref": "node/112",
                "decision": "different",
                "decided_by": "Reviewer A",
                "decided_on": "2026-11-21",
                "notes": "",
            }
        ],
    )
    directory, report, _ = build(tmp_path, classification)
    candidates = pd.read_csv(directory / "jamaica_venue_candidates.csv").set_index("name")
    alpha = candidates.loc["Alpha Club"]
    assert alpha["verification_status"] == "verified" and alpha["manual_record_id"] == "JM-1"
    assert alpha["verified_capacity"] == 300 and alpha["record_origin"] == "manual+osm"
    golf = candidates.loc["Golf Hall"]
    assert golf["record_origin"] == "manual" and golf["location_method"] == "manual"
    assert "verification_stale" in golf["review_flags"]  # older than 365 days
    review = pd.read_csv(directory / "jamaica_merge_review.csv")
    assert not ((review.left_ref == "node/112") & (review.right_ref == "node/113")).any()
    assert report["checks"]["manual_rows_rejected"] == 1
    assert report["manual_unlinked_without_location"] == ["JM-3"]
    queue = pd.read_csv(directory / "jamaica_verification_queue.csv")
    assert "Alpha Club" not in set(queue["candidate_name"].dropna())

    approved = approved_records(
        pyogrio.read_dataframe(directory / "jamaica_venues.gpkg", layer="venue_candidates")
    )
    assert list(approved["name"]) == ["Alpha Club"]  # Golf Hall is stale


def test_shared_extracts_are_split_by_osm_country_boundaries(tmp_path, classification) -> None:
    directory, report, _ = build(tmp_path, classification, code="HT")
    names = set(pd.read_csv(directory / "haiti_venue_candidates.csv")["name"])
    assert names == {"Delta Bar"}
    assert report["country_assignment"] == "osm_boundary"
    assert report["projected_crs"].startswith("EPSG:326")  # estimated UTM zone
    with pytest.raises(Exception, match="cannot be assigned without guessing"):
        build(tmp_path, classification, code="CU")
    with pytest.raises(ValueError, match="not configured"):
        build(tmp_path, classification, code="BM")


def test_geoboundaries_fallback_assigns_with_a_documented_buffer(tmp_path, classification):
    directory, report, _ = build(tmp_path, classification, code="CU", cu_geoboundaries=True)
    assert report["country_assignment"] == "geoboundaries_adm0_buffer_100m"
    names = set(pd.read_csv(directory / "cuba_venue_candidates.csv")["name"])
    assert names == {"Sea Bar"}  # ~50 m offshore of the outline, inside the 100 m buffer
    boundary = pyogrio.read_dataframe(directory / "cuba_venues.gpkg", layer="country_boundary")
    assert boundary.iloc[0]["boundary_license"] == "ODbL 1.0"
    assert boundary.iloc[0]["boundary_source"] == "https://example.test/cub-adm0.geojson"
    assert not boundary.geometry.iloc[0].contains(
        pyogrio.read_dataframe(
            directory / "cuba_venues.gpkg", layer="venue_candidates"
        ).geometry.iloc[0]
    )  # stored outline is unbuffered


def test_published_md5_mismatch_is_rejected(tmp_path, classification) -> None:
    session = extract_session()
    session.routes[f"{EXTRACT_URL}.md5"].text = "0" * 32
    with pytest.raises(Exception, match="differs from published"):
        build(tmp_path, classification, session=session)


# Loading ------------------------------------------------------------------------------------


def test_load_requires_registry_approval(tmp_path, classification) -> None:
    directory, _, _ = build(tmp_path, classification)
    reg = registry(tmp_path)
    with pytest.raises(LoadError, match="not approved"):
        load_country(reg.country("JM"), reg, directory, connection=None)


def test_load_inserts_only_verified_records_into_local_postgis(tmp_path, classification) -> None:
    psycopg = pytest.importorskip("psycopg")
    try:
        url = resolve_local_database_url(os.environ.get("ISLEGRID_TEST_DATABASE_URL"))
        connection = psycopg.connect(url, connect_timeout=3)
    except Exception:
        pytest.skip("local Supabase is not running")
    write_csv(
        tmp_path / "data/raw/observed/jm/venues-manual/manual_venue_records.csv",
        MANUAL_COLUMNS,
        [
            manual_row(
                record_id="JM-1",
                osm_ref="way/201",
                verification_status="verified",
                official_url="https://echo.example.test/",
                last_verified_on="2026-11-20",
                verified_by="Reviewer A",
            )
        ],
    )
    directory, _, _ = build(tmp_path, classification, approved=True)
    reg = registry(tmp_path, approved=True)
    with connection, connection.transaction(force_rollback=True):
        result = load_country(reg.country("JM"), reg, directory, connection)
        assert result.venues == 1
        row = connection.execute(
            """select v.name, v.venue_type, v.capacity, v.verification_status::text,
                      v.confidence::float, extensions.st_geometrytype(v.geom), c.code
               from public.venues v join public.countries c
                 on c.id = v.country_id and c.dataset_id = v.dataset_id
               where v.dataset_id = %s""",
            (result.dataset_id,),
        ).fetchall()
        assert row == [("Echo Theatre", "theatre", None, "verified", 0.7, "ST_Point", "JM")]
        assert load_country(reg.country("JM"), reg, directory, connection).already_loaded


def test_fixture_is_valid_osm_xml() -> None:
    import xml.etree.ElementTree as ET

    root = ET.fromstring(osm_xml())
    assert root.tag == "osm" and len(root.findall("relation")) == 2
