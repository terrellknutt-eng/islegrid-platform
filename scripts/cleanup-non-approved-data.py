"""Reversible dry-run and backup cleanup utility for non-approved / synthetic runtime assets.

Policy (docs/DATA_POLICY.md):
- Default mode is `--dry-run` (strictly read-only).
- Never deletes raw evidence in `data/raw/`.
- `--apply --backup-dir <path>` moves stale/synthetic runtime artifacts into a reversible
  backup directory with `MANIFEST.json` so `--restore <path>` can undo every move.
"""

import argparse
import json
import os
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]


def _dir_size_bytes(path: Path) -> int:
    if path.is_file():
        return path.stat().st_size
    return sum(f.stat().st_size for f in path.rglob("*") if f.is_file())


def discover_cleanup_targets(repo_root: Path = ROOT) -> list[dict[str, Any]]:
    """Identify synthetic runtime outputs and stale static exports (never `data/raw/`)."""
    targets: list[dict[str, Any]] = []
    candidates = [
        (
            repo_root / "data" / "synthetic" / "jm" / "intelligence",
            "synthetic_runtime_intelligence",
            "Synthetic intelligence demo outputs (excluded from operational runtime)",
        ),
        (
            repo_root / "data" / "synthetic" / "demo.geojson",
            "synthetic_demo_geojson",
            "Legacy synthetic demo GeoJSON file",
        ),
        (
            repo_root / "apps" / "web" / "out",
            "stale_static_export",
            "Previously generated static export directory (rebuild cleanly after R05)",
        ),
    ]
    for path, kind, reason in candidates:
        if path.exists():
            targets.append(
                {
                    "path": str(path.relative_to(repo_root)),
                    "abs_path": str(path),
                    "kind": kind,
                    "reason": reason,
                    "size_bytes": _dir_size_bytes(path),
                }
            )
    return targets


def apply_backup_move(targets: list[dict[str, Any]], backup_dir: Path) -> Path:
    backup_dir.mkdir(parents=True, exist_ok=True)
    moved: list[dict[str, Any]] = []
    for item in targets:
        src = Path(item["abs_path"])
        if not src.exists():
            continue
        dest = backup_dir / item["path"]
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dest))
        moved.append({**item, "backup_path": str(dest)})

    manifest_path = backup_dir / "MANIFEST.json"
    manifest_path.write_text(
        json.dumps(
            {
                "created_at": datetime.now(timezone.utc).isoformat(),
                "repo_root": str(ROOT),
                "moved": moved,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    return manifest_path


def restore_from_backup(backup_dir: Path) -> int:
    manifest_path = backup_dir / "MANIFEST.json"
    if not manifest_path.is_file():
        raise SystemExit(f"No MANIFEST.json found in {backup_dir}")
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    restored = 0
    for item in data.get("moved", []):
        src = Path(item["backup_path"])
        dest = Path(item["abs_path"])
        if src.exists() and not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(src), str(dest))
            restored += 1
    return restored


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Dry-run and reversible backup cleanup for non-approved runtime outputs."
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Move discovered non-approved runtime artifacts into --backup-dir (reversible).",
    )
    parser.add_argument(
        "--backup-dir",
        type=Path,
        default=ROOT.parent
        / "islegrid-backup"
        / f"r05-cleanup-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}",
        help="Destination directory for reversible backups when --apply is used.",
    )
    parser.add_argument(
        "--restore",
        type=Path,
        default=None,
        help="Restore previously moved artifacts from a backup directory.",
    )
    args = parser.parse_args()

    if args.restore is not None:
        count = restore_from_backup(args.restore)
        print(f"Restored {count} item(s) from {args.restore}.")
        return

    targets = discover_cleanup_targets(ROOT)
    total_bytes = sum(t["size_bytes"] for t in targets)
    report = {
        "mode": "apply" if args.apply else "dry_run",
        "target_count": len(targets),
        "total_size_mb": round(total_bytes / (1024 * 1024), 2),
        "raw_evidence_touched": False,
        "targets": [{k: v for k, v in t.items() if k != "abs_path"} for t in targets],
    }

    if args.apply and targets:
        manifest = apply_backup_move(targets, args.backup_dir)
        report["backup_manifest"] = str(manifest)

    print(json.dumps(report, indent=2))
    _ = os.environ.get("ISLEGRID_DATA_DIR")


if __name__ == "__main__":
    main()
