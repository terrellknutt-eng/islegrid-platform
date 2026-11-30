"""Synthetic OSM XML extract and configs for venue pipeline tests. All features are invented."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from xml.sax.saxutils import quoteattr

from ingest_support import FakeResponse, FakeSession

EXTRACT_URL = "https://example.test/synthetic-latest.osm"
DEG_M = 1 / 111_320  # ~1 m in degrees of latitude

# Two invented "countries" (squares) reusing real ISO codes only as identifiers.
JM_SQUARE = [(-77.6, 17.9), (-77.1, 17.9), (-77.1, 18.3), (-77.6, 18.3)]
HT_SQUARE = [(-72.5, 18.5), (-72.0, 18.5), (-72.0, 19.0), (-72.5, 19.0)]
BASE = (-77.40, 18.10)


def at(dx_m: float = 0, dy_m: float = 0, base=BASE) -> tuple[float, float]:
    return (base[0] + dx_m * DEG_M * 1.05, base[1] + dy_m * DEG_M)


NODES = {
    # id: (lon, lat, tags)
    101: (*at(0, 0), {"amenity": "nightclub", "name": "Alpha Club"}),
    102: (*at(10, 0), {"amenity": "nightclub", "name": "The Alpha Club"}),
    103: (*at(0, 300), {"amenity": "bar", "name": "Bar"}),
    104: (*at(15, 300), {"amenity": "bar"}),
    105: (*at(0, 600), {"amenity": "community_centre", "name": "Harbour Hall"}),
    106: (*at(0, 900), {"amenity": "restaurant", "name": "Food Place"}),
    107: (*at(0, 1200), {"amenity": "pub", "name": "Bravo Pub", "disused": "yes"}),
    108: (
        *at(0, 1500),
        {
            "amenity": "bar;restaurant",
            "name": "Charlie Bar",
            "phone": "+1 555 0100",
            "capacity": "120",
            "website": "https://charlie.example.test/",
        },
    ),
    109: (*at(0, 0, base=(-72.2, 18.7)), {"amenity": "bar", "name": "Delta Bar"}),
    110: (*at(0, 0, base=(-75.0, 15.0)), {"amenity": "bar", "name": "Sea Bar"}),
    111: (*at(0, 2000), {"amenity": "theatre", "name": "Echo Theatre"}),
    112: (*at(0, 2500), {"amenity": "bar", "name": "Foxtrot Lounge"}),
    113: (*at(5, 2500), {"amenity": "music_venue", "name": "Foxtrot Lounge"}),
}
# A building footprint around node 111 (Echo Theatre), drawn as a closed way.
ECHO_WAY = [at(-20, 1980), at(20, 1980), at(20, 2020), at(-20, 2020)]


def osm_xml() -> bytes:
    lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<osm version="0.6" generator="test">']
    node_id = 1000

    def node(lon, lat, tags=None, ident=None):
        nonlocal node_id
        if ident is None:
            node_id += 1
            ident = node_id
        lines.append(f'<node id="{ident}" version="1" lat="{lat:.8f}" lon="{lon:.8f}">')
        for k, v in (tags or {}).items():
            lines.append(f"<tag k={quoteattr(k)} v={quoteattr(v)}/>")
        lines.append("</node>")
        return ident

    for ident, (lon, lat, tags) in NODES.items():
        node(lon, lat, tags, ident)

    def way(ident, coords, tags=None):
        refs = [node(lon, lat) for lon, lat in coords]
        lines.append(f'<way id="{ident}" version="1">')
        for ref in [*refs, refs[0]]:
            lines.append(f'<nd ref="{ref}"/>')
        for k, v in (tags or {}).items():
            lines.append(f"<tag k={quoteattr(k)} v={quoteattr(v)}/>")
        lines.append("</way>")

    way(201, ECHO_WAY, {"amenity": "theatre", "name": "Echo Theatre", "building": "yes"})
    way(202, JM_SQUARE)
    way(203, HT_SQUARE)
    for rel, member, code in ((301, 202, "JM"), (302, 203, "HT")):
        lines.append(f'<relation id="{rel}" version="1">')
        lines.append(f'<member type="way" ref="{member}" role="outer"/>')
        tags = {
            "type": "boundary",
            "boundary": "administrative",
            "admin_level": "2",
            "name": f"Synthetic {code}",
            "ISO3166-1": code,
        }
        for k, v in tags.items():
            lines.append(f"<tag k={quoteattr(k)} v={quoteattr(v)}/>")
        lines.append("</relation>")
    lines.append("</osm>")
    return "\n".join(lines).encode()


GB_API = "https://www.geoboundaries.org/api/current/gbOpen/CUB/ADM0/"
GB_FILE = "https://example.test/cub-adm0.geojson"
SEA_BAR = (-75.0, 15.0)


def registry_toml(approved: bool = False, cu_geoboundaries: bool = False) -> str:
    approval = (
        '\n[countries.load_approval]\nstatus = "approved"\nreviewer = "test reviewer"\n'
        'reviewed_on = 2026-11-30\nconfidence = 0.7\nrationale = "synthetic test fixture"\n'
        if approved
        else ""
    )
    cu_boundary = 'boundary = "geoboundaries"\nboundary_buffer_m = 100' if cu_geoboundaries else ""
    return f"""
[defaults]
license = "ODbL 1.0"
license_url = "https://opendatacommons.org/licenses/odbl/"
attribution = "synthetic test extract"
landing_page = "https://example.test/"
max_verification_age_days = 365

[[extracts]]
id = "synthetic"
url = "{EXTRACT_URL}"
area = "synthetic"
max_bytes = 1000000

[[countries]]
iso3 = "JAM"
extract = "synthetic"
projected_crs = "EPSG:3448"
{approval}
[[countries]]
iso3 = "HTI"
extract = "synthetic"

[[countries]]
iso3 = "CUB"
extract = "synthetic"
{cu_boundary}

[[countries]]
iso3 = "BMU"
note = "not configured"
"""


def extract_session() -> FakeSession:
    body = osm_xml()
    md5 = hashlib.md5(body, usedforsecurity=False).hexdigest()
    lon, lat = SEA_BAR
    # Invented outline 50 m short of the "Sea Bar" node: only the buffer brings it inside.
    d = 0.01
    edge = lon + 0.0005 - 50 * DEG_M  # node sits ~0.0005 deg east of the square's east edge
    outline = json.dumps(
        {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {"shapeISO": "CUB"},
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [
                            [
                                [lon - d, lat - d],
                                [edge - 0.0005, lat - d],
                                [edge - 0.0005, lat + d],
                                [lon - d, lat + d],
                                [lon - d, lat - d],
                            ]
                        ],
                    },
                }
            ],
        }
    ).encode()
    meta = json.dumps(
        {
            "gjDownloadURL": GB_FILE,
            "boundaryLicense": "ODbL 1.0",
            "boundarySource": "synthetic",
            "boundaryYearRepresented": "2020",
            "licenseSource": "https://example.test/license",
        }
    ).encode()
    return FakeSession(
        {
            EXTRACT_URL: FakeResponse(EXTRACT_URL, body),
            f"{EXTRACT_URL}.md5": _Text(f"{md5}  synthetic-latest.osm\n"),
            GB_API: FakeResponse(GB_API, meta),
            GB_FILE: FakeResponse(GB_FILE, outline),
        }
    )


class _Text(FakeResponse):
    def __init__(self, text: str):
        super().__init__("md5", text.encode())
        self.text = text


def write_csv(path: Path, header: tuple[str, ...], rows: list[dict]) -> Path:
    import csv

    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=header)
        writer.writeheader()
        writer.writerows(rows)
    return path
