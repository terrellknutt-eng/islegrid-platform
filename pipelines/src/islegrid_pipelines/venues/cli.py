"""`islegrid-venues`: build and maintain Caribbean entertainment venue candidate repositories."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import psycopg

from ..ingest.postgis import resolve_local_database_url
from .config import load_classification, load_registry
from .load import load_country
from .manual import DECISION_COLUMNS, MANUAL_COLUMNS, write_template
from .pipeline import latest_build, manual_paths, run_country

DEFAULT_REGISTRY = Path("pipelines/venues/caribbean.toml")
DEFAULT_CLASSIFICATION = Path("pipelines/venues/classification.toml")


def _exterior3d(registry, args) -> int:
    from datetime import UTC, datetime

    from .exterior3d import build_sites

    entry = registry.country(args.country)
    iso = entry.country.iso2.lower()
    observed = args.data_dir / "processed" / "observed" / iso
    pointer = observed / "venue-review" / "LATEST"
    release_pointer = args.data_dir / "release" / iso / "LATEST"
    if not pointer.exists() or not release_pointer.exists():
        print("need a venue review and a release; run review and islegrid-release", file=sys.stderr)
        return 1
    verified = observed / "venue-review" / pointer.read_text().strip() / "verified_venues.gpkg"
    release_dir = args.data_dir / "release" / iso / release_pointer.read_text().strip()
    release = next(release_dir.glob("*.gpkg"))
    if not verified.exists():
        print("no verified venues in the latest review", file=sys.stderr)
        return 1
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    out = observed / "venue-exteriors-3d" / stamp
    results = build_sites(
        verified, release, out, args.count, args.radius_m, entry.projected_crs or "EPSG:3448"
    )
    (out.parent / "LATEST").write_text(stamp + "\n")
    for r in results:
        print(
            f"{r.name}: {r.buildings} footprints, venue footprint found={r.venue_footprint_found}"
        )
    print(f"-> {out}")
    return 0


def _review(registry, args) -> int:
    from datetime import UTC, date, datetime

    from .review import DECISION_COLUMNS, check_urls, review, write_outputs

    entry = registry.country(args.country)
    build_dir = latest_build(args.data_dir, entry)
    if build_dir is None:
        print(f"no build for {entry.country.iso2}; run build first", file=sys.stderr)
        return 1
    manual_path, _ = manual_paths(args.data_dir, entry)
    decisions = args.decisions or manual_path.with_name("review_decisions.csv")
    write_template(decisions, DECISION_COLUMNS)
    urls: dict = {}
    if args.check_urls and manual_path.exists():
        import pandas as pd

        records = pd.read_csv(manual_path, dtype=str)
        wanted = {
            u
            for col in ("official_url", "evidence_url")
            if col in records
            for u in records[col].dropna()
            if u
        }
        urls = check_urls(wanted, manual_path.with_name("url_checks.csv"))
    elif manual_path.with_name("url_checks.csv").exists():
        urls = check_urls(set(), manual_path.with_name("url_checks.csv"))
    today = date.today()
    queue, ledger, proposals, rejected = review(
        build_dir,
        manual_path,
        decisions,
        urls,
        today,
        entry.projected_crs or "EPSG:3448",
    )
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    out = (
        args.data_dir
        / "processed"
        / "observed"
        / entry.country.iso2.lower()
        / "venue-review"
        / stamp
    )
    report = write_outputs(
        out,
        queue,
        ledger,
        proposals,
        rejected,
        {
            "country": entry.country.name,
            "build": build_dir.name,
            "reviewed_at": stamp,
            "url_checks": len(urls),
            "decisions_file": str(decisions),
        },
    )
    (out.parent / "LATEST").write_text(stamp + "\n")
    print(f"{entry.country.iso2}: {report['counts']} -> {out}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="islegrid-venues", description=__doc__)
    parser.add_argument("--registry", type=Path, default=DEFAULT_REGISTRY)
    parser.add_argument("--classification", type=Path, default=DEFAULT_CLASSIFICATION)
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="Show configured countries and extracts")
    template = commands.add_parser("template", help="Create empty manual/decision CSV files")
    template.add_argument("--country", required=True)
    build = commands.add_parser("build", help="Acquire, classify, deduplicate and export")
    scope = build.add_mutually_exclusive_group(required=True)
    scope.add_argument("--country", action="append")
    scope.add_argument("--all", action="store_true")
    build.add_argument("--refresh", action="store_true", help="Fetch the newest OSM snapshot")
    build.add_argument("--manual", type=Path, help="Manual records CSV (single country)")
    build.add_argument("--decisions", type=Path, help="Merge decisions CSV (single country)")
    rev = commands.add_parser("review", help="Evidence ledger, checks and restricted review queue")
    rev.add_argument("--country", required=True)
    rev.add_argument("--check-urls", action="store_true", help="HTTP-check evidence URLs")
    rev.add_argument("--decisions", type=Path, help="Human review decisions CSV")
    ext = commands.add_parser(
        "exterior3d", help="3D exterior context (real footprints, estimated heights)"
    )
    ext.add_argument("--country", default="JM")
    ext.add_argument("--count", type=int, default=5)
    ext.add_argument("--radius-m", type=float, default=250.0)
    load = commands.add_parser("load", help="Load approved verified records to local PostGIS")
    load.add_argument("--country", required=True)
    load.add_argument("--database-url", help="Loopback URL; defaults to local Supabase status")
    args = parser.parse_args(argv)

    registry = load_registry(args.registry)
    classification = load_classification(args.classification)

    if args.command == "list":
        for entry in registry.countries:
            source = entry.extract or f"unsupported: {entry.note}"
            print(f"{entry.country.iso2} {entry.country.name}: {source} [{entry.approval.status}]")
        return 0
    if args.command == "template":
        entry = registry.country(args.country)
        manual, decisions = manual_paths(args.data_dir, entry)
        for path, columns in ((manual, MANUAL_COLUMNS), (decisions, DECISION_COLUMNS)):
            state = "created" if write_template(path, columns) else "exists (unchanged)"
            print(f"{path}: {state}")
        return 0
    if args.command == "review":
        return _review(registry, args)
    if args.command == "exterior3d":
        return _exterior3d(registry, args)
    if args.command == "build":
        entries = (
            [e for e in registry.countries if e.extract]
            if args.all
            else [registry.country(code) for code in args.country]
        )
        if (args.manual or args.decisions) and len(entries) != 1:
            parser.error("--manual/--decisions apply to a single --country")
        cache: dict = {}
        status = 0
        for entry in entries:
            try:
                directory, report, new = run_country(
                    entry,
                    registry,
                    classification,
                    args.classification,
                    args.data_dir,
                    refresh=args.refresh,
                    manual_path=args.manual,
                    decisions_path=args.decisions,
                    extract_cache=cache,
                )
            except Exception as error:  # report and continue with other countries
                print(f"{entry.country.iso2}: FAILED: {error}", file=sys.stderr)
                status = 1
                continue
            print(
                f"{entry.country.iso2}: {report['candidates']} candidates, "
                f"{report['verification_queue']} to verify, "
                f"{report['checks']['merge_pairs_awaiting_review']} merge reviews -> "
                f"{directory}{'' if new else ' (existing)'}"
            )
        return status
    entry = registry.country(args.country)
    build_dir = latest_build(args.data_dir, entry)
    if build_dir is None:
        parser.error(f"no build for {entry.country.iso2}; run build first")
    url = resolve_local_database_url(args.database_url)
    with psycopg.connect(url, connect_timeout=5) as connection:
        result = load_country(entry, registry, build_dir, connection)
    state = "already loaded" if result.already_loaded else f"{result.venues} venues inserted"
    print(f"{entry.country.iso2}: dataset {result.dataset_id}: {state}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
