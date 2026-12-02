"""Venue verification review: evidence gate and human-only approval (synthetic fixture)."""

from __future__ import annotations

from datetime import date

import pandas as pd
import pyogrio
import pytest
from islegrid_pipelines.venues.config import load_classification
from islegrid_pipelines.venues.load import approved_records
from islegrid_pipelines.venues.manual import MANUAL_COLUMNS
from islegrid_pipelines.venues.review import (
    DECISION_COLUMNS,
    UrlCheck,
    read_decisions,
    review,
    source_type,
)
from test_venues import CLASSIFICATION, build, manual_row  # noqa: F401
from venue_support import at, write_csv

TODAY = date(2026, 11, 30)
OFFICIAL = "https://alpha.example.test/"


@pytest.fixture(scope="module")
def classification():
    return load_classification(CLASSIFICATION)


def setup(tmp_path, classification, verified_by="Reviewer A", decisions=()):
    data = tmp_path / "data"
    manual = write_csv(
        data / "raw/observed/jm/venues-manual/manual_venue_records.csv",
        (*MANUAL_COLUMNS, "evidence_url", "evidence_summary"),
        [
            {
                **manual_row(
                    record_id="JM-1",
                    osm_ref="node/101",
                    verification_status="verified",
                    official_url=OFFICIAL,
                    last_verified_on="2026-11-20",
                    verified_by=verified_by,
                ),
                "evidence_url": OFFICIAL,
                "evidence_summary": "listed events 2026",
            },
        ],
    )
    directory, _, _ = build(tmp_path, classification)
    candidates = pyogrio.read_dataframe(directory / "jamaica_venues.gpkg", layer="venue_candidates")
    alpha = candidates.set_index("name").loc["Alpha Club", "candidate_id"]
    rows = [
        {k: "" for k in DECISION_COLUMNS} | d | {"candidate_id": d.get("candidate_id", alpha)}
        for d in decisions
    ]
    decisions_path = write_csv(tmp_path / "decisions.csv", DECISION_COLUMNS, rows)
    return directory, manual, decisions_path, alpha, candidates


def by_id(queue):
    return queue.set_index("candidate_id")


def test_automated_verification_is_labeled_auto_never_human_approved(
    tmp_path, classification
) -> None:
    directory, manual, decisions, alpha, candidates = setup(
        tmp_path, classification, verified_by="automated web research (Claude)"
    )
    assert approved_records(candidates).empty  # loader and intelligence exclude it
    queue, ledger, _, _ = review(directory, manual, decisions, {}, TODAY)
    row = by_id(queue).loc[alpha]
    assert row["review_status"] in {"auto_verified", "candidate"}
    assert row["review_status"] != "approved"
    assert "automated_evidence_only" in row["review_flags"]
    assert "approved" not in set(queue.review_status)
    auto = queue[queue.review_status == "auto_verified"]
    assert (auto.verification_label == "automatically verified (source-backed)").all()
    assert auto.verification_confidence.ge(0.7).all()
    assert (ledger.source_type == "osm_feature").any() and ledger.licence.notna().all()


def test_human_approval_requires_reachable_evidence_and_location_method(
    tmp_path, classification
) -> None:
    approve = {
        "decision": "approve",
        "reviewer": "Reviewer B",
        "reviewed_on": "2026-11-29",
        "location_method": "osm_feature_confirmed_on_imagery",
        "coordinate_accuracy_m": "10",
    }
    directory, manual, decisions, alpha, _ = setup(tmp_path, classification, decisions=[approve])
    unreachable = {OFFICIAL: UrlCheck(OFFICIAL, 404, None, "2026-11-30")}
    blocked = by_id(review(directory, manual, decisions, unreachable, TODAY)[0]).loc[alpha]
    assert blocked["review_status"] == "pending_human_review"
    assert "no reachable" in blocked["approval_blocked"]
    assert "source_unreachable" in blocked["review_flags"]

    reachable = {OFFICIAL: UrlCheck(OFFICIAL, 200, OFFICIAL, "2026-11-30")}
    queue, ledger, _, _ = review(directory, manual, decisions, reachable, TODAY)
    approved = by_id(queue).loc[alpha]
    assert approved["review_status"] == "approved" and approved["reviewer"] == "Reviewer B"
    assert approved["restricted"]
    official = ledger[(ledger.candidate_id == alpha) & (ledger.source_type != "osm_feature")]
    assert official.iloc[0]["source_type"] == "official_or_organizer"
    assert bool(official.iloc[0]["reachable"]) is True


