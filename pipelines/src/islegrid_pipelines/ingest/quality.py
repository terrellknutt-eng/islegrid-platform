"""Quality accounting that survives chunked processing, plus JSON/Markdown reports."""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

Severity = Literal["dropped", "repaired", "flagged", "info"]
MAX_SAMPLES = 20

# name -> (severity, description). Order is report order.
CHECKS: dict[str, tuple[Severity, str]] = {
    "crs_missing": ("dropped", "Layer had no CRS; nothing is assumed"),
    "coordinate_unparseable": ("dropped", "Coordinates missing or not numeric"),
    "coordinate_out_of_range": ("dropped", "Longitude/latitude outside WGS84 range"),
    "coordinate_null_island": ("dropped", "Coordinates exactly (0, 0), a common placeholder"),
    "geometry_missing": ("dropped", "Null or empty geometry"),
    "geometry_nonfinite": ("dropped", "Geometry contains NaN or infinite coordinates"),
    "geometry_out_of_wgs84": ("dropped", "Geometry outside WGS84 bounds after reprojection"),
    "geometry_wrong_type": ("dropped", "Geometry type does not match the declared layer type"),
    "geometry_invalid_repaired": ("repaired", "Invalid geometry repaired with make_valid"),
    "duplicate_exact_removed": ("dropped", "Identical geometry and attributes seen earlier"),
    "field_unparseable": ("flagged", "Declared numeric value could not be parsed; set null"),
    "outside_country_bbox": ("flagged", "Not within the catalog country envelope"),
    "possible_swapped_coordinates": ("flagged", "Swapping latitude/longitude would fall in bbox"),
    "degenerate_geometry": ("flagged", "Zero length/area in the projected CRS"),
    "duplicate_geometry": ("flagged", "Same geometry as another feature, different attributes"),
    "duplicate_source_id": ("flagged", "Upstream identifier repeated"),
    "admin_code_unrecognized": ("flagged", "Upstream subdivision code not in reviewed list"),
    "admin_code_unmatched": ("flagged", "No subdivision code; left null"),
    "raster_nodata_undefined": ("flagged", "Raster declares no nodata value"),
    "raster_nonfinite": ("repaired", "NaN/infinite cells set to nodata"),
    "raster_below_valid_min": ("repaired", "Cells below the declared minimum set to nodata"),
}


@dataclass
class QualityTracker:
    layer: str
    counts: Counter = field(default_factory=Counter)
    samples: dict[str, list[str]] = field(default_factory=dict)
    input_features: int = 0
    output_features: int = 0
    null_counts: Counter = field(default_factory=Counter)
    columns: list[str] = field(default_factory=list)
    metrics: dict[str, float | int | str | None] = field(default_factory=dict)
    # Cross-chunk duplicate state: compact digests, not geometries.
    seen_exact: set[bytes] = field(default_factory=set)
    seen_geometry: set[bytes] = field(default_factory=set)
    seen_ids: set[str] = field(default_factory=set)

    def add(self, check: str, count: int = 1, sample: str | None = None) -> None:
        if check not in CHECKS:
            raise KeyError(check)
        if count <= 0:
            return
        self.counts[check] += count
        if sample is not None:
            self.sample(check, sample)

    def sample(self, check: str, text: str) -> None:
        bucket = self.samples.setdefault(check, [])
        if len(bucket) < MAX_SAMPLES:
            bucket.append(text[:200])

    def checks(self) -> list[dict]:
        result = []
        for name, (severity, description) in CHECKS.items():
            issues = int(self.counts.get(name, 0))
            passed = issues == 0 or severity in {"repaired", "info"}
            result.append(
                {
                    "check_name": name,
                    "severity": severity,
                    "passed": passed,
                    "issue_count": issues,
                    "summary": f"{description}: {issues}",
                    "samples": self.samples.get(name, []),
                }
            )
        return result

    def to_dict(self) -> dict:
        return {
            "layer": self.layer,
            "input_features": self.input_features,
            "output_features": self.output_features,
            "columns": self.columns,
            "null_counts": dict(sorted(self.null_counts.items())),
            "metrics": self.metrics,
            "checks": self.checks(),
            "passed": all(check["passed"] for check in self.checks()),
        }


def write_reports(directory: Path, header: dict, trackers: list[QualityTracker]) -> dict:
    report = {**header, "layers": [tracker.to_dict() for tracker in trackers]}
    report["passed"] = all(layer["passed"] for layer in report["layers"])
    (directory / "quality_report.json").write_text(
        json.dumps(report, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8"
    )
    (directory / "quality_report.md").write_text(_markdown(report), encoding="utf-8")
    return report


def _markdown(report: dict) -> str:
    lines = [
        f"# Quality report: {report['source_key']}",
        "",
        f"- Data kind: **{report['data_kind']}**",
        f"- Source: {report['title']}",
        f"- License: {report['license']}",
        f"- Raw SHA-256: `{report['raw_sha256']}`",
        f"- Processed at: {report['processed_at']} (pipeline {report['pipeline_version']})",
        f"- Overall: **{'PASSED' if report['passed'] else 'NEEDS REVIEW'}**",
        "",
    ]
    for layer in report["layers"]:
        lines += [
            f"## Layer `{layer['layer']}`",
            "",
            f"Input features/cells: {layer['input_features']}; output: {layer['output_features']}.",
            "",
            "| Check | Severity | Issues | Passed |",
            "| --- | --- | ---: | :---: |",
        ]
        for check in layer["checks"]:
            if check["issue_count"] or check["severity"] == "dropped":
                mark = "yes" if check["passed"] else "**no**"
                lines.append(
                    f"| {check['check_name']} | {check['severity']} | "
                    f"{check['issue_count']} | {mark} |"
                )
        if layer["metrics"]:
            lines += ["", "Metrics:", ""]
            lines += [f"- {key}: {value}" for key, value in sorted(layer["metrics"].items())]
        nulls = {k: v for k, v in layer["null_counts"].items() if v}
        if nulls:
            lines += ["", "Null values (unknown fields are left null, never invented):", ""]
            lines += [f"- {key}: {value}" for key, value in nulls.items()]
        lines.append("")
    lines += ["## Limitations", ""] + [f"- {item}" for item in report["limitations"]] + [""]
    return "\n".join(lines)
