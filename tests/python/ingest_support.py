"""Deterministic synthetic fixtures for ingestion tests. Nothing here describes real places."""

from __future__ import annotations

import io
import json
from pathlib import Path

import numpy as np
import rasterio
from islegrid_pipelines.ingest.catalog import load_catalog
from rasterio.transform import from_origin

# Invented squares in open water inside the catalog envelope; labeled synthetic everywhere.
SQUARE = [[-77.50, 18.00], [-77.40, 18.00], [-77.40, 18.10], [-77.50, 18.10], [-77.50, 18.00]]
BOWTIE = [[-77.30, 18.00], [-77.20, 18.10], [-77.20, 18.00], [-77.30, 18.10], [-77.30, 18.00]]

CATALOG = """
[country]
iso3 = "JAM"
projected_crs = "EPSG:3448"
bbox = [-78.6, 16.7, -75.7, 18.7]

[country.admin_codes]
"JM-01" = "Kingston"
"JM-02" = "Saint Andrew"

[[sources]]
id = "syn-country"
title = "Synthetic country outline"
format = "geojson"
data_kind = "synthetic"
url = "https://example.test/country.geojson"
landing_page = "https://example.test/"
license = "CC0-1.0"
license_url = "https://creativecommons.org/publicdomain/zero/1.0/"
attribution = "islegrid tests"
coverage = "test fixture"
reference_period = "fixture"
observed_at = 2020-01-01T00:00:00Z
method = "hand-written synthetic fixture"
max_bytes = 1_000_000
limitations = ["Synthetic test data"]

[[sources.layers]]
output = "country"
geometry = "polygon"
id_field = "shapeID"
field_map = { shapeName = "name" }
target_table = "countries"

[[sources]]
id = "syn-admin"
title = "Synthetic subdivisions"
format = "geojson"
data_kind = "synthetic"
url = "https://example.test/admin.geojson"
landing_page = "https://example.test/"
license = "CC0-1.0"
license_url = "https://creativecommons.org/publicdomain/zero/1.0/"
attribution = "islegrid tests"
coverage = "test fixture"
reference_period = "fixture"
observed_at = 2020-01-01T00:00:00Z
method = "hand-written synthetic fixture"
max_bytes = 1_000_000
limitations = ["Synthetic test data"]

[[sources.layers]]
output = "subdivisions"
geometry = "polygon"
id_field = "shapeID"
field_map = { shapeName = "name", shapeISO = "iso_3166_2_source" }
admin_level = 1
target_table = "administrative_boundaries"

[[sources]]
id = "syn-points"
title = "Synthetic point register"
format = "csv"
data_kind = "synthetic"
url = "https://example.test/points.csv"
landing_page = "https://example.test/"
license = "CC0-1.0"
license_url = "https://creativecommons.org/publicdomain/zero/1.0/"
attribution = "islegrid tests"
coverage = "test fixture"
reference_period = "fixture"
method = "hand-written synthetic fixture"
max_bytes = 1_000_000
limitations = ["Synthetic test data"]

[[sources.layers]]
output = "points"
geometry = "point"
id_field = "id"
longitude_field = "lon"
latitude_field = "lat"
filter_field = "country"
filter_value = "JM"
field_map = { region = "iso_3166_2_source" }
numeric_fields = ["height"]

[[sources]]
id = "syn-grid"
title = "Synthetic grid"
format = "geotiff"
data_kind = "synthetic"
url = "https://example.test/grid.tif"
landing_page = "https://example.test/"
license = "CC0-1.0"
license_url = "https://creativecommons.org/publicdomain/zero/1.0/"
attribution = "islegrid tests"
coverage = "test fixture"
reference_period = "fixture"
method = "hand-written synthetic fixture"
max_bytes = 1_000_000
raster_units = "synthetic units"
raster_valid_min = 0
limitations = ["Synthetic test data"]

[[loads]]
id = "syn-boundaries"
name = "Synthetic boundaries"
sources = ["syn-country", "syn-admin"]
sensitivity = "partner_confidential"

[loads.approval]
status = "{status}"
{approval}
"""