def test_flags_block_approval_and_reject_duplicate_decisions(tmp_path, classification) -> None:
    directory, manual, _, _, candidates = setup(tmp_path, classification)
    queue = by_id(review(directory, manual, None, {}, TODAY)[0])
    bar = candidates[candidates.name == "Bar"].iloc[0]["candidate_id"]
    assert "ambiguous_name" in queue.loc[bar, "review_flags"]
    assert "possible_duplicate" in queue.loc[bar, "review_flags"]
    foxtrot = candidates[candidates.name == "Foxtrot Lounge"].candidate_id.tolist()
    decisions = write_csv(
        tmp_path / "d2.csv",
        DECISION_COLUMNS,
        [
            {k: "" for k in DECISION_COLUMNS}
            | {
                "candidate_id": bar,
                "decision": "approve",
                "reviewer": "Reviewer B",
                "reviewed_on": "2026-11-29",
                "location_method": "field_gnss",
            },
            {k: "" for k in DECISION_COLUMNS}
            | {
                "candidate_id": foxtrot[1],
                "decision": "duplicate",
                "duplicate_of": foxtrot[0],
                "reviewer": "Reviewer B",
                "reviewed_on": "2026-11-29",
            },
        ],
    )
    queue = by_id(review(directory, manual, decisions, {}, TODAY)[0])
    assert queue.loc[bar, "review_status"] == "pending_human_review"
    assert "unresolved flags" in queue.loc[bar, "approval_blocked"]
    assert queue.loc[foxtrot[1], "review_status"] == "duplicate"
    assert queue.loc[foxtrot[1], "duplicate_of"] == foxtrot[0]
    assert queue.loc[foxtrot[1], "source_refs"]  # original source IDs retained


def test_decisions_need_a_named_human(tmp_path) -> None:
    path = write_csv(
        tmp_path / "d.csv",
        DECISION_COLUMNS,
        [
            {k: "" for k in DECISION_COLUMNS}
            | {
                "candidate_id": "x",
                "decision": "approve",
                "reviewer": "Claude",
                "reviewed_on": "2026-11-29",
            },
            {k: "" for k in DECISION_COLUMNS}
            | {
                "candidate_id": "y",
                "decision": "approve",
                "reviewer": "Reviewer B",
                "reviewed_on": "2027-01-01",
            },
        ],
    )
    decisions, rejected = read_decisions(path, TODAY)
    assert decisions == {} and len(rejected) == 2


def test_source_classification() -> None:
    assert source_type("https://www.jamaicaobserver.com/x") == "press_or_directory"
    assert source_type("https://jcf.gov.jm/advisory") == "government"
    assert source_type("https://venue.example/", "https://venue.example/home") == (
        "official_or_organizer"
    )
    assert source_type(None) == "none"
    assert at(0, 0)  # fixture helper importable
    assert pd.__version__


def test_auto_assess_accepts_strong_records_and_routes_conflicts() -> None:
    from types import SimpleNamespace

    from islegrid_pipelines.venues.review import auto_assess

    strong = SimpleNamespace(
        name="Kingston Dubclub",
        osm_urls="https://www.openstreetmap.org/node/1",
        relevance="core",
        osm_website="https://example.org",
        osm_wikidata=None,
        osm_operator=None,
        addr_street="Skyline Drive",
    )
    status, confidence, reasons = auto_assess(strong, [], 0)
    assert status == "auto_verified" and confidence >= 0.7 and reasons
    assert auto_assess(strong, ["conflicting_coordinates"], 0)[0] == "needs_human_review"
    assert auto_assess(strong, ["missing_provenance"], 0)[0] == "candidate"
    weak = SimpleNamespace(**{**vars(strong), "name": None, "osm_website": None})
    assert auto_assess(weak, ["ambiguous_name"], 0)[0] == "candidate"
    possible = SimpleNamespace(**{**vars(strong), "relevance": "possible"})
    assert auto_assess(possible, ["confirm_entertainment_use"], 0)[0] == "candidate"


def test_exterior_heights_are_labeled_estimates_and_selection_prefers_large_venues() -> None:
    import geopandas as gpd
    from islegrid_pipelines.venues.exterior3d import (
        DEFAULT_HEIGHT_M,
        estimated_height,
        select_venues,
    )
    from shapely.geometry import Point

    assert estimated_height("stadium") > estimated_height("house")
    assert estimated_height(None) == DEFAULT_HEIGHT_M
    venues = gpd.GeoDataFrame(
        {
            "name": ["Bar A", "Stadium B"],
            "category": ["bar", "stadium"],
            "verification_confidence": [0.9, 0.75],
        },
        geometry=[Point(-76.8, 18.0), Point(-76.78, 18.0)],
        crs="EPSG:4326",
    )
    assert select_venues(venues, 1).iloc[0]["name"] == "Stadium B"
