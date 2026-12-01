"""Read venue-candidate features and national boundaries from an OSM PBF extract."""

from __future__ import annotations

import re
from dataclasses import dataclass

import geopandas as gpd
import pandas as pd
import pyogrio
import shapely

from ..ingest.countries import find_country
from .config import Classification, Rule

TAG_PATTERN = re.compile(r'"((?:[^"\\]|\\.)*)"=>"((?:[^"\\]|\\.)*)"')
OSM_BASE = "https://www.openstreetmap.org"
BOUNDARY_TAGS = ("ISO3166-1:alpha2", "ISO3166-1", "ISO3166-1:alpha3")


def parse_other_tags(text: object) -> dict[str, str]:
    """Parse GDAL's hstore-style ``other_tags`` column."""
    if not isinstance(text, str) or not text:
        return {}
    unescape = lambda value: value.replace('\\"', '"').replace("\\\\", "\\")  # noqa: E731
    return {unescape(k): unescape(v) for k, v in TAG_PATTERN.findall(text)}


def tag_values(tags: dict[str, str], key: str) -> set[str]:
    """OSM allows `a;b` multi-values; compare each part exactly."""
    value = tags.get(key)
    return {part.strip() for part in value.split(";")} if value else set()


@dataclass(frozen=True)
class Match:
    primary: Rule | None
    matched: tuple[Rule, ...]


def classify(tags: dict[str, str], rules: tuple[Rule, ...]) -> Match:
    matched = tuple(
        rule
        for rule in rules
        if any(tag_values(tags, key) & set(values) for key, values in rule.match.items())
    )
    primary = next((rule for rule in matched if rule.include), None)
    return Match(primary, matched)


def _quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def where_clause(rules: tuple[Rule, ...], columns: set[str], boundaries: bool = False) -> str:
    """Coarse GDAL pre-filter; exact matching happens afterwards in :func:`classify`."""
    terms = []
    for rule in rules:
        for key, values in rule.match.items():
            if key in columns:
                terms.append(f'"{key}" IN ({", ".join(_quote(v) for v in values)})')
            else:
                for value in values:
                    pattern = '%"' + key + '"=>"%' + value + "%"
                    terms.append(f"other_tags LIKE {_quote(pattern)}")
    if boundaries and {"boundary", "admin_level"} <= columns:
        terms.append(
            "(boundary = 'administrative' AND admin_level IN ('2', '3', '4') "
            "AND other_tags LIKE '%ISO3166-1%')"
        )
    return " OR ".join(terms)


def _tags(row: dict, columns: list[str]) -> dict[str, str]:
    tags = parse_other_tags(row.get("other_tags"))
    for column in columns:
        value = row.get(column)
        if isinstance(value, str) and value and column not in {"osm_id", "osm_way_id"}:
            tags.setdefault(column, value)
    return tags


def read_extract(
    path: str, classification: Classification
) -> tuple[pd.DataFrame, gpd.GeoDataFrame]:
    """Return (candidate features, national boundaries) in EPSG:4326.

    GDAL's OSM driver is sequential: each layer is scanned once with an attribute pre-filter;
    node indexes spill to temporary files rather than RAM.
    """
    rules = classification.included
    records, boundaries = [], []
    previous = pyogrio.get_gdal_config_option("OSM_MAX_TMPFILE_SIZE")
    pyogrio.set_gdal_config_options({"OSM_MAX_TMPFILE_SIZE": "256"})
    try:
        for layer in ("points", "multipolygons"):
            columns = list(pyogrio.read_info(path, layer=layer)["fields"])
            where = where_clause(rules, set(columns), boundaries=layer == "multipolygons")
            frame = pyogrio.read_dataframe(path, layer=layer, where=where)
            for row in frame.to_dict("records"):
                tags = _tags(row, columns)
                if layer == "points":
                    osm_type, osm_id = "node", row["osm_id"]
                elif row.get("osm_way_id"):
                    osm_type, osm_id = "way", row["osm_way_id"]
                else:
                    osm_type, osm_id = "relation", row["osm_id"]
                geometry = row["geometry"]
                if geometry is None or geometry.is_empty:
                    continue
                if not geometry.is_valid:
                    geometry = shapely.make_valid(geometry)
                code = next((tags[k] for k in BOUNDARY_TAGS if tags.get(k)), None)
                if (
                    layer == "multipolygons"
                    and tags.get("boundary") == "administrative"
                    and code
                    and (country := find_country(code))
                ):
                    boundaries.append(
                        {
                            "iso2": country.iso2,
                            "admin_level": tags.get("admin_level"),
                            "source_ref": f"{osm_type}/{osm_id}",
                            "name": tags.get("name"),
                            "geometry": geometry,
                        }
                    )
                match = classify(tags, rules)
                if match.primary is None:
                    continue
                records.append(
                    {
                        "osm_type": osm_type,
                        "osm_id": str(osm_id),
                        "source_ref": f"{osm_type}/{osm_id}",
                        "tags": tags,
                        "geometry": geometry,
                    }
                )
    finally:
        pyogrio.set_gdal_config_options({"OSM_MAX_TMPFILE_SIZE": previous})
    features = pd.DataFrame(
        records, columns=["osm_type", "osm_id", "source_ref", "tags", "geometry"]
    )
    columns = ["iso2", "admin_level", "source_ref", "name"]
    boundary_frame = gpd.GeoDataFrame(
        pd.DataFrame(boundaries, columns=[*columns, "geometry"])[columns],
        geometry=gpd.GeoSeries([b["geometry"] for b in boundaries], crs="EPSG:4326"),
        crs="EPSG:4326",
    )
    return features, boundary_frame


def country_boundary(boundaries: gpd.GeoDataFrame, iso2: str):
    """(geometry, source refs) of the lowest admin_level relation(s) for this ISO code."""
    subset = boundaries[boundaries.iso2 == iso2]
    if subset.empty:
        return None, None
    level = subset.admin_level.astype(str).min()
    chosen = subset[subset.admin_level.astype(str) == level]
    geometry = shapely.make_valid(shapely.union_all(chosen.geometry.values))
    return geometry, ";".join(sorted(chosen.source_ref))


def osm_url(source_ref: str) -> str:
    return f"{OSM_BASE}/{source_ref}"