APPROVED = """reviewer = "test reviewer"
reviewed_on = 2026-11-30
confidence = 0.5
rationale = "synthetic fixture for automated tests"
"""


def feature(geometry_type: str, coordinates, **properties) -> dict:
    return {
        "type": "Feature",
        "properties": properties,
        "geometry": {"type": geometry_type, "coordinates": coordinates},
    }


def geojson(*features: dict) -> bytes:
    return json.dumps({"type": "FeatureCollection", "features": list(features)}).encode()


def country_geojson() -> bytes:
    return geojson(feature("Polygon", [SQUARE], shapeID="C1", shapeName="Synthetic Land"))


def admin_geojson() -> bytes:
    return geojson(
        feature("Polygon", [SQUARE], shapeID="A1", shapeName="Kingston", shapeISO="JM-01"),
        feature("Polygon", [BOWTIE], shapeID="A2", shapeName="St. Andrew", shapeISO=""),
    )


def points_csv() -> bytes:
    rows = [
        "id,name,lon,lat,country,region,height",
        "1,Alpha,-77.45,18.05,JM,JM-01,12",
        "2,Bravo,not-a-number,18.05,JM,JM-01,",
        "3,Charlie,0,0,JM,JM-01,5",
        "4,Delta,18.05,-77.45,JM,JM-02,5",
        "5,Echo,-77.45,18.05,ZZ,,5",
        "6,Foxtrot,-77.35,18.06,JM,JM-99,unknown",
        "7,Alpha,-77.45,18.05,JM,JM-01,12",
        "1,Alpha,-77.45,18.05,JM,JM-01,12",
    ]
    return ("\n".join(rows) + "\n").encode()


def grid_tiff(negative: bool = True, crs: str | None = "EPSG:4326") -> bytes:
    data = np.arange(16, dtype="float32").reshape(4, 4)
    data[0, 0] = -99999  # nodata
    if negative:
        data[0, 1] = -5
    data[1, 1] = np.nan
    buffer = io.BytesIO()
    profile = {
        "driver": "GTiff",
        "width": 4,
        "height": 4,
        "count": 1,
        "dtype": "float32",
        "transform": from_origin(-77.5, 18.1, 0.025, 0.025),
        "nodata": -99999,
    }
    if crs:
        profile["crs"] = crs
    with rasterio.MemoryFile() as memory:
        with memory.open(**profile) as dst:
            dst.write(data, 1)
        buffer.write(memory.read())
    return buffer.getvalue()


class FakeResponse:
    def __init__(self, url: str, body: bytes = b"", status: int = 200, location: str | None = None):
        self.url = url
        self.body = body
        self.status_code = status
        self.headers = {"Content-Length": str(len(body))} if status == 200 else {}
        if location:
            self.headers["Location"] = location

    @property
    def is_redirect(self) -> bool:
        return self.status_code in {301, 302, 303, 307, 308}

    def json(self):
        return json.loads(self.body)

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def iter_content(self, size: int):
        for start in range(0, len(self.body), size):
            yield self.body[start : start + size]

    def close(self) -> None:
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc) -> None:
        pass


class FakeSession:
    """Serves fixed bodies by URL; records requested URLs."""

    def __init__(self, routes: dict[str, FakeResponse]):
        self.routes = routes
        self.requested: list[str] = []

    def get(self, url: str, **_kwargs) -> FakeResponse:
        self.requested.append(url)
        return self.routes[url]


def fixture_routes() -> dict[str, FakeResponse]:
    bodies = {
        "https://example.test/country.geojson": country_geojson(),
        "https://example.test/admin.geojson": admin_geojson(),
        "https://example.test/points.csv": points_csv(),
        "https://example.test/grid.tif": grid_tiff(),
    }
    return {url: FakeResponse(url, body) for url, body in bodies.items()}


def write_catalog(directory: Path, approved: bool = False):
    text = CATALOG.replace("{status}", "approved" if approved else "pending")
    text = text.replace("{approval}", APPROVED if approved else "")
    path = directory / "catalog.toml"
    path.write_text(text, encoding="utf-8")
    return load_catalog(path)
