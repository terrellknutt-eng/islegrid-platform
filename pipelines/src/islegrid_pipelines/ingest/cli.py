"""`islegrid-ingest`: list, acquire, process and load catalog sources."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import psycopg

from .acquire import acquire
from .catalog import Catalog, Source, load_catalog
from .postgis import load_bundle, resolve_local_database_url
from .process import process_source
from .vector import DEFAULT_CHUNK


def _selected(catalog: Catalog, keys: list[str], include_disabled: bool) -> list[Source]:
    if keys:
        return [catalog.source(key) for key in keys]
    return [source for source in catalog.sources if source.enabled or include_disabled]


def _acquire(catalog: Catalog, args) -> None:
    for source in _selected(catalog, args.source, args.include_disabled):
        manifest, new = acquire(source, catalog, args.data_dir, refresh=args.refresh)
        state = "stored" if new else "already stored (same pinned URL or identical checksum)"
        print(f"{source.key}: {state}; sha256={manifest.sha256[:16]} {manifest.size_bytes} bytes")


def _process(catalog: Catalog, args) -> int:
    status = 0
    for source in _selected(catalog, args.source, args.include_disabled):
        directory, report, new = process_source(source, catalog, args.data_dir, args.chunk_size)
        verdict = "PASSED" if report["passed"] else "NEEDS REVIEW"
        counts = ", ".join(
            f"{layer['layer']}={layer['output_features']}" for layer in report["layers"]
        )
        print(f"{source.key}: {verdict} [{counts}] -> {directory}{'' if new else ' (existing)'}")
        status |= 0 if report["passed"] else 2
    return status


def _load(catalog: Catalog, args) -> None:
    url = resolve_local_database_url(args.database_url)
    with psycopg.connect(url, connect_timeout=5) as connection:
        for key in args.bundle:
            result = load_bundle(catalog, catalog.load(key), args.data_dir, connection)
            state = "already loaded" if result.already_loaded else f"inserted {result.inserted}"
            print(f"{key}: dataset {result.dataset_id} {state}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="islegrid-ingest", description=__doc__)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="Show sources, licenses and load approvals")
    for name in ("acquire", "process", "run"):
        command = commands.add_parser(name)
        command.add_argument("--source", action="append", default=[], help="Source key")
        command.add_argument("--include-disabled", action="store_true")
        if name != "process":
            command.add_argument(
                "--refresh", action="store_true", help="Re-download and compare checksums"
            )
        if name != "acquire":
            command.add_argument("--chunk-size", type=int, default=DEFAULT_CHUNK)
    load = commands.add_parser("load", help="Load approved bundles into local PostGIS")
    load.add_argument("--bundle", action="append", required=True)
    load.add_argument("--database-url", help="Loopback URL; defaults to local Supabase status")
    args = parser.parse_args(argv)
    catalog = load_catalog(args.catalog)

    if args.command == "list":
        for source in catalog.sources:
            flag = "" if source.enabled else " (disabled by default)"
            print(f"{source.key} [{source.data_kind}, {source.format}]{flag}")
            print(f"    {source.license} <{source.license_url}>")
        for bundle in catalog.loads:
            print(f"load {bundle.key}: {bundle.approval.status} -> {', '.join(bundle.sources)}")
        return 0
    if args.command in {"acquire", "run"}:
        _acquire(catalog, args)
    if args.command in {"process", "run"}:
        return _process(catalog, args)
    if args.command == "load":
        _load(catalog, args)
    return 0


if __name__ == "__main__":
    sys.exit(main())
